import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";
import { evaluateApprovalDecision, isMetadataOnlyUpdate, resolveApprovalPolicy, type ApprovalDecision, type ExpenseOperation } from "@/domain/approval-policy";
import { validateExpenseContent, type ForeignDetail } from "@/domain/expense";
import { MAX_STORED_MINOR } from "@/domain/money";
import { validateParticipantIds } from "@/domain/participants";
import { requireCurrentMembership } from "@/features/auth/membership-service";
import { householdLocalDate, resolveCurrencyPeriod } from "./currency-period-service";

type Store = ReturnType<typeof openDatabase>;
type Policy = "none" | "all_required" | "any_one";
type RequestState = "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";
export class LedgerError extends Error { constructor(message: string, readonly status = 400) { super(message); } }

export type RevisionContent = {
  ledgerAmountMinor: number; ledgerCurrency: string; expenseDate: string; originalText: string; description: string;
  coarseTime?: "morning" | "afternoon" | "evening"; exactTime?: string;
  categoryId?: string; frequency: "recurring" | "one_off" | "unknown"; expectation: "expected" | "unexpected" | "unknown";
  foreign?: ForeignDetail; tagIds?: readonly string[]; participantUserIds: readonly string[];
};

type RequestRow = { id: string; householdId: string; expenseId: string; operation: ExpenseOperation; requesterUserId: string; baseRevisionId: string | null; proposedRevisionId: string; policy: Policy; candidateUserIds: string; state: RequestState };
export type ExpenseRequestDto = {
  id: string; householdId: string; expenseId: string; operation: ExpenseOperation; status: RequestState; policy: Policy;
  requester: { id: string; name: string }; baseRevisionId: string | null; proposedRevisionId: string;
  candidateUserIds: string[]; candidates: { id: string; name: string }[];
  decisions: { userId: string; userName: string; decision: ApprovalDecision; comment: string | null; decidedAt: number }[];
  createdAt: number; resolvedAt: number | null; resolutionActor: { id: string; name: string } | null; resolutionCause: string | null; resolutionReason: string | null;
  base: ExpenseRevisionDto | null; proposed: ExpenseRevisionDto;
};
export type ExpenseRevisionDto = {
  id: string; expenseId: string; revisionNumber: number; currencyPeriodId: string; ledgerAmountMinor: number; ledgerCurrency: string;
  originalText: string; description: string; expenseDate: string; coarseTime: string | null; exactTime: string | null;
  category: { id: string; label: string } | null; frequency: RevisionContent["frequency"]; expectation: RevisionContent["expectation"];
  deleted: boolean; sealedAt: number; participantUserIds: string[]; participants: { id: string; name: string }[]; tags: { id: string; name: string }[]; actorUserId: string; actorName: string; createdAt: number;
  foreign: { amountMinor: number; currency: string; rateNumerator: string; rateDenominator: string; source: ForeignDetail["source"]; rateDate: string | null } | null;
};
export type ActualExpenseDto = {
  id: string; revisionId: string; amountMinor: number; currency: string; expenseDate: string; description: string;
  category: { id: string; label: string; iconKey: string; colorKey: string } | null; participantUserIds: string[]; participants: { id: string; name: string }[];
};
export type NotificationDto = {
  id: string; type: string; actorUserId: string | null; actorName: string | null; expenseId: string | null; requestId: string | null; createdAt: number; readAt: number | null;
};
export type CrossPeriodConfirmation = { ledgerAmountMinor: number; ledgerCurrency: string };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  return JSON.stringify(value);
}
const fingerprint = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
function boundedId(value: string, label: string) { const result = value.trim(); if (!result || result.length > 128) throw new LedgerError(`${label} is required.`); return result; }
function boundedComment(value?: string) { if (value === undefined || value.trim() === "") return null; const result = value.trim(); if (result.length > 500) throw new LedgerError("Comment must be 500 characters or fewer."); return result; }

function idempotentResult(store: Store, householdId: string, actorId: string, scope: string, key: string, payload: unknown) {
  boundedId(key, "Idempotency key"); const digest = fingerprint(payload);
  const row = store.sqlite.prepare("select fingerprint,result_type resultType,result_id resultId from expense_idempotency where household_id=? and user_id=? and action_scope=? and key=?").get(householdId, actorId, scope, key) as { fingerprint: string; resultType: string; resultId: string } | undefined;
  if (row && row.fingerprint !== digest) throw new LedgerError("Idempotency key was already used with different input.", 409);
  return { digest, row };
}
function storeIdempotency(store: Store, householdId: string, actorId: string, scope: string, key: string, digest: string, resultType: string, resultId: string, now: number) {
  store.sqlite.prepare("insert into expense_idempotency(household_id,user_id,action_scope,key,fingerprint,result_type,result_id,created_at) values(?,?,?,?,?,?,?,?)").run(householdId, actorId, scope, key, digest, resultType, resultId, now);
}
function currentMembers(store: Store, householdId: string) { return (store.sqlite.prepare("select user_id userId from membership where household_id=? order by user_id").all(householdId) as { userId: string }[]).map((row) => row.userId); }
function userNames(store: Store, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, string>();
  const placeholders = unique.map(() => "?").join(",");
  const rows = store.sqlite.prepare(`select id,name from user where id in (${placeholders})`).all(...unique) as { id: string; name: string }[];
  return new Map(rows.map((row) => [row.id, row.name]));
}
function revisionParticipants(store: Store, revisionId: string) { return (store.sqlite.prepare("select user_id userId from expense_participant where revision_id=? order by user_id").all(revisionId) as { userId: string }[]).map((row) => row.userId); }
function notify(store: Store, input: { householdId: string; recipientId: string; type: string; actorId?: string; expenseId?: string; requestId?: string; dedupeKey: string; now: number }) {
  store.sqlite.prepare(`insert into notification(id,household_id,recipient_user_id,type,actor_user_id,expense_id,request_id,dedupe_key,created_at)
    values(?,?,?,?,?,?,?,?,?) on conflict(household_id,recipient_user_id,dedupe_key) do nothing`).run(randomUUID(), input.householdId, input.recipientId, input.type, input.actorId ?? null, input.expenseId ?? null, input.requestId ?? null, input.dedupeKey, input.now);
}
function notifyConfirmedCreate(store: Store, input: { householdId: string; requesterId: string; actorId: string; expenseId: string; requestId: string; now: number }) {
  for (const memberId of currentMembers(store, input.householdId)) if (memberId !== input.requesterId) notify(store, { householdId: input.householdId, recipientId: memberId, type: "expense_confirmed", actorId: input.actorId, expenseId: input.expenseId, requestId: input.requestId, dedupeKey: `confirmed:${input.requestId}:${memberId}`, now: input.now });
}

