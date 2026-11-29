export type Frequency = "recurring" | "one_off" | "unknown";
export type Expectation = "expected" | "unexpected" | "unknown";
export type CoarseTime = "morning" | "afternoon" | "evening";
export type ExpenseOperation = "create" | "update" | "delete" | "restore";
export type RequestStatus = "pending" | "approved" | "rejected" | "withdrawn" | "cancelled";
export type ApprovalPolicy = "none" | "all_required" | "any_one";

export type CategoryView = { id: string; key: string; label: string; iconKey: string; colorKey: string; sortOrder: number; archivedAt: number | null };
export type TagView = { id: string; name: string; archivedAt: number | null };
export type PersonView = { id: string; name: string };

export type ForeignView = {
  amountMinor: number;
  currency: string;
  rateNumerator: string;
  rateDenominator: string;
  source: "manual_rate" | "derived_from_payment";
  rateDate: string | null;
};

export type RevisionView = {
  id: string;
  revisionNumber: number;
  currencyPeriodId: string;
  ledgerAmountMinor: number;
  ledgerCurrency: string;
  originalText: string;
  description: string;
  expenseDate: string;
  coarseTime: CoarseTime | null;
  exactTime: string | null;
  category: { id: string; label: string } | null;
  frequency: Frequency;
  expectation: Expectation;
  deleted: boolean;
  participantUserIds: string[];
  participants: PersonView[];
  tags: { id: string; name: string }[];
  actorUserId: string;
  actorName: string;
  createdAt: number;
  foreign: ForeignView | null;
};

export type DecisionView = { userId: string; userName: string; decision: "approve" | "reject"; comment: string | null; decidedAt: number };

export type RequestView = {
  id: string;
  expenseId: string;
  operation: ExpenseOperation;
  status: RequestStatus;
  policy: ApprovalPolicy;
  requester: PersonView;
  candidates: PersonView[];
  decisions: DecisionView[];
  createdAt: number;
  resolvedAt: number | null;
  resolutionActor: PersonView | null;
  resolutionCause: string | null;
  resolutionReason: string | null;
  base: RevisionView | null;
  proposed: RevisionView;
};

export type ActualExpense = {
  id: string;
  revisionId: string;
  amountMinor: number;
  currency: string;
  expenseDate: string;
  description: string;
  category: { id: string; label: string; iconKey: string; colorKey: string } | null;
  participants: PersonView[];
};

export type ExpenseListResponse = {
  expenses: ActualExpense[];
  totals: { currency: string; totalMinor: string }[];
  summary?: { currency: string; householdTotalMinor: string };
  totalCount: number;
  pending?: RequestView[];
};

export type ExpenseDetailResponse = {
  expense: { id: string; createdBy: string; createdByName: string; createdAt: number; currentRevisionId: string | null };
  revisions: RevisionView[];
  requests: RequestView[];
};

export type ApprovalInboxResponse = { needsMyApproval: RequestView[]; waitingForOthers: RequestView[]; resolved: RequestView[] };
export type NotificationView = { id: string; type: string; actorUserId: string | null; actorName: string | null; expenseId: string | null; requestId: string | null; createdAt: number; readAt: number | null };
export type NotificationResponse = { notifications: NotificationView[]; unreadCount: number };
export type TaxonomyResponse = { categories: CategoryView[]; tags: TagView[] };
export type CurrencyView = {
  today: string;
  timezone: string;
  nextDay: string;
  effectiveCurrency: string;
  current: { id: string; currency: string; effectiveFrom: string; effectiveTo: string | null };
  scheduled: { id: string; currency: string; effectiveFrom: string } | null;
  periods: Array<{ id: string; currency: string; effectiveFrom: string; effectiveTo: string | null }>;
};
export type DatedCurrency = { date: string; currency: string; period: { id: string; currency: string; effectiveFrom: string; effectiveTo: string | null } };

export type ForeignInput = {
  amountMinor: number;
  currency: string;
  rate: { numerator: string; denominator: string };
  source: "manual_rate" | "derived_from_payment";
  rateDate?: string;
};

export type ExpenseContentInput = {
  ledgerAmountMinor: number;
  ledgerCurrency: string;
  expenseDate: string;
  originalText: string;
  description: string;
  coarseTime?: CoarseTime;
  exactTime?: string;
  categoryId?: string;
  frequency: Frequency;
  expectation: Expectation;
  foreign?: ForeignInput;
  tagIds?: string[];
  participantUserIds: string[];
};
