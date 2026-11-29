// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, test } from "vitest";
import { openDatabase } from "@/db/database";
import { claimSetup, completeSetup } from "@/features/auth/setup-service";
import { addLocalDays, effectiveHouseholdCurrency, householdLocalDate, initializeHouseholdLedger, resolveCurrencyPeriod, scheduleHouseholdCurrencyChange } from "./currency-period-service";
import { archiveCategory, createCategory, DEFAULT_CATEGORIES, listCategories, provisionMissingDefaultCategories, seedDefaultCategories } from "./taxonomy-service";

const directories: string[] = [];
function store() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-m41-")); directories.push(directory);
  const db = openDatabase(path.join(directory, "test.db"));
  migrate(db.db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db;
}
function addUser(db: ReturnType<typeof store>, id: string) {
  const now = Date.now(); db.sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values(?,?,?,0,?,?)").run(id, id, `${id}@example.test`, now, now);
}
function addHousehold(db: ReturnType<typeof store>, id = "home", owner = "owner", currency = "NZD") {
  const now = Date.now(); addUser(db, owner);
  db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values(?,? ,?,'Pacific/Auckland',?,?,?)").run(id, id, currency, owner, now, now);
  db.sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values(?,?,'owner',?)").run(id, owner, now);
  initializeHouseholdLedger(id, currency, owner, db, now);
}
function addRevision(db: ReturnType<typeof store>, input: { id?: string; expenseId?: string; householdId?: string; periodId?: string; currency?: string; date?: string; actor?: string; revisionNumber?: number; participants?: string[] } = {}) {
  const id = input.id ?? "r1"; const expenseId = input.expenseId ?? "e1"; const householdId = input.householdId ?? "home"; const actor = input.actor ?? "owner";
  const period = input.periodId ?? resolveCurrencyPeriod(householdId, input.date ?? "2026-11-27", db).id;
  db.sqlite.prepare("insert or ignore into expense(id,household_id,created_by,created_at,updated_at) values(?,?,?,?,?)").run(expenseId, householdId, actor, Date.now(), Date.now());
  db.sqlite.prepare(`insert into expense_revision(id,expense_id,household_id,revision_number,currency_period_id,ledger_amount_minor,ledger_currency,original_text,description,expense_date,frequency,expectation,actor_user_id,created_at)
    values(?,?,?,?,?,100,?,'test 1','Test',?,'one_off','expected',?,?)`).run(id, expenseId, householdId, input.revisionNumber ?? 1, period, input.currency ?? "NZD", input.date ?? "2026-11-27", actor, Date.now());
  for (const participant of input.participants ?? [actor]) db.sqlite.prepare("insert into expense_participant(revision_id,user_id) values(?,?)").run(id, participant);
  db.sqlite.prepare("update expense_revision set sealed_at=? where id=?").run(Date.now(), id);
  return { id, expenseId };
}
function confirmRevision(db: ReturnType<typeof store>, revision: { id: string; expenseId: string }, householdId = "home", actor = "owner") {
  const requestId = `confirm:${revision.id}`; const now = Date.now();
  db.sqlite.prepare(`insert into expense_request(id,household_id,expense_id,operation,requester_user_id,proposed_revision_id,policy,candidate_user_ids,state,created_at)
    values(?,?,?,?,?,?,'none','[]','pending',?)`).run(requestId, householdId, revision.expenseId, "create", actor, revision.id, now);
  db.sqlite.prepare("update expense set current_revision_id=?,updated_at=? where id=?").run(revision.id, now, revision.expenseId);
  db.sqlite.prepare("update expense_request set state='approved',decided_at=?,resolution_cause='policy_none' where id=?").run(now, requestId);
}
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }); });