type HistoricalTaxonomy = { categoryId?: string; categoryLabel?: string; tags: ReadonlyMap<string, string> };
function validateAndBuildRevision(store: Store, householdId: string, actorId: string, expenseId: string, content: RevisionContent, isDeleted: boolean, now: number, historicalTaxonomy?: HistoricalTaxonomy) {
  const participants = validateParticipantIds(content.participantUserIds);
  const members = new Set(currentMembers(store, householdId));
  for (const userId of participants) if (!members.has(userId)) throw new LedgerError("Every new participant must be a current member of this household.", 409);
  const household = store.sqlite.prepare("select timezone from household where id=?").get(householdId) as { timezone: string } | undefined;
  if (!household) throw new LedgerError("Household not found.", 404);
  if (content.expenseDate > householdLocalDate(new Date(now), household.timezone)) throw new LedgerError("Future-dated actual expenses are not supported.");
  const period = resolveCurrencyPeriod(householdId, content.expenseDate, store);
  validateExpenseContent({ ...content, periodCurrency: period.currency });
  let categoryLabel: string | null = null;
  if (content.categoryId) {
    const row = store.sqlite.prepare("select label,archived_at archivedAt from category where id=? and household_id=?").get(content.categoryId, householdId) as { label: string; archivedAt: number | null } | undefined;
    if (!row) throw new LedgerError("Category does not belong to this household.");
    if (row.archivedAt !== null && historicalTaxonomy?.categoryId !== content.categoryId) throw new LedgerError("Archived categories cannot be newly assigned.", 409);
    categoryLabel = historicalTaxonomy?.categoryId === content.categoryId ? historicalTaxonomy.categoryLabel ?? row.label : row.label;
  }
  const tagIds = [...new Set(content.tagIds ?? [])].sort();
  if (tagIds.length !== (content.tagIds ?? []).length) throw new LedgerError("Tags must be unique.");
  const tags = tagIds.map((tagId) => { const row = store.sqlite.prepare("select name,archived_at archivedAt from tag where id=? and household_id=?").get(tagId, householdId) as { name: string; archivedAt: number | null } | undefined; if (!row) throw new LedgerError("Tag does not belong to this household."); if (row.archivedAt !== null && !historicalTaxonomy?.tags.has(tagId)) throw new LedgerError("Archived tags cannot be newly assigned.", 409); return { id: tagId, name: historicalTaxonomy?.tags.get(tagId) ?? row.name }; });
  const revisionNumber = (store.sqlite.prepare("select coalesce(max(revision_number),0)+1 value from expense_revision where expense_id=?").get(expenseId) as { value: number }).value;
  const revisionId = randomUUID();
  const foreign = content.foreign;
  store.sqlite.prepare(`insert into expense_revision(id,expense_id,household_id,revision_number,currency_period_id,ledger_amount_minor,ledger_currency,original_text,description,expense_date,coarse_time,exact_time,category_id,category_label,frequency,expectation,is_deleted,foreign_amount_minor,foreign_currency,exchange_rate_numerator,exchange_rate_denominator,exchange_rate_source,exchange_rate_date,actor_user_id,created_at)
    values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(revisionId, expenseId, householdId, revisionNumber, period.id, content.ledgerAmountMinor, content.ledgerCurrency, content.originalText.trim(), content.description.trim(), content.expenseDate, content.coarseTime ?? null, content.exactTime ?? null, content.categoryId ?? null, categoryLabel, content.frequency, content.expectation, isDeleted ? 1 : 0, foreign?.amountMinor ?? null, foreign?.currency ?? null, foreign?.rate.numerator.toString() ?? null, foreign?.rate.denominator.toString() ?? null, foreign?.source ?? null, foreign?.rateDate ?? null, actorId, now);
  const addParticipant = store.sqlite.prepare("insert into expense_participant(revision_id,user_id) values(?,?)"); participants.forEach((userId) => addParticipant.run(revisionId, userId));
  const addTag = store.sqlite.prepare("insert into expense_revision_tag(revision_id,tag_id,tag_name) values(?,?,?)"); tags.forEach((tag) => addTag.run(revisionId, tag.id, tag.name));
  store.sqlite.prepare("update expense_revision set sealed_at=? where id=? and sealed_at is null").run(now, revisionId);
  return { revisionId, participants };
}

function revisionContent(store: Store, revisionId: string): RevisionContent {
  const row = store.sqlite.prepare(`select ledger_amount_minor ledgerAmountMinor,ledger_currency ledgerCurrency,expense_date expenseDate,original_text originalText,description,coarse_time coarseTime,exact_time exactTime,category_id categoryId,frequency,expectation,foreign_amount_minor foreignAmountMinor,foreign_currency foreignCurrency,exchange_rate_numerator rateNumerator,exchange_rate_denominator rateDenominator,exchange_rate_source rateSource,exchange_rate_date rateDate from expense_revision where id=? and sealed_at is not null`).get(revisionId) as Record<string, unknown> | undefined;
  if (!row) throw new LedgerError("Confirmed revision not found.", 404);
  const tags = (store.sqlite.prepare("select tag_id tagId from expense_revision_tag where revision_id=? order by tag_id").all(revisionId) as { tagId: string }[]).map((item) => item.tagId);
  const foreign = row.foreignAmountMinor === null ? undefined : { amountMinor: row.foreignAmountMinor as number, currency: row.foreignCurrency as string, rate: { numerator: BigInt(row.rateNumerator as string), denominator: BigInt(row.rateDenominator as string) }, source: row.rateSource as ForeignDetail["source"], rateDate: (row.rateDate as string | null) ?? undefined };
  return { ledgerAmountMinor: row.ledgerAmountMinor as number, ledgerCurrency: row.ledgerCurrency as string, expenseDate: row.expenseDate as string, originalText: row.originalText as string, description: row.description as string, coarseTime: (row.coarseTime as RevisionContent["coarseTime"]) ?? undefined, exactTime: (row.exactTime as string | null) ?? undefined, categoryId: (row.categoryId as string | null) ?? undefined, frequency: row.frequency as RevisionContent["frequency"], expectation: row.expectation as RevisionContent["expectation"], foreign, tagIds: tags, participantUserIds: revisionParticipants(store, revisionId) };
}

function revisionTaxonomy(store: Store, revisionId: string): HistoricalTaxonomy {
  const revision = store.sqlite.prepare("select category_id categoryId,category_label categoryLabel from expense_revision where id=? and sealed_at is not null").get(revisionId) as { categoryId: string | null; categoryLabel: string | null } | undefined;
  if (!revision) throw new LedgerError("Confirmed revision not found.", 404);
  const tags = new Map((store.sqlite.prepare("select tag_id tagId,tag_name tagName from expense_revision_tag where revision_id=?").all(revisionId) as { tagId: string; tagName: string }[]).map((tag) => [tag.tagId, tag.tagName]));
  return { categoryId: revision.categoryId ?? undefined, categoryLabel: revision.categoryLabel ?? undefined, tags };
}

function applyApprovedRevision(store: Store, request: RequestRow, now: number) {
  const revision = store.sqlite.prepare("select sealed_at sealedAt,is_deleted isDeleted from expense_revision where id=? and expense_id=?").get(request.proposedRevisionId, request.expenseId) as { sealedAt: number | null; isDeleted: number } | undefined;
  if (!revision?.sealedAt) throw new LedgerError("Proposal is incomplete.", 409);
  const result = request.baseRevisionId === null
    ? store.sqlite.prepare("update expense set current_revision_id=?,updated_at=? where id=? and current_revision_id is null").run(request.proposedRevisionId, now, request.expenseId)
    : store.sqlite.prepare("update expense set current_revision_id=?,updated_at=? where id=? and current_revision_id=?").run(request.proposedRevisionId, now, request.expenseId, request.baseRevisionId);
  if (result.changes !== 1) throw new LedgerError("Expense changed since this request was submitted.", 409);
}

export function submitExpenseRequest(input: { householdId: string; actorUserId: string; operation: ExpenseOperation; expenseId?: string; expectedRevisionId?: string; crossPeriodConfirmation?: CrossPeriodConfirmation; content?: RevisionContent; idempotencyKey: string; now?: number }, store: Store = database) {
  try {
  return store.sqlite.transaction(() => {
    const now = input.now ?? Date.now(); const householdId = boundedId(input.householdId, "Household"); const actorId = boundedId(input.actorUserId, "Actor"); requireCurrentMembership(householdId, actorId, false, store);
    const scope = `submit:${input.operation}`; const payload = { ...input, now: undefined, participantUserIds: input.content ? validateParticipantIds(input.content.participantUserIds) : undefined, tagIds: input.content?.tagIds ? [...input.content.tagIds].sort() : undefined };
    const idem = idempotentResult(store, householdId, actorId, scope, input.idempotencyKey, payload);
    if (idem.row) return getRequest(idem.row.resultId, householdId, actorId, store);
    const expenseId = input.expenseId ? boundedId(input.expenseId, "Expense") : randomUUID(); let baseRevisionId: string | null = null; let oldParticipants: string[] = []; let historicalTaxonomy: HistoricalTaxonomy | undefined; let content: RevisionContent; let isDeleted = false;
    if (input.operation === "create") {
      if (input.expenseId || input.expectedRevisionId || input.crossPeriodConfirmation || !input.content) throw new LedgerError("Create requires content and no existing expense or revision identifier.");
      store.sqlite.prepare("insert into expense(id,household_id,created_by,created_at,updated_at) values(?,?,?,?,?)").run(expenseId, householdId, actorId, now, now); content = input.content;
    } else {
      const current = store.sqlite.prepare("select current_revision_id currentRevisionId from expense where id=? and household_id=?").get(expenseId, householdId) as { currentRevisionId: string | null } | undefined;
      if (!current?.currentRevisionId) throw new LedgerError("Confirmed expense not found.", 404);
      const expectedRevisionId = boundedId(input.expectedRevisionId ?? "", "Expected revision");
      if (expectedRevisionId !== current.currentRevisionId) throw new LedgerError("Expense changed since it was loaded. Refresh and try again.", 409);
      baseRevisionId = current.currentRevisionId; oldParticipants = revisionParticipants(store, baseRevisionId); historicalTaxonomy = revisionTaxonomy(store, baseRevisionId);
      const currentDeleted = Boolean((store.sqlite.prepare("select is_deleted isDeleted from expense_revision where id=?").get(baseRevisionId) as { isDeleted: number }).isDeleted);
      if (input.operation === "update") {
        if (!input.content || currentDeleted) throw new LedgerError("Update requires active expense content."); content = input.content;
        const currentPeriod = store.sqlite.prepare("select currency_period_id periodId from expense_revision where id=?").get(baseRevisionId) as { periodId: string };
        const targetPeriod = resolveCurrencyPeriod(householdId, content.expenseDate, store);
        if (currentPeriod.periodId !== targetPeriod.id) {
          const confirmation = input.crossPeriodConfirmation;
          if (!confirmation || confirmation.ledgerAmountMinor !== content.ledgerAmountMinor || confirmation.ledgerCurrency !== content.ledgerCurrency || confirmation.ledgerCurrency !== targetPeriod.currency) throw new LedgerError("Moving this expense to another currency period requires explicit confirmation of the target amount and currency.", 409);
        }
      }
      else if (input.operation === "delete") { if (input.content || currentDeleted) throw new LedgerError("Only an active expense can be deleted."); content = revisionContent(store, baseRevisionId); isDeleted = true; }
      else { if (input.content || !currentDeleted) throw new LedgerError("Only a deleted expense can be restored."); content = revisionContent(store, baseRevisionId); }
    }
    const built = validateAndBuildRevision(store, householdId, actorId, expenseId, content, isDeleted, now, historicalTaxonomy);
    const directMetadata = input.operation === "update" && oldParticipants.includes(actorId) && isMetadataOnlyUpdate(revisionContent(store, baseRevisionId!), content);
    const policy = directMetadata
      ? { policy: "none" as const, candidateUserIds: [] as string[] }
      : resolveApprovalPolicy({ operation: input.operation, requesterUserId: actorId, oldParticipantIds: oldParticipants, newParticipantIds: built.participants, currentMemberIds: currentMembers(store, householdId) });
    const requestId = randomUUID(); const state: RequestState = policy.policy === "none" ? "approved" : "pending";
    store.sqlite.prepare(`insert into expense_request(id,household_id,expense_id,operation,requester_user_id,base_revision_id,proposed_revision_id,policy,candidate_user_ids,state,created_at,decided_at,resolved_by_user_id,resolution_cause)
      values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(requestId, householdId, expenseId, input.operation, actorId, baseRevisionId, built.revisionId, policy.policy, JSON.stringify(policy.candidateUserIds), state, now, state === "approved" ? now : null, state === "approved" ? actorId : null, state === "approved" ? "policy_none" : null);
    const request: RequestRow = { id: requestId, householdId, expenseId, operation: input.operation, requesterUserId: actorId, baseRevisionId, proposedRevisionId: built.revisionId, policy: policy.policy, candidateUserIds: JSON.stringify(policy.candidateUserIds), state };
    if (state === "approved") { applyApprovedRevision(store, request, now); if (input.operation === "create") notifyConfirmedCreate(store, { householdId, requesterId: actorId, actorId, expenseId, requestId, now }); }
    else for (const candidateId of policy.candidateUserIds) notify(store, { householdId, recipientId: candidateId, type: `${input.operation}_requested`, actorId, expenseId, requestId, dedupeKey: `request:${requestId}:${candidateId}`, now });
    storeIdempotency(store, householdId, actorId, scope, input.idempotencyKey, idem.digest, "request", requestId, now);
    return getRequest(requestId, householdId, actorId, store);
  }).immediate();
  } catch (error) {
    if (error instanceof LedgerError) throw error;
    if (error instanceof Error && /UNIQUE constraint failed: expense_request\.expense_id/.test(error.message)) throw new LedgerError("A pending request already exists for this expense.", 409);
    throw error;
  }
}

