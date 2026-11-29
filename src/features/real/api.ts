import type { ApprovalInboxResponse, CurrencyView, DatedCurrency, ExpenseDetailResponse, ExpenseListResponse, NotificationResponse, RequestView, TaxonomyResponse } from "./types";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readBody(response: Response) {
  const text = await response.text();
  if (!text) return {};
  try { return JSON.parse(text) as unknown; } catch { throw new ApiError("The server returned an unreadable response.", response.status); }
}

export async function apiSend(path: string, method: string, body?: unknown, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(path, { method, signal, cache: "no-store", headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("The server could not be reached. Your draft is still here.", 0);
  }
  const payload = await readBody(response);
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === "string" ? payload.error : "Request failed.";
    throw new ApiError(message, response.status);
  }
  return payload;
}

function expectRecord(value: unknown, label: string) {
  if (!isRecord(value)) throw new ApiError(`${label} was incomplete.`, 500);
  return value;
}

export async function getExpenseList(householdId: string, query: { currency?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number; pending?: boolean }, signal?: AbortSignal) {
  const params = new URLSearchParams({ householdId });
  if (query.currency) params.set("currency", query.currency);
  if (query.dateFrom) params.set("dateFrom", query.dateFrom);
  if (query.dateTo) params.set("dateTo", query.dateTo);
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  if (query.pending) params.set("pending", "1");
  const payload = expectRecord(await apiSend(`/api/expenses?${params}`, "GET", undefined, signal), "Expense list");
  if (!Array.isArray(payload.expenses) || !Array.isArray(payload.totals) || typeof payload.totalCount !== "number") throw new ApiError("Expense list was incomplete.", 500);
  if (query.currency && (!isRecord(payload.summary) || typeof payload.summary.householdTotalMinor !== "string")) throw new ApiError("Expense list was incomplete.", 500);
  return payload as ExpenseListResponse;
}

export async function getExpenseDetail(householdId: string, expenseId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/expenses/${expenseId}?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Expense");
  if (!isRecord(payload.expense) || !Array.isArray(payload.revisions) || !Array.isArray(payload.requests)) throw new ApiError("Expense detail was incomplete.", 500);
  return payload as ExpenseDetailResponse;
}

export async function getExpenseRequest(householdId: string, requestId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/expense-requests/${encodeURIComponent(requestId)}?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Request");
  if (typeof payload.id !== "string" || typeof payload.status !== "string") throw new ApiError("Request was incomplete.", 500);
  return payload as RequestView;
}

export async function getApprovalInbox(householdId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/expense-requests?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Approval inbox");
  if (!Array.isArray(payload.needsMyApproval) || !Array.isArray(payload.waitingForOthers) || !Array.isArray(payload.resolved)) throw new ApiError("Approval inbox was incomplete.", 500);
  return payload as ApprovalInboxResponse;
}

export async function getNotifications(householdId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/notifications?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Notifications");
  if (!Array.isArray(payload.notifications) || typeof payload.unreadCount !== "number") throw new ApiError("Notifications were incomplete.", 500);
  return payload as NotificationResponse;
}

export async function getTaxonomy(householdId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/taxonomy?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Categories");
  if (!Array.isArray(payload.categories) || !Array.isArray(payload.tags)) throw new ApiError("Categories were incomplete.", 500);
  return payload as TaxonomyResponse;
}

export async function getCurrencyView(householdId: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/currency-periods?householdId=${encodeURIComponent(householdId)}`, "GET", undefined, signal), "Currency");
  if (typeof payload.effectiveCurrency !== "string" || typeof payload.today !== "string" || typeof payload.nextDay !== "string") throw new ApiError("Currency period was incomplete.", 500);
  return payload as CurrencyView;
}

export async function getCurrencyForDate(householdId: string, date: string, signal?: AbortSignal) {
  const payload = expectRecord(await apiSend(`/api/currency-periods?householdId=${encodeURIComponent(householdId)}&date=${encodeURIComponent(date)}`, "GET", undefined, signal), "Currency");
  if (typeof payload.currency !== "string" || !isRecord(payload.period) || typeof payload.period.id !== "string") throw new ApiError("Currency period was incomplete.", 500);
  return payload as DatedCurrency;
}

export async function submitExpense(body: unknown) {
  const payload = expectRecord(await apiSend("/api/expenses", "POST", body), "Expense submission");
  if (typeof payload.id !== "string" || typeof payload.status !== "string") throw new ApiError("Expense submission was incomplete.", 500);
  return payload as RequestView;
}
