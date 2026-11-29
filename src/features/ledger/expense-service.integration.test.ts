// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, describe, expect, test } from "vitest";
import { openDatabase } from "@/db/database";
import { removeHouseholdMember } from "@/features/auth/membership-service";
import { initializeHouseholdLedger, scheduleHouseholdCurrencyChange } from "./currency-period-service";
import { archiveCategory } from "./taxonomy-service";
import { decideExpenseRequest, getExpenseDetail, listActualExpenses, listApprovalRequests, listNotifications, markNotificationRead, spendingSummary, submitExpenseRequest, withdrawExpenseRequest } from "./expense-service";

const directories: string[] = [];
type Store = ReturnType<typeof openDatabase>;

function store() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-m42-")); directories.push(directory);
  const result = openDatabase(path.join(directory, "test.db"));
  migrate(result.db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return result;
}
function addUser(db: Store, id: string) {
  const now = Date.now(); db.sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values(?,?,?,0,?,?)").run(id, id, `${id}@example.test`, now, now);
}
function fixture() {
  const db = store(); const now = Date.now();
  for (const id of ["owner", "alice", "bob"]) addUser(db, id);
  db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('home','Home','NZD','Pacific/Auckland','owner',?,?)").run(now, now);
  for (const [id, role] of [["owner", "owner"], ["alice", "member"], ["bob", "member"]]) db.sqlite.prepare("insert into membership values('home',?,?,?)").run(id, role, now);
  initializeHouseholdLedger("home", "NZD", "owner", db, now);
  return db;
}
const content = (participants: string[], amount = 1_250) => ({
  ledgerAmountMinor: amount, ledgerCurrency: "NZD", expenseDate: "2026-11-27", originalText: "Lunch 12.50", description: "Lunch",
  frequency: "one_off" as const, expectation: "expected" as const, participantUserIds: participants,
});
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }); });