export function decideExpenseRequest(input: { householdId: string; actorUserId: string; requestId: string; decision: ApprovalDecision; comment?: string; idempotencyKey: string; now?: number }, store: Store = database) {
  return store.sqlite.transaction(() => {
    const now = input.now ?? Date.now(); requireCurrentMembership(input.householdId, input.actorUserId, false, store); const comment = boundedComment(input.comment);
    const idem = idempotentResult(store, input.householdId, input.actorUserId, `decision:${input.requestId}`, input.idempotencyKey, { decision: input.decision, comment }); if (idem.row) return getRequest(input.requestId, input.householdId, input.actorUserId, store);
    const request = requestRow(store, input.requestId, input.householdId); if (request.state !== "pending") throw new LedgerError("Request is already resolved.", 409);
    const candidates = JSON.parse(request.candidateUserIds) as string[]; if (!candidates.includes(input.actorUserId)) throw new LedgerError("You are not eligible to decide this request.", 403);
    const existing = store.sqlite.prepare("select decision,comment from expense_approval where request_id=? and user_id=?").get(request.id, input.actorUserId) as { decision: string; comment: string | null } | undefined;
    if (existing) { if (existing.decision !== input.decision || existing.comment !== comment) throw new LedgerError("A different decision is already recorded.", 409); storeIdempotency(store, input.householdId, input.actorUserId, `decision:${input.requestId}`, input.idempotencyKey, idem.digest, "request", request.id, now); return getRequest(request.id, input.householdId, input.actorUserId, store); }
    store.sqlite.prepare("insert into expense_approval(request_id,user_id,decision,comment,decided_at) values(?,?,?,?,?)").run(request.id, input.actorUserId, input.decision, comment, now);
    const decisions = new Map((store.sqlite.prepare("select user_id userId,decision from expense_approval where request_id=?").all(request.id) as { userId: string; decision: ApprovalDecision }[]).map((row) => [row.userId, row.decision]));
    const outcome = evaluateApprovalDecision({ policy: request.policy, candidateUserIds: candidates }, decisions);
    if (outcome !== "pending") {
      if (outcome === "approved") { for (const candidate of candidates) if (!currentMembers(store, input.householdId).includes(candidate)) throw new LedgerError("Required membership changed; request must be cancelled.", 409); applyApprovedRevision(store, request, now); }
      store.sqlite.prepare("update expense_request set state=?,decided_at=?,resolved_by_user_id=?,resolution_cause='decision' where id=? and state='pending'").run(outcome, now, input.actorUserId, request.id);
      if (outcome === "approved" && request.operation === "create") {
        notify(store, { householdId: input.householdId, recipientId: request.requesterUserId, type: "request_approved", actorId: input.actorUserId, expenseId: request.expenseId, requestId: request.id, dedupeKey: `resolved:${request.id}:${request.requesterUserId}`, now });
        notifyConfirmedCreate(store, { householdId: input.householdId, requesterId: request.requesterUserId, actorId: input.actorUserId, expenseId: request.expenseId, requestId: request.id, now });
      } else {
        notify(store, { householdId: input.householdId, recipientId: request.requesterUserId, type: `request_${outcome}`, actorId: input.actorUserId, expenseId: request.expenseId, requestId: request.id, dedupeKey: `resolved:${request.id}:${request.requesterUserId}`, now });
        for (const candidate of candidates) if (candidate !== input.actorUserId && candidate !== request.requesterUserId) notify(store, { householdId: input.householdId, recipientId: candidate, type: `request_${outcome}`, actorId: input.actorUserId, expenseId: request.expenseId, requestId: request.id, dedupeKey: `resolved:${request.id}:${candidate}`, now });
      }
    }
    storeIdempotency(store, input.householdId, input.actorUserId, `decision:${input.requestId}`, input.idempotencyKey, idem.digest, "request", request.id, now);
    return getRequest(request.id, input.householdId, input.actorUserId, store);
  }).immediate();
}

