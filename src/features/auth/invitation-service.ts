import "server-only";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";
import { hashToken, newId } from "./server";

type Store = ReturnType<typeof openDatabase>;
const CLAIM_TTL_MS = 5 * 60_000;
export type InvitationClaim = { claimId: string; tokenHash: string; expiresAt: number };

export function claimInvitation(token: string, email: string | null, store: Store = database, now = Date.now()): InvitationClaim {
  if (token.length < 32) throw new Response("Invitation is invalid, expired, or already used.", { status: 409 });
  const tokenHash = hashToken(token); const claimId = newId(); const claimExpiresAt = now + CLAIM_TTL_MS;
  const result = store.sqlite.prepare(`update invitation set claim_id=?, claim_expires_at=?, processing_email=?, processing_at=?
    where token_hash=? and revoked_at is null and consumed_at is null and expires_at>? and (claim_id is null or claim_expires_at<=?)`)
    .run(claimId, claimExpiresAt, email, now, tokenHash, now, now);
  if (result.changes !== 1) throw new Response("Invitation is invalid, expired, in use, or already consumed.", { status: 409 });
  return { claimId, tokenHash, expiresAt: claimExpiresAt };
}

export function releaseInvitationClaim(claim: InvitationClaim, store: Store = database) {
  return store.sqlite.prepare(`update invitation set claim_id=null, claim_expires_at=null, processing_email=null, processing_at=null
    where token_hash=? and claim_id=? and consumed_at is null`).run(claim.tokenHash, claim.claimId).changes === 1;
}

export function completeInvitationClaim(claim: InvitationClaim, userId: string, store: Store = database, now = Date.now()) {
  return store.sqlite.transaction(() => {
    const invite = store.sqlite.prepare(`select id, household_id as householdId from invitation
      where token_hash=? and claim_id=? and claim_expires_at>? and expires_at>? and revoked_at is null and consumed_at is null`).get(claim.tokenHash, claim.claimId, now, now) as { id: string; householdId: string } | undefined;
    if (!invite) throw new Response("Invitation claim is no longer valid.", { status: 409 });
    store.sqlite.prepare("insert into membership(household_id,user_id,role,created_at) values(?,?,'member',?) on conflict(household_id,user_id) do nothing").run(invite.householdId, userId, now);
    const consumed = store.sqlite.prepare(`update invitation set consumed_at=?, consumed_by=?, claim_id=null, claim_expires_at=null, processing_email=null, processing_at=null
      where id=? and claim_id=? and revoked_at is null and consumed_at is null and expires_at>?`).run(now, userId, invite.id, claim.claimId, now);
    if (consumed.changes !== 1) throw new Response("Invitation claim was lost.", { status: 409 });
    store.sqlite.prepare(`insert into user_preference(user_id,active_household_id,updated_at) values(?,?,?)
      on conflict(user_id) do update set active_household_id=excluded.active_household_id,updated_at=excluded.updated_at`).run(userId, invite.householdId, now);
    return invite.householdId;
  }).immediate();
}