describe("M4.2 participation and approval engine", () => {
  test("confirms a self-only create immediately and replays the same idempotency key", () => {
    const db = fixture();
    const first = submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: content(["alice"]), idempotencyKey: "create-1" }, db);
    const replay = submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: content(["alice"]), idempotencyKey: "create-1" }, db);
    expect(first.status).toBe("approved"); expect(replay.id).toBe(first.id);
    expect(listActualExpenses("home", "alice", db)).toHaveLength(1);
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: content(["alice"], 2_000), idempotencyKey: "create-1" }, db)).toThrow(/different input/);
    db.sqlite.close();
  });

  test("keeps proposals out of actuals until every affected participant approves", () => {
    const db = fixture();
    const request = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice", "bob"]), idempotencyKey: "shared" }, db);
    expect(request.status).toBe("pending"); expect(listActualExpenses("home", "owner", db)).toEqual([]);
    expect(listApprovalRequests("home", "alice", db).needsMyApproval).toHaveLength(1);
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: request.id, decision: "approve", comment: "Looks right", idempotencyKey: "a" }, db).status).toBe("pending");
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "bob", requestId: request.id, decision: "approve", idempotencyKey: "b" }, db).status).toBe("approved");
    expect(listActualExpenses("home", "owner", db)).toHaveLength(1);
    const notifications = listNotifications("home", "owner", db) as { id: string; type: string; readAt: number | null }[];
    expect(notifications.some((item) => item.type === "request_approved")).toBe(true);
    expect((listNotifications("home", "alice", db) as { type: string }[]).filter((item) => item.type === "expense_confirmed")).toHaveLength(1);
    expect((listNotifications("home", "alice", db) as { type: string }[]).some((item) => item.type === "request_approved")).toBe(false);
    markNotificationRead("home", "owner", notifications[0].id, db, 123); markNotificationRead("home", "owner", notifications[0].id, db, 456);
    expect((listNotifications("home", "owner", db) as { readAt: number | null }[])[0].readAt).toBe(123);
    expect(db.sqlite.prepare("pragma foreign_key_check").all()).toEqual([]);
    db.sqlite.close();
  });

  test("rejects or withdraws exactly once and freezes decisions and request identity", () => {
    const db = fixture();
    const rejected = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"]), idempotencyKey: "reject" }, db);
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: rejected.id, decision: "reject", comment: "Not mine", idempotencyKey: "reject-a" }, db).status).toBe("rejected");
    expect(() => decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: rejected.id, decision: "approve", idempotencyKey: "late" }, db)).toThrow(/resolved/);
    expect(() => db.sqlite.prepare("update expense_request set candidate_user_ids='[]' where id=?").run(rejected.id)).toThrow(/frozen/);
    const withdrawn = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "bob"]), idempotencyKey: "withdraw" }, db);
    expect(withdrawExpenseRequest({ householdId: "home", actorUserId: "owner", requestId: withdrawn.id, reason: "Duplicate" }, db).status).toBe("withdrawn");
    expect(() => withdrawExpenseRequest({ householdId: "home", actorUserId: "owner", requestId: withdrawn.id }, db)).toThrow(/pending/);
    db.sqlite.close();
  });

  test("enforces safe-integer storage and sealed aggregate/decision immutability in SQLite", () => {
    const db = fixture();
    const request = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"]), idempotencyKey: "guards" }, db);
    expect(() => db.sqlite.prepare("insert into expense_participant values(?,?)").run(request.proposedRevisionId, "bob")).toThrow(/unsealed/);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: request.id, decision: "approve", idempotencyKey: "guard-vote" }, db);
    expect(() => db.sqlite.prepare("update expense_approval set comment='changed' where request_id=?").run(request.id)).toThrow(/immutable/);
    expect(() => db.sqlite.prepare("delete from expense_approval where request_id=?").run(request.id)).toThrow(/cannot be deleted/);
    const now = Date.now(); const period = db.sqlite.prepare("select id from household_currency_period where household_id='home'").get() as { id: string };
    db.sqlite.prepare("insert into expense(id,household_id,created_by,created_at,updated_at) values('unsafe','home','owner',?,?)").run(now, now);
    expect(() => db.sqlite.prepare(`insert into expense_revision(id,expense_id,household_id,revision_number,currency_period_id,ledger_amount_minor,ledger_currency,original_text,description,expense_date,frequency,expectation,actor_user_id,created_at)
      values('unsafe-r','unsafe','home',1,?,1.5,'NZD','x','x','2026-11-27','one_off','expected','owner',?)`).run(period.id, now)).toThrow(/safe integer/);
    db.sqlite.close();
  });

  test("uses union consent for update, tombstone revisions for delete, and restores through policy", () => {
    const db = fixture();
    const created = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "base" }, db);
    const expenseId = created.expenseId;
    const update = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "update", expenseId, expectedRevisionId: created.proposedRevisionId, content: content(["owner", "alice"], 1_500), idempotencyKey: "update" }, db);
    expect(update.candidateUserIds).toEqual(["alice"]);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: update.id, decision: "approve", idempotencyKey: "update-a" }, db);
    const deletion = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId, expectedRevisionId: update.proposedRevisionId, idempotencyKey: "delete" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: deletion.id, decision: "approve", idempotencyKey: "delete-a" }, db);
    expect(listActualExpenses("home", "owner", db)).toEqual([]);
    const restore = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "restore", expenseId, expectedRevisionId: deletion.proposedRevisionId, idempotencyKey: "restore" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: restore.id, decision: "approve", idempotencyKey: "restore-a" }, db);
    expect(listActualExpenses("home", "owner", db)).toHaveLength(1);
    expect(getExpenseDetail(expenseId, "home", "owner", db).revisions).toHaveLength(4);
    db.sqlite.close();
  });

  test("rejects sequential stale update/delete/restore while replaying an identical completed request", () => {
    const db = fixture();
    const created = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "stale-create" }, db);
    const updatedInput = { householdId: "home", actorUserId: "owner", operation: "update" as const, expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, content: { ...content(["owner"]), description: "Updated" }, idempotencyKey: "stale-update" };
    const updated = submitExpenseRequest(updatedInput, db);
    expect(submitExpenseRequest(updatedInput, db).id).toBe(updated.id);
    try { submitExpenseRequest({ ...updatedInput, idempotencyKey: "stale-update-2" }, db); throw new Error("expected stale conflict"); } catch (error) { expect(error).toMatchObject({ status: 409, message: expect.stringMatching(/changed since it was loaded/) }); }
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, idempotencyKey: "stale-delete" }, db)).toThrow(/changed since it was loaded/);
    const deleted = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId: created.expenseId, expectedRevisionId: updated.proposedRevisionId, idempotencyKey: "delete-current" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: deleted.id, decision: "approve", idempotencyKey: "delete-current-approve" }, db);
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "restore", expenseId: created.expenseId, expectedRevisionId: updated.proposedRevisionId, idempotencyKey: "stale-restore" }, db)).toThrow(/changed since it was loaded/);
    expect(deleted.status).toBe("pending");
    db.sqlite.close();
  });

  test("immediately confirmed creates notify every other current household member once", () => {
    const db = fixture();
    submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "immediate-notification" }, db);
    for (const member of ["alice", "bob"]) expect((listNotifications("home", member, db) as { type: string }[]).filter((item) => item.type === "expense_confirmed")).toHaveLength(1);
    expect(listNotifications("home", "owner", db)).toEqual([]);
    db.sqlite.close();
  });

  test("requires and validates explicit target amount/currency confirmation for cross-period updates", () => {
    const db = fixture();
    scheduleHouseholdCurrencyChange({ householdId: "home", actorUserId: "owner", currency: "AUD", effectiveFrom: "2026-11-28", now: new Date("2026-11-26T12:00:00Z") }, db);
    const created = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "period-create", now: new Date("2026-11-28T12:00:00Z").getTime() }, db);
    const moved = { ...content(["owner"], 1_300), ledgerCurrency: "AUD", expenseDate: "2026-11-28", description: "Moved period" };
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "update", expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, content: moved, idempotencyKey: "period-no-confirm", now: new Date("2026-11-28T12:00:00Z").getTime() }, db)).toThrow(/explicit confirmation/);
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "update", expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, content: moved, crossPeriodConfirmation: { ledgerAmountMinor: 1_250, ledgerCurrency: "AUD" }, idempotencyKey: "period-wrong", now: new Date("2026-11-28T12:00:00Z").getTime() }, db)).toThrow(/explicit confirmation/);
    const updated = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "update", expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, content: moved, crossPeriodConfirmation: { ledgerAmountMinor: 1_300, ledgerCurrency: "AUD" }, idempotencyKey: "period-confirmed", now: new Date("2026-11-28T12:00:00Z").getTime() }, db);
    expect(updated.status).toBe("approved");
    expect(listActualExpenses("home", "owner", { currency: "AUD" }, db)[0]).toMatchObject({ amountMinor: 1_300, currency: "AUD", expenseDate: "2026-11-28" });
    db.sqlite.close();
  });

  test("rejects newly archived taxonomy while preserving unchanged historical snapshots through delete and restore", () => {
    const db = fixture(); const now = Date.now();
    const category = db.sqlite.prepare("select id,label from category where household_id='home' and key='groceries'").get() as { id: string; label: string };
    db.sqlite.prepare("insert into tag(id,household_id,name,normalized_name,created_at,updated_at) values('tag-old','home','Original tag','original tag',?,?)").run(now, now);
    const created = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: { ...content(["owner"]), categoryId: category.id, tagIds: ["tag-old"] }, idempotencyKey: "taxonomy-create" }, db);
    archiveCategory("home", category.id, db); db.sqlite.prepare("update tag set archived_at=?,name='Renamed tag' where id='tag-old'").run(now);
    db.sqlite.prepare("update category set label='Renamed category' where id=?").run(category.id);
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: { ...content(["alice"]), categoryId: category.id }, idempotencyKey: "archived-category" }, db)).toThrow(/Archived categories/);
    expect(() => submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: { ...content(["alice"]), tagIds: ["tag-old"] }, idempotencyKey: "archived-tag" }, db)).toThrow(/Archived tags/);
    const updated = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "update", expenseId: created.expenseId, expectedRevisionId: created.proposedRevisionId, content: { ...content(["owner"]), description: "Other field", categoryId: category.id, tagIds: ["tag-old"] }, idempotencyKey: "taxonomy-update" }, db);
    const deleted = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId: created.expenseId, expectedRevisionId: updated.proposedRevisionId, idempotencyKey: "taxonomy-delete" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: deleted.id, decision: "approve", idempotencyKey: "taxonomy-delete-approve" }, db);
    const restored = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "restore", expenseId: created.expenseId, expectedRevisionId: deleted.proposedRevisionId, idempotencyKey: "taxonomy-restore" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: restored.id, decision: "approve", idempotencyKey: "taxonomy-restore-approve" }, db);
    const detail = getExpenseDetail(created.expenseId, "home", "owner", db);
    expect(detail.revisions.at(-1)).toMatchObject({ category: { id: category.id, label: category.label }, tags: [{ id: "tag-old", name: "Original tag" }] });
    expect(restored.status).toBe("pending");
    db.sqlite.close();
  });

  test("implements ANY_ONE reject-then-approve and all-reject terminal outcomes", () => {
    const db = fixture();
    const first = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "any-create-1" }, db);
    const deletion = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId: first.expenseId, expectedRevisionId: first.proposedRevisionId, idempotencyKey: "any-delete-1" }, db);
    expect(deletion.policy).toBe("any_one");
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: deletion.id, decision: "reject", idempotencyKey: "any-r1" }, db).status).toBe("pending");
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "bob", requestId: deletion.id, decision: "approve", idempotencyKey: "any-a1" }, db).status).toBe("approved");
    const second = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"]), idempotencyKey: "any-create-2" }, db);
    const allReject = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "delete", expenseId: second.expenseId, expectedRevisionId: second.proposedRevisionId, idempotencyKey: "any-delete-2" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: allReject.id, decision: "reject", idempotencyKey: "any-r2a" }, db);
    expect(decideExpenseRequest({ householdId: "home", actorUserId: "bob", requestId: allReject.id, decision: "reject", idempotencyKey: "any-r2b" }, db).status).toBe("rejected");
    db.sqlite.close();
  });

  test("counts household facts once while full amounts overlap personal and shared member analytics", () => {
    const db = fixture();
    submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: content(["alice"], 1_000), idempotencyKey: "personal" }, db);
    const shared = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"], 2_000), idempotencyKey: "shared-2" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: shared.id, decision: "approve", idempotencyKey: "shared-approve" }, db);
    expect(spendingSummary("home", "owner", "NZD", db)).toEqual({ currency: "NZD", householdTotalMinor: "3000", members: [
      { userId: "alice", personalMinor: "1000", sharedMinor: "2000", involvedMinor: "3000" },
      { userId: "owner", personalMinor: "0", sharedMinor: "2000", involvedMinor: "2000" },
    ] });
    db.sqlite.close();
  });

  test("reconciles the three-member overlapping participation example without inflating household total", () => {
    const db = fixture();
    const first = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"], 120), idempotencyKey: "metric-1" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: first.id, decision: "approve", idempotencyKey: "metric-1a" }, db);
    const second = submitExpenseRequest({ householdId: "home", actorUserId: "alice", operation: "create", content: content(["alice", "bob"], 80), idempotencyKey: "metric-2" }, db);
    decideExpenseRequest({ householdId: "home", actorUserId: "bob", requestId: second.id, decision: "approve", idempotencyKey: "metric-2a" }, db);
    submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner"], 50), idempotencyKey: "metric-3" }, db);
    expect(spendingSummary("home", "owner", "NZD", db)).toEqual({ currency: "NZD", householdTotalMinor: "250", members: [
      { userId: "alice", personalMinor: "0", sharedMinor: "200", involvedMinor: "200" },
      { userId: "bob", personalMinor: "0", sharedMinor: "80", involvedMinor: "80" },
      { userId: "owner", personalMinor: "50", sharedMinor: "120", involvedMinor: "170" },
    ] });
    db.sqlite.close();
  });

  test("rolls back approval, finalization, and outcome when notification persistence fails", () => {
    const db = fixture();
    const request = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"]), idempotencyKey: "rollback-create" }, db);
    db.sqlite.exec("create trigger reject_final_notification before insert on notification begin select raise(abort, 'injected notification failure'); end");
    expect(() => decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: request.id, decision: "approve", idempotencyKey: "rollback-approve" }, db)).toThrow(/injected notification failure/);
    expect(db.sqlite.prepare("select state from expense_request where id=?").get(request.id)).toEqual({ state: "pending" });
    expect(db.sqlite.prepare("select 1 from expense_approval where request_id=?").get(request.id)).toBeUndefined();
    expect(db.sqlite.prepare("select current_revision_id currentRevisionId from expense where id=?").get(request.expenseId)).toEqual({ currentRevisionId: null });
    db.sqlite.close();
  });

  test("rejects cross-household detail and approval access", () => {
    const db = fixture(); const now = Date.now(); addUser(db, "outsider");
    db.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('other','Other','NZD','Pacific/Auckland','outsider',?,?)").run(now, now);
    db.sqlite.prepare("insert into membership values('other','outsider','owner',?)").run(now); initializeHouseholdLedger("other", "NZD", "outsider", db, now);
    const request = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"]), idempotencyKey: "isolation" }, db);
    expect(() => getExpenseDetail(request.expenseId, "home", "outsider", db)).toThrow();
    expect(() => decideExpenseRequest({ householdId: "home", actorUserId: "outsider", requestId: request.id, decision: "approve", idempotencyKey: "forged" }, db)).toThrow();
    expect(() => getExpenseDetail(request.expenseId, "other", "outsider", db)).toThrow(/not found/);
    db.sqlite.close();
  });

  test("cancels affected pending requests in the same membership-removal transaction", () => {
    const db = fixture();
    const request = submitExpenseRequest({ householdId: "home", actorUserId: "owner", operation: "create", content: content(["owner", "alice"]), idempotencyKey: "remove" }, db);
    removeHouseholdMember("home", "owner", "alice", db);
    expect((db.sqlite.prepare("select state,resolution_cause cause from expense_request where id=?").get(request.id))).toEqual({ state: "cancelled", cause: "membership_removal" });
    const detail = getExpenseDetail(request.expenseId, "home", "owner", db);
    expect(detail.requests[0]).toMatchObject({ operation: "create", status: "cancelled", requester: { id: "owner", name: "owner" }, candidateUserIds: ["alice"], resolutionActor: { id: "owner", name: "owner" }, resolutionCause: "membership_removal" });
    expect(db.sqlite.prepare("select actor_user_id actorUserId from notification where request_id=? and type='request_cancelled'").get(request.id)).toEqual({ actorUserId: "owner" });
    expect(() => decideExpenseRequest({ householdId: "home", actorUserId: "alice", requestId: request.id, decision: "approve", idempotencyKey: "removed" }, db)).toThrow();
    db.sqlite.close();
  });
});