export function withdrawExpenseRequest(input: { householdId: string; actorUserId: string; requestId: string; reason?: string; now?: number }, store: Store = database) {
  return store.sqlite.transaction(() => { const now = input.now ?? Date.now(); requireCurrentMembership(input.householdId, input.actorUserId, false, store); const request = requestRow(store, input.requestId, input.householdId); if (request.requesterUserId !== input.actorUserId) throw new LedgerError("Only the requester may withdraw this request.", 403); if (request.state !== "pending") throw new LedgerError("Only a pending request can be withdrawn.", 409); const reason = boundedComment(input.reason); store.sqlite.prepare("update expense_request set state='withdrawn',decided_at=?,resolved_by_user_id=?,resolution_cause='withdrawal',resolution_reason=? where id=? and state='pending'").run(now, input.actorUserId, reason, request.id); for (const candidate of JSON.parse(request.candidateUserIds) as string[]) if (candidate !== input.actorUserId) notify(store, { householdId: input.householdId, recipientId: candidate, type: "request_withdrawn", actorId: input.actorUserId, expenseId: request.expenseId, requestId: request.id, dedupeKey: `withdrawn:${request.id}:${candidate}`, now }); return getRequest(request.id, input.householdId, input.actorUserId, store); }).immediate();
}

function requestRow(store: Store, requestId: string, householdId: string) { const row = store.sqlite.prepare(`select id,household_id householdId,expense_id expenseId,operation,requester_user_id requesterUserId,base_revision_id baseRevisionId,proposed_revision_id proposedRevisionId,policy,candidate_user_ids candidateUserIds,state from expense_request where id=? and household_id=?`).get(requestId, householdId) as RequestRow | undefined; if (!row?.proposedRevisionId) throw new LedgerError("Request not found.", 404); return row; }
export function getRequest(requestId: string, householdId: string, actorUserId: string, store: Store = database): ExpenseRequestDto {
  requireCurrentMembership(householdId, actorUserId, false, store);
  const row = store.sqlite.prepare(`select q.id,q.household_id householdId,q.expense_id expenseId,q.operation,q.state,q.policy,q.requester_user_id requesterUserId,requester.name requesterName,
    q.base_revision_id baseRevisionId,q.proposed_revision_id proposedRevisionId,q.candidate_user_ids candidateUserIds,q.created_at createdAt,q.decided_at resolvedAt,
    q.resolved_by_user_id resolvedByUserId,resolver.name resolverName,q.resolution_cause resolutionCause,q.resolution_reason resolutionReason
    from expense_request q join user requester on requester.id=q.requester_user_id left join user resolver on resolver.id=q.resolved_by_user_id where q.id=? and q.household_id=?`).get(requestId, householdId) as Record<string, unknown> | undefined;
  if (!row?.proposedRevisionId) throw new LedgerError("Request not found.", 404);
  const candidateUserIds = JSON.parse(row.candidateUserIds as string) as string[];
  const names = new Map((store.sqlite.prepare(`select id,name from user where id in (select value from json_each(?))`).all(row.candidateUserIds) as { id: string; name: string }[]).map((user) => [user.id, user.name]));
  const decisions = store.sqlite.prepare(`select a.user_id userId,u.name userName,a.decision,a.comment,a.decided_at decidedAt from expense_approval a join user u on u.id=a.user_id where a.request_id=? order by a.decided_at,a.user_id`).all(requestId) as ExpenseRequestDto["decisions"];
  return { id: row.id as string, householdId: row.householdId as string, expenseId: row.expenseId as string, operation: row.operation as ExpenseOperation, status: row.state as RequestState, policy: row.policy as Policy,
    requester: { id: row.requesterUserId as string, name: row.requesterName as string }, baseRevisionId: (row.baseRevisionId as string | null), proposedRevisionId: row.proposedRevisionId as string,
    candidateUserIds, candidates: candidateUserIds.map((id) => ({ id, name: names.get(id) ?? "Unknown member" })), decisions, createdAt: row.createdAt as number, resolvedAt: row.resolvedAt as number | null,
    resolutionActor: row.resolvedByUserId ? { id: row.resolvedByUserId as string, name: row.resolverName as string } : null, resolutionCause: row.resolutionCause as string | null, resolutionReason: row.resolutionReason as string | null,
    base: row.baseRevisionId ? readRevisionDto(store, row.baseRevisionId as string) : null, proposed: readRevisionDto(store, row.proposedRevisionId as string) };
}

