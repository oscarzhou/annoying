import "server-only";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";
import { newId } from "./server";
import { initializeHouseholdLedger } from "@/features/ledger/currency-period-service";

type Store = ReturnType<typeof openDatabase>;
export type SetupClaim = { attemptId: string; email: string; startedAt: number };

export function claimSetup(email: string, store: Store = database, now = Date.now()): SetupClaim {
  const claim = { attemptId: newId(), email, startedAt: now };
  const result = store.sqlite.prepare(`update instance_state set status='provisioning', provisioning_email=?, provisioning_started_at=?, provisioning_attempt_id=?, updated_at=?
    where id=1 and status='uninitialized'`).run(email, now, claim.attemptId, now);
  if (result.changes !== 1) throw new Response("This instance is already initialized or setup is in progress.", { status: 409 });
  return claim;
}

export function releaseSetupClaim(claim: SetupClaim, store: Store = database, now = Date.now()) {
  return store.sqlite.prepare(`update instance_state set status='uninitialized', provisioning_email=null, provisioning_started_at=null, provisioning_attempt_id=null, updated_at=?
    where id=1 and status='provisioning' and provisioning_attempt_id=?`).run(now, claim.attemptId).changes === 1;
}

export function recoverStaleSetup(store: Store = database, now = Date.now(), staleMs = 10 * 60_000) {
  return store.sqlite.transaction(() => {
    const state = store.sqlite.prepare("select provisioning_attempt_id as attemptId, provisioning_started_at as startedAt from instance_state where id=1 and status='provisioning'").get() as { attemptId: string | null; startedAt: number | null } | undefined;
    if (!state || state.startedAt === null || state.startedAt > now - staleMs) return false;
    const result = state.attemptId
      ? store.sqlite.prepare(`update instance_state set status='uninitialized', provisioning_email=null, provisioning_started_at=null, provisioning_attempt_id=null, updated_at=?
          where id=1 and status='provisioning' and provisioning_attempt_id=?`).run(now, state.attemptId)
      : store.sqlite.prepare(`update instance_state set status='uninitialized', provisioning_email=null, provisioning_started_at=null, updated_at=?
          where id=1 and status='provisioning' and provisioning_attempt_id is null and provisioning_started_at=?`).run(now, state.startedAt);
    return result.changes === 1;
  }).immediate();
}

export function completeSetup(claim: SetupClaim, userId: string, group: { name: string; currency: string; timezone: string }, store: Store = database, now = Date.now()) {
  return store.sqlite.transaction(() => {
    const householdId = newId();
    store.sqlite.prepare("insert into household(id,name,default_currency,timezone,created_by,created_at,updated_at) values(?,?,?,?,?,?,?)").run(householdId, group.name, group.currency, group.timezone, userId, now, now);
    store.sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values(?,?,'owner',?)").run(householdId, userId, now);
    initializeHouseholdLedger(householdId, group.currency, userId, store, now);
    store.sqlite.prepare("insert into user_preference(user_id,active_household_id,updated_at) values(?,?,?)").run(userId, householdId, now);
    const result = store.sqlite.prepare(`update instance_state set status='initialized', initialized_at=?, provisioning_email=null, provisioning_started_at=null, provisioning_attempt_id=null, updated_at=?
      where id=1 and status='provisioning' and provisioning_attempt_id=?`).run(now, now, claim.attemptId);
    if (result.changes !== 1) throw new Response("Setup claim was lost.", { status: 409 });
    return householdId;
  }).immediate();
}
