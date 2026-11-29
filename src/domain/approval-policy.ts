export type ExpenseOperation = "create" | "update" | "delete" | "restore";
export type ApprovalPolicy = "none" | "all_required" | "any_one";
export type ApprovalDecision = "approve" | "reject";
export type PolicyResolution = { policy: ApprovalPolicy; candidateUserIds: string[] };

export type MetadataRevision = {
  ledgerAmountMinor: number;
  ledgerCurrency: string;
  expenseDate: string;
  originalText: string;
  description: string;
  coarseTime?: "morning" | "afternoon" | "evening";
  exactTime?: string;
  categoryId?: string;
  frequency: string;
  expectation: string;
  foreign?: { amountMinor: number; currency: string; rate: { numerator: bigint | string; denominator: bigint | string }; source: string; rateDate?: string };
  tagIds?: readonly string[];
  participantUserIds: readonly string[];
};

function identitySet(values: readonly string[] | undefined) {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))].sort().join("\0");
}

function sameForeign(before: MetadataRevision["foreign"], after: MetadataRevision["foreign"]) {
  if (!before && !after) return true;
  if (!before || !after) return false;
  return before.amountMinor === after.amountMinor
    && before.currency === after.currency
    && before.source === after.source
    && String(before.rate.numerator) === String(after.rate.numerator)
    && String(before.rate.denominator) === String(after.rate.denominator)
    && (before.rateDate ?? "") === (after.rateDate ?? "");
}

function allowedTimeDelta(before: MetadataRevision, after: MetadataRevision) {
  const sameCoarse = (before.coarseTime ?? "") === (after.coarseTime ?? "");
  const sameExact = (before.exactTime ?? "") === (after.exactTime ?? "");
  if (sameCoarse && sameExact) return true;
  if (after.exactTime) return false;
  return !sameCoarse || Boolean(before.exactTime);
}

/** Description and time-of-day are the only fields that may differ. */
export function isMetadataOnlyUpdate(before: MetadataRevision, after: MetadataRevision) {
  if (before.ledgerAmountMinor !== after.ledgerAmountMinor || before.ledgerCurrency !== after.ledgerCurrency) return false;
  if (before.expenseDate !== after.expenseDate) return false;
  if (before.originalText.trim() !== after.originalText.trim()) return false;
  if ((before.categoryId ?? "") !== (after.categoryId ?? "")) return false;
  if (before.frequency !== after.frequency || before.expectation !== after.expectation) return false;
  if (!sameForeign(before.foreign, after.foreign)) return false;
  if (identitySet(before.tagIds) !== identitySet(after.tagIds)) return false;
  if (identitySet(before.participantUserIds) !== identitySet(after.participantUserIds)) return false;
  return allowedTimeDelta(before, after);
}

function uniqueIds(values: readonly string[], label: string) {
  const clean = values.map((value) => value.trim());
  if (clean.some((value) => !value) || new Set(clean).size !== clean.length) throw new Error(`${label} must contain unique non-empty user identifiers.`);
  return clean;
}

export function resolveApprovalPolicy(input: { operation: ExpenseOperation; requesterUserId: string; oldParticipantIds?: readonly string[]; newParticipantIds?: readonly string[]; currentMemberIds: readonly string[]; unavailableFormerParticipantIds?: readonly string[] }): PolicyResolution {
  const requester = input.requesterUserId.trim();
  if (!requester) throw new Error("Requester is required.");
  const oldIds = uniqueIds(input.oldParticipantIds ?? [], "Old participants");
  const newIds = uniqueIds(input.newParticipantIds ?? [], "New participants");
  const members = uniqueIds(input.currentMemberIds, "Current members");
  if (!members.includes(requester)) throw new Error("Requester must be a current member.");
  if ((input.unavailableFormerParticipantIds?.length ?? 0) > 0) throw new Error("Unavailable former-member consent blocks this operation.");

  let candidates: string[];
  if (input.operation === "create") candidates = newIds.filter((id) => id !== requester);
  else if (input.operation === "update") candidates = [...new Set([...oldIds, ...newIds])].filter((id) => id !== requester);
  else {
    candidates = oldIds.filter((id) => id !== requester);
    if (!candidates.length) {
      const others = members.filter((id) => id !== requester);
      return others.length ? { policy: "any_one", candidateUserIds: others.sort() } : { policy: "none", candidateUserIds: [] };
    }
  }
  const currentCandidates = candidates.filter((id) => members.includes(id)).sort();
  if (currentCandidates.length !== candidates.length) throw new Error("Unavailable former-member consent blocks this operation.");
  return currentCandidates.length ? { policy: "all_required", candidateUserIds: currentCandidates } : { policy: "none", candidateUserIds: [] };
}

export function evaluateApprovalDecision(policy: PolicyResolution, decisions: ReadonlyMap<string, ApprovalDecision>): "pending" | "approved" | "rejected" {
  const candidates = uniqueIds(policy.candidateUserIds, "Candidates");
  for (const userId of decisions.keys()) if (!candidates.includes(userId)) throw new Error("Decision was supplied by an ineligible user.");
  if (policy.policy === "none") {
    if (candidates.length || decisions.size) throw new Error("NONE policy cannot have candidates or decisions.");
    return "approved";
  }
  if (!candidates.length) throw new Error("Approval policy requires candidates.");
  if (policy.policy === "all_required") {
    if ([...decisions.values()].includes("reject")) return "rejected";
    return candidates.every((id) => decisions.get(id) === "approve") ? "approved" : "pending";
  }
  if ([...decisions.values()].includes("approve")) return "approved";
  return candidates.every((id) => decisions.get(id) === "reject") ? "rejected" : "pending";
}
