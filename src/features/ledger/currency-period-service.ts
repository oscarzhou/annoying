import "server-only";
import { randomUUID } from "node:crypto";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";
import { isLocalDate } from "@/domain/expense";
import { isSupportedCurrency } from "@/domain/money";
import { seedDefaultCategories } from "./taxonomy-service";

type Store = ReturnType<typeof openDatabase>;
export const EARLIEST_LEDGER_DATE = "0001-01-01";

export function householdLocalDate(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addLocalDays(date: string, days: number) {
  if (!isLocalDate(date)) throw new Error("A valid local date is required.");
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(0); result.setUTCHours(0, 0, 0, 0); result.setUTCFullYear(year, month - 1, day + days);
  return `${result.getUTCFullYear().toString().padStart(4, "0")}-${(result.getUTCMonth() + 1).toString().padStart(2, "0")}-${result.getUTCDate().toString().padStart(2, "0")}`;
}

export function initializeHouseholdLedger(householdId: string, currency: string, createdBy: string, store: Store = database, now = Date.now()) {
  if (!isSupportedCurrency(currency)) throw new Error("Unsupported household currency.");
  store.sqlite.prepare(`insert into household_currency_period(id,household_id,currency,effective_from,effective_to,created_by,created_at)
    values(?,?,?,?,null,?,?) on conflict(household_id,effective_from) do nothing`).run(`${householdId}:currency:${EARLIEST_LEDGER_DATE}`, householdId, currency, EARLIEST_LEDGER_DATE, createdBy, now);
  seedDefaultCategories(householdId, store, now);
}

export type CurrencyPeriod = { id: string; householdId: string; currency: string; effectiveFrom: string; effectiveTo: string | null };
export function resolveCurrencyPeriod(householdId: string, expenseDate: string, store: Store = database): CurrencyPeriod {
  if (!isLocalDate(expenseDate)) throw new Error("A valid expense date is required.");
  const row = store.sqlite.prepare(`select id,household_id householdId,currency,effective_from effectiveFrom,effective_to effectiveTo
    from household_currency_period where household_id=? and effective_from<=? and (effective_to is null or effective_to>?)
    order by effective_from desc limit 1`).get(householdId, expenseDate, expenseDate) as CurrencyPeriod | undefined;
  if (!row) throw new Error("No household currency period covers this date.");
  return row;
}

export function scheduleHouseholdCurrencyChange(input: { householdId: string; actorUserId: string; currency: string; effectiveFrom?: string; now?: Date }, store: Store = database) {
  if (!isSupportedCurrency(input.currency)) throw new Error("Unsupported household currency.");
  return store.sqlite.transaction(() => {
    const household = store.sqlite.prepare("select timezone from household where id=?").get(input.householdId) as { timezone: string } | undefined;
    if (!household) throw new Error("Household not found.");
    const owner = store.sqlite.prepare("select 1 from membership where household_id=? and user_id=? and role='owner'").get(input.householdId, input.actorUserId);
    if (!owner) throw new Error("Only a current household owner may change currency.");
    const today = householdLocalDate(input.now ?? new Date(), household.timezone);
    const cutover = input.effectiveFrom ?? addLocalDays(today, 1);
    if (!isLocalDate(cutover) || cutover < today) throw new Error("Currency changes cannot be retroactive.");
    const current = resolveCurrencyPeriod(input.householdId, today, store);
    if (current.currency === input.currency) throw new Error("Currency is already effective.");
    if (current.effectiveTo !== null) throw new Error("A currency transition is already scheduled.");
    if (cutover === today) {
      const affected = store.sqlite.prepare(`select 1 from expense_revision r left join expense e on e.current_revision_id=r.id
        left join expense_request q on q.state='pending' and (q.base_revision_id=r.id or q.proposed_revision_id=r.id)
        where r.household_id=? and r.expense_date>=? and (e.id is not null or q.id is not null) limit 1`).get(input.householdId, cutover);
      if (affected) throw new Error("Today's currency cannot change while affected confirmed or pending expense data exists.");
    }
    const affectedFuture = store.sqlite.prepare(`select 1 from expense_revision r left join expense e on e.current_revision_id=r.id
      left join expense_request q on q.state='pending' and (q.base_revision_id=r.id or q.proposed_revision_id=r.id)
      where r.household_id=? and r.expense_date>=? and (e.id is not null or q.id is not null) limit 1`).get(input.householdId, cutover);
    if (affectedFuture) throw new Error("Currency cutover would invalidate existing confirmed or pending expense data.");
    store.sqlite.prepare("update household_currency_period set effective_to=? where id=? and effective_to is null").run(cutover, current.id);
    store.sqlite.prepare("insert into household_currency_period(id,household_id,currency,effective_from,effective_to,created_by,created_at) values(?,?,?,?,null,?,?)")
      .run(randomUUID(), input.householdId, input.currency, cutover, input.actorUserId, (input.now ?? new Date()).getTime());
    if (cutover === today) store.sqlite.prepare("update household set default_currency=?,updated_at=? where id=?").run(input.currency, (input.now ?? new Date()).getTime(), input.householdId);
    return resolveCurrencyPeriod(input.householdId, cutover, store);
  }).immediate();
}

export function effectiveHouseholdCurrency(householdId: string, now: Date, timezone: string, store: Store = database) {
  return resolveCurrencyPeriod(householdId, householdLocalDate(now, timezone), store).currency;
}

export type CurrencyChangeView = {
  today: string;
  timezone: string;
  nextDay: string;
  current: CurrencyPeriod;
  scheduled: { id: string; currency: string; effectiveFrom: string } | null;
  periods: CurrencyPeriod[];
  effectiveCurrency: string;
};

export function householdCurrencyView(householdId: string, now = new Date(), store: Store = database): CurrencyChangeView {
  const household = store.sqlite.prepare("select timezone,default_currency defaultCurrency from household where id=?").get(householdId) as { timezone: string; defaultCurrency: string } | undefined;
  if (!household) throw new Error("Household not found.");
  const today = householdLocalDate(now, household.timezone);
  const current = resolveCurrencyPeriod(householdId, today, store);
  const scheduled = store.sqlite.prepare("select id,currency,effective_from effectiveFrom from household_currency_period where household_id=? and effective_from>? order by effective_from limit 1").get(householdId, today) as { id: string; currency: string; effectiveFrom: string } | undefined;
  if (household.defaultCurrency !== current.currency) store.sqlite.prepare("update household set default_currency=?,updated_at=? where id=?").run(current.currency, now.getTime(), householdId);
  const periods = store.sqlite.prepare("select id,household_id householdId,currency,effective_from effectiveFrom,effective_to effectiveTo from household_currency_period where household_id=? order by effective_from").all(householdId) as CurrencyPeriod[];
  return { today, timezone: household.timezone, nextDay: addLocalDays(today, 1), current, scheduled: scheduled ?? null, periods, effectiveCurrency: current.currency };
}