describe("M4.1 migrations and household lifecycle", () => {
  test("upgrades a populated M3 database without losing identity data and backfills periods and taxonomy", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-m3-upgrade-")); directories.push(directory); const filename = path.join(directory, "legacy.db"); const sqlite = new Database(filename);
    for (const file of ["0000_graceful_pandemic.sql", "0001_rate_limit_id.sql", "0002_regular_squirrel_girl.sql"]) sqlite.exec(fs.readFileSync(path.join(process.cwd(), "drizzle", file), "utf8").replaceAll("--> statement-breakpoint", ""));
    const now = Date.now(); sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values('u','User','u@example.test',0,?,?)").run(now, now);
    sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('h','Home','KWD','Pacific/Auckland','u',?,?)").run(now, now);
    sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values('h','u','owner',?)").run(now);
    sqlite.exec(fs.readFileSync(path.join(process.cwd(), "drizzle", "0003_nostalgic_hellfire_club.sql"), "utf8").replaceAll("--> statement-breakpoint", "")); sqlite.close();
    const db = openDatabase(filename);
    expect(db.sqlite.prepare("select email from user where id='u'").get()).toEqual({ email: "u@example.test" });
    expect(db.sqlite.prepare("select currency,effective_from effectiveFrom from household_currency_period where household_id='h'").get()).toEqual({ currency: "KWD", effectiveFrom: "0001-01-01" });
    expect(db.sqlite.prepare("select count(*) count from category where household_id='h'").get()).toEqual({ count: 15 });
    seedDefaultCategories("h", db);
    expect(db.sqlite.prepare("select count(*) count from category where household_id='h'").get()).toEqual({ count: DEFAULT_CATEGORIES.length });
    expect(db.sqlite.prepare("select label from category where household_id='h' and key='socializing'").get()).toEqual({ label: "Socializing" });
    db.sqlite.close();
  });

  test("bootstrap creates period and taxonomy atomically and rolls back injected business failure", () => {
    const db = store(); addUser(db, "owner"); const claim = claimSetup("owner@example.test", db);
    completeSetup(claim, "owner", { name: "Home", currency: "JPY", timezone: "Pacific/Auckland" }, db);
    expect(db.sqlite.prepare("select currency from household_currency_period").get()).toEqual({ currency: "JPY" });
    expect(db.sqlite.prepare("select count(*) count from category").get()).toEqual({ count: DEFAULT_CATEGORIES.length }); db.sqlite.close();

    const failed = store(); addUser(failed, "failed"); const failedClaim = claimSetup("failed@example.test", failed);
    failed.sqlite.exec("create trigger reject_categories before insert on category begin select raise(abort, 'injected'); end");
    expect(() => completeSetup(failedClaim, "failed", { name: "Nope", currency: "NZD", timezone: "Pacific/Auckland" }, failed)).toThrow();
    expect(failed.sqlite.prepare("select 1 from household").get()).toBeUndefined();
    expect(failed.sqlite.prepare("select 1 from household_currency_period").get()).toBeUndefined(); failed.sqlite.close();
  });

  test("additional-household primitives are idempotent and roll back with their surrounding transaction", () => {
    const db = store(); addUser(db, "owner"); const now = Date.now();
    expect(() => db.sqlite.transaction(() => {
      db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('new','New','NZD','Pacific/Auckland','owner',?,?)").run(now, now);
      initializeHouseholdLedger("new", "NZD", "owner", db, now); throw new Error("injected");
    }).immediate()).toThrow(/injected/);
    expect(db.sqlite.prepare("select 1 from household where id='new'").get()).toBeUndefined();
    db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('new','New','NZD','Pacific/Auckland','owner',?,?)").run(now, now);
    initializeHouseholdLedger("new", "NZD", "owner", db, now); seedDefaultCategories("new", db, now);
    expect(db.sqlite.prepare("select count(*) count from category where household_id='new'").get()).toEqual({ count: DEFAULT_CATEGORIES.length }); db.sqlite.close();
  });
});

describe("currency period service", () => {
  test("resolves boundary days, historical dates, local midnight and DST without relabelling history", () => {
    const db = store(); addHousehold(db);
    const beforeMidnight = new Date("2026-09-26T11:59:59.000Z"); const afterMidnight = new Date("2026-09-26T12:00:00.000Z");
    expect(householdLocalDate(beforeMidnight, "Pacific/Auckland")).toBe("2026-09-26");
    expect(householdLocalDate(afterMidnight, "Pacific/Auckland")).toBe("2026-09-27");
    expect(addLocalDays("2026-09-27", 1)).toBe("2026-09-28");
    expect(addLocalDays("0099-12-31", 1)).toBe("0100-01-01");
    expect(resolveCurrencyPeriod("home", "1900-01-01", db).currency).toBe("NZD");
    scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "AUD", effectiveFrom: "2026-11-28", now: new Date("2026-11-26T12:00:00Z") }, db);
    expect(resolveCurrencyPeriod("home", "2026-11-27", db).currency).toBe("NZD");
    expect(resolveCurrencyPeriod("home", "2026-11-28", db).currency).toBe("AUD");
    expect(db.sqlite.prepare("select effective_to effectiveTo from household_currency_period where effective_from='0001-01-01'").get()).toEqual({ effectiveTo: "2026-11-28" }); db.sqlite.close();
  });

  test("uses period truth when compatibility currency is stale and enforces owner/cross-household boundaries", () => {
    const db = store(); addHousehold(db); addUser(db, "member"); db.sqlite.prepare("insert into membership values('home','member','member',?)").run(Date.now());
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "member", currency: "AUD", now: new Date("2026-11-27T00:00:00Z") }, db)).toThrow(/owner/);
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "missing", actorUserId: "owner", currency: "AUD" }, db)).toThrow(/not found/);
    scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "AUD", effectiveFrom: "2026-11-28", now: new Date("2026-11-26T12:00:00Z") }, db);
    db.sqlite.prepare("update household set default_currency='JPY' where id='home'").run();
    expect(effectiveHouseholdCurrency("home", new Date("2026-11-28T12:00:00Z"), "Pacific/Auckland", db)).toBe("AUD");
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "USD", effectiveFrom: "2026-11-29", now: new Date("2026-11-26T12:00:00Z") }, db)).toThrow(/already scheduled/); db.sqlite.close();
  });

  test("rejects redundant, retroactive and data-invalidating cutovers", () => {
    const db = store(); addHousehold(db);
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "NZD", now: new Date("2026-11-27T00:00:00Z") }, db)).toThrow(/already effective/);
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "AUD", effectiveFrom: "2026-11-25", now: new Date("2026-11-27T00:00:00Z") }, db)).toThrow(/retroactive/);
    const revision = addRevision(db, { date: "2026-11-28" }); confirmRevision(db, revision);
    expect(() => scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "AUD", effectiveFrom: "2026-11-28", now: new Date("2026-11-26T12:00:00Z") }, db)).toThrow(/invalidate/); db.sqlite.close();
  });
});