describe("M4.1 to M4.2 migration safety", () => {
  test("refuses a populated legacy allocation database before dropping monetary history", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "annoying-m42-upgrade-")); directories.push(directory); const sqlite = new Database(path.join(directory, "legacy.db"));
    for (const file of ["0000_graceful_pandemic.sql", "0001_rate_limit_id.sql", "0002_regular_squirrel_girl.sql"]) sqlite.exec(fs.readFileSync(path.join(process.cwd(), "drizzle", file), "utf8").replaceAll("--> statement-breakpoint", ""));
    const now = Date.now(); sqlite.prepare("insert into user(id,name,email,email_verified,created_at,updated_at) values('u','User','u@example.test',0,?,?)").run(now, now);
    sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values('h','Home','NZD','Pacific/Auckland','u',?,?)").run(now, now);
    sqlite.prepare("insert into membership values('h','u','owner',?)").run(now);
    sqlite.exec(fs.readFileSync(path.join(process.cwd(), "drizzle", "0003_nostalgic_hellfire_club.sql"), "utf8").replaceAll("--> statement-breakpoint", ""));
    const period = sqlite.prepare("select id from household_currency_period where household_id='h'").get() as { id: string };
    sqlite.prepare("insert into expense values('e','h','u',null,null,?,?)").run(now, now);
    sqlite.prepare("insert into expense_revision(id,expense_id,household_id,revision_number,currency_period_id,ledger_amount_minor,ledger_currency,original_text,description,expense_date,frequency,expectation,actor_user_id,created_at) values('r','e','h',1,?,100,'NZD','x','x','2026-11-27','one_off','expected','u',?)").run(period.id, now);
    sqlite.prepare("insert into expense_allocation values('r','u',100)").run();
    expect(() => sqlite.exec(fs.readFileSync(path.join(process.cwd(), "drizzle", "0004_sour_randall.sql"), "utf8").replaceAll("--> statement-breakpoint", ""))).toThrow(/CHECK constraint/);
    expect(sqlite.prepare("select amount_minor amount from expense_allocation").get()).toEqual({ amount: 100 }); sqlite.close();
  });
});