export type ActualExpenseQuery = { currency?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number };
function actualExpenseRows(householdId: string, store: Store, query: ActualExpenseQuery, bounded: boolean) {
  const limit = query.limit ?? 50; const offset = query.offset ?? 0;
  if ((query.currency && !/^[A-Z]{3}$/.test(query.currency)) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) throw new LedgerError("Expense query is invalid.");
  if (query.dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom)) throw new LedgerError("Start date is invalid.");
  if (query.dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(query.dateTo)) throw new LedgerError("End date is invalid.");
  return store.sqlite.prepare(`select e.id,r.id revisionId,r.ledger_amount_minor amountMinor,r.ledger_currency currency,r.expense_date expenseDate,r.description,
    r.category_id categoryId,r.category_label categoryLabel,c.icon_key iconKey,c.color_key colorKey,
    (select json_group_array(user_id) from (select user_id from expense_participant where revision_id=r.id order by user_id)) participantUserIds
    from expense e join expense_revision r on r.id=e.current_revision_id left join category c on c.id=r.category_id where e.household_id=? and r.is_deleted=0 and r.sealed_at is not null
      and (? is null or r.ledger_currency=?) and (? is null or r.expense_date>=?) and (? is null or r.expense_date<=?)
    order by r.expense_date desc,e.id ${bounded ? "limit ? offset ?" : ""}`).all(householdId, query.currency ?? null, query.currency ?? null, query.dateFrom ?? null, query.dateFrom ?? null, query.dateTo ?? null, query.dateTo ?? null, ...(bounded ? [limit, offset] : [])) as { id: string; revisionId: string; amountMinor: number; currency: string; expenseDate: string; description: string; categoryId: string | null; categoryLabel: string | null; iconKey: string | null; colorKey: string | null; participantUserIds: string }[];
}
function toActualExpense(row: { id: string; revisionId: string; amountMinor: number; currency: string; expenseDate: string; description: string; categoryId: string | null; categoryLabel: string | null; iconKey: string | null; colorKey: string | null; participantUserIds: string }, names: Map<string, string>): ActualExpenseDto {
  const participantUserIds = JSON.parse(row.participantUserIds) as string[];
  return { id: row.id, revisionId: row.revisionId, amountMinor: row.amountMinor, currency: row.currency, expenseDate: row.expenseDate, description: row.description, category: row.categoryId ? { id: row.categoryId, label: row.categoryLabel ?? "Category", iconKey: row.iconKey ?? "book-open", colorKey: row.colorKey ?? "chart-7" } : null, participantUserIds, participants: participantUserIds.map((id) => ({ id, name: names.get(id) ?? "Former member" })) };
}
export function listActualExpenses(householdId: string, actorUserId: string, queryOrStore: ActualExpenseQuery | Store = {}, suppliedStore: Store = database) {
  const store = "sqlite" in queryOrStore ? queryOrStore : suppliedStore; const query = "sqlite" in queryOrStore ? {} : queryOrStore;
  requireCurrentMembership(householdId, actorUserId, false, store);
  const rows = actualExpenseRows(householdId, store, query, true);
  const names = userNames(store, rows.flatMap((row) => JSON.parse(row.participantUserIds) as string[]));
  return rows.map((row) => toActualExpense(row, names));
}
export function spendingTotals(householdId: string, actorUserId: string, query: { dateFrom?: string; dateTo?: string } = {}, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  const rows = actualExpenseRows(householdId, store, query, false);
  const totals = new Map<string, bigint>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0n) + BigInt(row.amountMinor));
  return [...totals.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([currency, total]) => ({ currency, totalMinor: total.toString() }));
}
export function countActualExpenses(householdId: string, actorUserId: string, query: ActualExpenseQuery, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  return actualExpenseRows(householdId, store, query, false).length;
}
export function getExpenseDetail(expenseId: string, householdId: string, actorUserId: string, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  const expense = store.sqlite.prepare("select id,created_by createdBy,created_at createdAt,current_revision_id currentRevisionId from expense where id=? and household_id=?").get(expenseId, householdId);
  if (!expense) throw new LedgerError("Expense not found.", 404);
  const rows = store.sqlite.prepare(`select r.id,r.expense_id expenseId,r.revision_number revisionNumber,r.currency_period_id currencyPeriodId,r.ledger_amount_minor ledgerAmountMinor,r.ledger_currency ledgerCurrency,
    r.original_text originalText,r.description,r.expense_date expenseDate,r.coarse_time coarseTime,r.exact_time exactTime,r.category_id categoryId,r.category_label categoryLabel,r.frequency,r.expectation,
    r.is_deleted isDeleted,r.sealed_at sealedAt,r.foreign_amount_minor foreignAmountMinor,r.foreign_currency foreignCurrency,r.exchange_rate_numerator rateNumerator,r.exchange_rate_denominator rateDenominator,
    r.exchange_rate_source rateSource,r.exchange_rate_date rateDate,r.actor_user_id actorUserId,r.created_at createdAt,
    (select json_group_array(user_id) from (select user_id from expense_participant where revision_id=r.id order by user_id)) participantUserIds
    from expense_revision r where r.expense_id=? and r.household_id=? order by r.revision_number`).all(expenseId, householdId) as Record<string, unknown>[];
  const revisions: ExpenseRevisionDto[] = rows.map((row) => ({ id: row.id as string, expenseId: row.expenseId as string, revisionNumber: row.revisionNumber as number, currencyPeriodId: row.currencyPeriodId as string,
    ledgerAmountMinor: row.ledgerAmountMinor as number, ledgerCurrency: row.ledgerCurrency as string, originalText: row.originalText as string, description: row.description as string, expenseDate: row.expenseDate as string,
    coarseTime: row.coarseTime as string | null, exactTime: row.exactTime as string | null, category: row.categoryId ? { id: row.categoryId as string, label: row.categoryLabel as string } : null,
    frequency: row.frequency as RevisionContent["frequency"], expectation: row.expectation as RevisionContent["expectation"], deleted: Boolean(row.isDeleted), sealedAt: row.sealedAt as number,
    participantUserIds: JSON.parse(row.participantUserIds as string) as string[], participants: [] as { id: string; name: string }[], tags: store.sqlite.prepare("select tag_id id,tag_name name from expense_revision_tag where revision_id=? order by tag_id").all(row.id) as { id: string; name: string }[],
    actorUserId: row.actorUserId as string, actorName: "", createdAt: row.createdAt as number, foreign: row.foreignAmountMinor === null ? null : { amountMinor: row.foreignAmountMinor as number, currency: row.foreignCurrency as string,
      rateNumerator: row.rateNumerator as string, rateDenominator: row.rateDenominator as string, source: row.rateSource as ForeignDetail["source"], rateDate: row.rateDate as string | null } }));
  const names = userNames(store, [...revisions.flatMap((revision) => revision.participantUserIds), ...revisions.map((revision) => revision.actorUserId), (expense as { createdBy: string }).createdBy]);
  for (const revision of revisions) { revision.participants = revision.participantUserIds.map((id) => ({ id, name: names.get(id) ?? "Former member" })); revision.actorName = names.get(revision.actorUserId) ?? "Former member"; }
  const requests = store.sqlite.prepare("select id from expense_request where expense_id=? and household_id=? order by created_at").all(expenseId, householdId) as { id: string }[];
  const expenseRow = expense as { id: string; createdBy: string; createdAt: number; currentRevisionId: string | null };
  return { expense: { ...expenseRow, createdByName: names.get(expenseRow.createdBy) ?? "Former member" }, revisions, requests: requests.map((request) => getRequest(request.id, householdId, actorUserId, store)) };
}
function readRevisionDto(store: Store, revisionId: string): ExpenseRevisionDto {
  const row = store.sqlite.prepare(`select r.id,r.expense_id expenseId,r.revision_number revisionNumber,r.currency_period_id currencyPeriodId,r.ledger_amount_minor ledgerAmountMinor,r.ledger_currency ledgerCurrency,
    r.original_text originalText,r.description,r.expense_date expenseDate,r.coarse_time coarseTime,r.exact_time exactTime,r.category_id categoryId,r.category_label categoryLabel,r.frequency,r.expectation,
    r.is_deleted isDeleted,r.sealed_at sealedAt,r.foreign_amount_minor foreignAmountMinor,r.foreign_currency foreignCurrency,r.exchange_rate_numerator rateNumerator,r.exchange_rate_denominator rateDenominator,
    r.exchange_rate_source rateSource,r.exchange_rate_date rateDate,r.actor_user_id actorUserId,r.created_at createdAt,
    (select json_group_array(user_id) from (select user_id from expense_participant where revision_id=r.id order by user_id)) participantUserIds
    from expense_revision r where r.id=?`).get(revisionId) as Record<string, unknown> | undefined;
  if (!row) throw new LedgerError("Revision not found.", 404);
  const participantUserIds = JSON.parse(row.participantUserIds as string) as string[];
  const names = userNames(store, [...participantUserIds, row.actorUserId as string]);
  return { id: row.id as string, expenseId: row.expenseId as string, revisionNumber: row.revisionNumber as number, currencyPeriodId: row.currencyPeriodId as string,
    ledgerAmountMinor: row.ledgerAmountMinor as number, ledgerCurrency: row.ledgerCurrency as string, originalText: row.originalText as string, description: row.description as string, expenseDate: row.expenseDate as string,
    coarseTime: row.coarseTime as string | null, exactTime: row.exactTime as string | null, category: row.categoryId ? { id: row.categoryId as string, label: row.categoryLabel as string } : null,
    frequency: row.frequency as RevisionContent["frequency"], expectation: row.expectation as RevisionContent["expectation"], deleted: Boolean(row.isDeleted), sealedAt: row.sealedAt as number,
    participantUserIds, participants: participantUserIds.map((id) => ({ id, name: names.get(id) ?? "Former member" })), tags: store.sqlite.prepare("select tag_id id,tag_name name from expense_revision_tag where revision_id=? order by tag_id").all(row.id) as { id: string; name: string }[],
    actorUserId: row.actorUserId as string, actorName: names.get(row.actorUserId as string) ?? "Former member", createdAt: row.createdAt as number, foreign: row.foreignAmountMinor === null ? null : { amountMinor: row.foreignAmountMinor as number, currency: row.foreignCurrency as string,
      rateNumerator: row.rateNumerator as string, rateDenominator: row.rateDenominator as string, source: row.rateSource as ForeignDetail["source"], rateDate: row.rateDate as string | null } };
}
export function listApprovalRequests(householdId: string, actorUserId: string, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  const needsMyApproval = store.sqlite.prepare(`select q.id from expense_request q where q.household_id=? and q.state='pending'
    and exists(select 1 from json_each(q.candidate_user_ids) c where c.value=?) and not exists(select 1 from expense_approval a where a.request_id=q.id and a.user_id=?) order by q.created_at`).all(householdId, actorUserId, actorUserId);
  const waitingForOthers = store.sqlite.prepare("select id from expense_request where household_id=? and requester_user_id=? and state='pending' order by created_at").all(householdId, actorUserId);
  const resolved = store.sqlite.prepare("select id from expense_request where household_id=? and state<>'pending' order by decided_at desc limit 100").all(householdId);
  const mapRows = (rows: unknown[]) => (rows as { id: string }[]).map((request) => getRequest(request.id, householdId, actorUserId, store));
  return { needsMyApproval: mapRows(needsMyApproval), waitingForOthers: mapRows(waitingForOthers), resolved: mapRows(resolved) };
}
export function spendingSummary(householdId: string, actorUserId: string, currency: string, storeOrRange: Store | { dateFrom?: string; dateTo?: string } = database, range: { dateFrom?: string; dateTo?: string } = {}) {
  const store = "sqlite" in storeOrRange ? storeOrRange : database;
  const dates = "sqlite" in storeOrRange ? range : storeOrRange;
  if (!/^[A-Z]{3}$/.test(currency)) throw new LedgerError("An explicit ISO currency scope is required.");
  requireCurrentMembership(householdId, actorUserId, false, store); const expenses = actualExpenseRows(householdId, store, { currency, dateFrom: dates.dateFrom, dateTo: dates.dateTo }, false); const household = expenses.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n); const members = new Map<string, { personal: bigint; shared: bigint }>();
  for (const expense of expenses) { const ids = JSON.parse(expense.participantUserIds) as string[]; for (const id of ids) { const value = members.get(id) ?? { personal: 0n, shared: 0n }; if (ids.length === 1) value.personal += BigInt(expense.amountMinor); else value.shared += BigInt(expense.amountMinor); members.set(id, value); } }
  return { currency, householdTotalMinor: household.toString(), members: [...members.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([userId, value]) => ({ userId, personalMinor: value.personal.toString(), sharedMinor: value.shared.toString(), involvedMinor: (value.personal + value.shared).toString() })) };
}
export function listNotifications(householdId: string, actorUserId: string, store: Store = database): NotificationDto[] { requireCurrentMembership(householdId, actorUserId, false, store); return store.sqlite.prepare("select n.id,n.type,n.actor_user_id actorUserId,actor.name actorName,n.expense_id expenseId,n.request_id requestId,n.created_at createdAt,n.read_at readAt from notification n left join user actor on actor.id=n.actor_user_id where n.household_id=? and n.recipient_user_id=? order by n.created_at desc limit 100").all(householdId, actorUserId) as NotificationDto[]; }
export function countUnreadNotifications(householdId: string, actorUserId: string, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  return (store.sqlite.prepare("select count(*) value from notification where household_id=? and recipient_user_id=? and read_at is null").get(householdId, actorUserId) as { value: number }).value;
}
export function listPendingRequests(householdId: string, actorUserId: string, store: Store = database) {
  requireCurrentMembership(householdId, actorUserId, false, store);
  const rows = store.sqlite.prepare("select id from expense_request where household_id=? and state='pending' order by created_at desc").all(householdId) as { id: string }[];
  return rows.map((row) => getRequest(row.id, householdId, actorUserId, store));
}
export function markNotificationRead(householdId: string, actorUserId: string, notificationId: string, store: Store = database, now = Date.now()) { return store.sqlite.transaction(() => { requireCurrentMembership(householdId, actorUserId, false, store); const result = store.sqlite.prepare("update notification set read_at=? where id=? and household_id=? and recipient_user_id=? and read_at is null").run(now, notificationId, householdId, actorUserId); if (result.changes !== 1 && !store.sqlite.prepare("select 1 from notification where id=? and household_id=? and recipient_user_id=?").get(notificationId, householdId, actorUserId)) throw new LedgerError("Notification not found.", 404); }).immediate(); }

export const MAX_LEDGER_MINOR = Number(MAX_STORED_MINOR);