describe("ledger constraints and historical preservation", () => {
  test("enforces revision scope, period currency, current pointer, sequence, and pending request uniqueness", () => {
    const db = store(); addHousehold(db); addHousehold(db, "other", "other-owner");
    expect(() => addRevision(db, { periodId: resolveCurrencyPeriod("other", "2026-11-27", db).id })).toThrow(/period mismatch/);
    expect(() => addRevision(db, { currency: "AUD" })).toThrow(/period mismatch/);
    const first = addRevision(db); confirmRevision(db, first);
    expect(() => db.sqlite.prepare("update expense set current_revision_id='missing' where id='e1'").run()).toThrow(/current revision/);
    expect(() => addRevision(db, { id: "r2" })).toThrow(/UNIQUE/);
    const proposed = addRevision(db, { id: "r2", expenseId: "e1", revisionNumber: 2 });
    db.sqlite.prepare(`insert into expense_request(id,household_id,expense_id,operation,requester_user_id,base_revision_id,proposed_revision_id,policy,candidate_user_ids,state,created_at)
      values('q1','home','e1','delete','owner','r1',?,'none','[]','pending',?)`).run(proposed.id, Date.now());
    expect(() => db.sqlite.prepare(`insert into expense_request(id,household_id,expense_id,operation,requester_user_id,base_revision_id,proposed_revision_id,policy,candidate_user_ids,state,created_at)
      values('q2','home','e1','delete','owner','r1',?,'none','[]','pending',?)`).run(proposed.id, Date.now())).toThrow(/UNIQUE/); db.sqlite.close();
  });

  test("preserves archived taxonomy snapshots and historical participants after membership removal", () => {
    const db = store(); addHousehold(db); addUser(db, "participant"); db.sqlite.prepare("insert into membership values('home','participant','member',?)").run(Date.now());
    const revision = addRevision(db, { participants: ["owner", "participant"] });
    const groceries = db.sqlite.prepare("select id,label from category where household_id='home' and key='groceries'").get() as { id: string; label: string };
    archiveCategory("home", groceries.id, db); expect(db.sqlite.prepare("select label,archived_at is not null archived from category where id=?").get(groceries.id)).toEqual({ label: "Groceries", archived: 1 });
    expect(() => db.sqlite.prepare("delete from category where id=?").run(groceries.id)).toThrow(/archived/);
    db.sqlite.prepare("delete from membership where household_id='home' and user_id='participant'").run();
    expect(db.sqlite.prepare("select user_id userId from expense_participant where user_id='participant'").get()).toEqual({ userId: "participant" });
    expect(() => db.sqlite.prepare("update expense_revision set description='Changed' where id=?").run(revision.id)).toThrow(/immutable/); db.sqlite.close();
  });

  test("does not create a category while listing and rejects a normalized duplicate including an archived name", () => {
    const db = store(); addHousehold(db);
    const before = listCategories("home", db).length;
    expect(listCategories("home", db)).toHaveLength(before);
    provisionMissingDefaultCategories(db);
    expect(listCategories("home", db)).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(() => createCategory({ householdId: "home", label: "  Groceries " }, db)).toThrow(/already exists/);
    const created = createCategory({ householdId: "home", label: "Ferry" }, db);
    archiveCategory("home", created.id, db);
    expect(() => createCategory({ householdId: "home", label: "ferry" }, db)).toThrow(/already exists/);
    expect(listCategories("home", db).filter((category) => category.archivedAt === null).some((category) => category.label === "Ferry")).toBe(false);
    db.sqlite.close();
  });
});
