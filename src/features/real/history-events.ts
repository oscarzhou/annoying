import { revisionDiff } from "./expense-form";
import type { ExpenseOperation, RequestView } from "./types";

export type HistoryEvent = { id: string; at: number; text: string; detail?: string };

function fieldName(label: string) {
  switch (label) {
    case "Amount": return "amount";
    case "Foreign purchase": return "foreign purchase";
    case "Description": return "description";
    case "Original text": return "original text";
    case "Date": return "date";
    case "Time": return "time of day";
    case "Category": return "category";
    case "Frequency": return "frequency";
    case "Expectation": return "expectation";
    case "Tags": return "tags";
    case "Participants": return "participants";
    case "Ledger state": return "ledger state";
    default: return label.toLowerCase();
  }
}

function joinFields(labels: string[]) {
  const words = labels.map(fieldName);
  if (words.length === 0) return "details";
  if (words.length === 1) return words[0];
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(", ")}, and ${words[words.length - 1]}`;
}

function requestSentence(operation: ExpenseOperation, name: string, changed: string[]) {
  switch (operation) {
    case "create": return `${name} submitted the expense for approval.`;
    case "update": return changed.length === 1 && changed[0] === "Amount" ? `${name} requested an amount change.` : `${name} requested a change to the ${joinFields(changed)}.`;
    case "delete": return `${name} requested deletion.`;
    case "restore": return `${name} requested restoration.`;
    default: { const unreachable: never = operation; return unreachable; }
  }
}

function approvalSentence(operation: ExpenseOperation, decision: "approve" | "reject", name: string) {
  if (decision === "reject") return `${name} rejected the request.`;
  switch (operation) {
    case "restore": return `${name} approved the restoration.`;
    case "delete": return `${name} approved the deletion.`;
    case "create":
    case "update": return `${name} approved the expense.`;
    default: { const unreachable: never = operation; return unreachable; }
  }
}

export function buildHistoryEvents(requests: readonly RequestView[]): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  for (const request of requests) {
    const name = request.requester.name;
    const changed = request.base ? revisionDiff(request.base, request.proposed).map((row) => row.label) : [];
    const direct = request.policy === "none" && request.status === "approved" && request.resolutionCause === "policy_none";
    if (direct) {
      const text = request.operation === "create" ? `${name} created the expense.`
        : request.operation === "delete" ? `${name} deleted the expense.`
        : request.operation === "restore" ? `${name} restored the expense.`
        : `${name} updated the ${joinFields(changed)}.`;
      events.push({ id: `${request.id}:direct`, at: request.createdAt, text });
      continue;
    }
    events.push({ id: `${request.id}:request`, at: request.createdAt, text: requestSentence(request.operation, name, changed) });
    for (const decision of request.decisions) {
      events.push({
        id: `${request.id}:${decision.userId}:${decision.decidedAt}`,
        at: decision.decidedAt,
        text: approvalSentence(request.operation, decision.decision, decision.userName),
        detail: decision.comment ?? undefined,
      });
    }
    if (request.status === "withdrawn") events.push({ id: `${request.id}:withdrawn`, at: request.resolvedAt ?? request.createdAt, text: `${name} withdrew the request.`, detail: request.resolutionReason ?? undefined });
    if (request.status === "cancelled") events.push({ id: `${request.id}:cancelled`, at: request.resolvedAt ?? request.createdAt, text: `${request.resolutionActor?.name ?? "The household"} cancelled the request.`, detail: request.resolutionReason ?? undefined });
  }
  return events.sort((left, right) => right.at - left.at || right.id.localeCompare(left.id));
}

export function notificationPhrase(type: string) {
  switch (type) {
    case "expense_confirmed": return "Expense confirmed";
    case "create_requested": return "Approval requested";
    case "update_requested": return "Change requested";
    case "delete_requested": return "Removal requested";
    case "restore_requested": return "Restore requested";
    case "request_approved": return "Request approved";
    case "request_rejected": return "Request rejected";
    case "request_withdrawn": return "Request withdrawn";
    case "request_cancelled": return "Request cancelled";
    default: return "Household update";
  }
}

export function approvalViewForRequest(request: Pick<RequestView, "status" | "requester" | "candidates" | "decisions">, userId: string): "needs" | "waiting" | "resolved" {
  if (request.status !== "pending") return "resolved";
  const decided = request.decisions.some((decision) => decision.userId === userId);
  if (!decided && request.candidates.some((candidate) => candidate.id === userId)) return "needs";
  return "waiting";
}
