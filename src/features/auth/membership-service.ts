import "server-only";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";
import { eq } from "drizzle-orm";
import { household, membership } from "@/db/schema";
import { householdLocalDate } from "@/features/ledger/currency-period-service";
import { cancelRequestsForMemberInTransaction } from "@/features/ledger/request-cancellation";

type Store = ReturnType<typeof openDatabase>;

export async function listHouseholdMemberships(userId: string, store: Store = database) {
  const rows = store.db.select({ household, role: membership.role }).from(membership).innerJoin(household, eq(membership.householdId, household.id)).where(eq(membership.userId, userId)).all();
  return rows.map((row) => {
    const today = householdLocalDate(new Date(), row.household.timezone);
    const period = store.sqlite.prepare(`select currency from household_currency_period where household_id=? and effective_from<=? and (effective_to is null or effective_to>?) order by effective_from desc limit 1`).get(row.household.id, today, today) as { currency: string } | undefined;
    return { ...row, household: { ...row.household, defaultCurrency: period?.currency ?? row.household.defaultCurrency } };
  });
}

export async function resolveHouseholdContextForUser(userId: string, requestedHouseholdId?: string, ownerOnly = false, store: Store = database) {
  const memberships = await listHouseholdMemberships(userId, store);
  const preference = store.sqlite.prepare("select active_household_id as activeHouseholdId from user_preference where user_id=?").get(userId) as { activeHouseholdId: string | null } | undefined;
  const selected = requestedHouseholdId !== undefined
    ? memberships.find((item) => item.household.id === requestedHouseholdId)
    : memberships.find((item) => item.household.id === preference?.activeHouseholdId) ?? memberships[0];
  if (!selected) throw new Response("Household membership required", { status: 403 });
  if (ownerOnly && selected.role !== "owner") throw new Response("Owner permission required", { status: 403 });
  return { memberships, active: selected };
}

export function requireCurrentMembership(householdId: string, userId: string, ownerOnly = false, store: Store = database) {
  const row = store.sqlite.prepare("select role from membership where household_id=? and user_id=?").get(householdId, userId) as { role: "owner" | "member" } | undefined;
  if (!row) throw new Response("Household membership required", { status: 403 });
  if (ownerOnly && row.role !== "owner") throw new Response("Owner permission required", { status: 403 });
  return row;
}

export function removeHouseholdMember(householdId: string, actorUserId: string, targetUserId: string, store: Store = database) {
  return store.sqlite.transaction(() => {
    requireCurrentMembership(householdId, actorUserId, true, store);
    const target = store.sqlite.prepare("select role from membership where household_id=? and user_id=?").get(householdId, targetUserId) as { role: string } | undefined;
    if (!target) throw new Response("Member not found.", { status: 404 });
    if (target.role === "owner") {
      const owners = store.sqlite.prepare("select count(*) as count from membership where household_id=? and role='owner'").get(householdId) as { count: number };
      if (owners.count <= 1) throw new Response("The final Owner cannot be removed.", { status: 409 });
    }
    cancelRequestsForMemberInTransaction(householdId, targetUserId, actorUserId, store);
    if (store.sqlite.prepare("delete from membership where household_id=? and user_id=?").run(householdId, targetUserId).changes !== 1) throw new Response("Member removal conflicted. Retry.", { status: 409 });
  }).immediate();
}
