import "server-only";
import { randomUUID } from "node:crypto";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";

type Store = ReturnType<typeof openDatabase>;

export function cancelRequestsForMemberInTransaction(householdId: string, removedUserId: string, actorUserId: string, store: Store = database, now = Date.now()) {
  const requests = store.sqlite.prepare(`select distinct q.id,q.requester_user_id requesterUserId,q.expense_id expenseId
    from expense_request q left join expense_participant bp on bp.revision_id=q.base_revision_id left join expense_participant pp on pp.revision_id=q.proposed_revision_id
    where q.household_id=? and q.state='pending' and (q.requester_user_id=? or bp.user_id=? or pp.user_id=? or exists(select 1 from json_each(q.candidate_user_ids) where value=?))`).all(householdId, removedUserId, removedUserId, removedUserId, removedUserId) as { id: string; requesterUserId: string; expenseId: string }[];
  for (const request of requests) {
    store.sqlite.prepare("update expense_request set state='cancelled',decided_at=?,resolved_by_user_id=?,resolution_cause='membership_removal',resolution_reason=? where id=? and state='pending'").run(now, actorUserId, `Membership removed: ${removedUserId}`, request.id);
    if (request.requesterUserId !== removedUserId) store.sqlite.prepare(`insert into notification(id,household_id,recipient_user_id,type,actor_user_id,expense_id,request_id,dedupe_key,created_at)
      values(?,?,?,?,?,?,?,?,?) on conflict(household_id,recipient_user_id,dedupe_key) do nothing`).run(randomUUID(), householdId, request.requesterUserId, "request_cancelled", actorUserId, request.expenseId, request.id, `cancelled:${request.id}:${request.requesterUserId}`, now);
  }
  return requests.length;
}
