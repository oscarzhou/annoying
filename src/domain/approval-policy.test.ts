import { describe, expect, test } from "vitest";
import { evaluateApprovalDecision, isMetadataOnlyUpdate, resolveApprovalPolicy, type MetadataRevision } from "./approval-policy";

const resolve = (operation: "create" | "update" | "delete" | "restore", oldParticipantIds: string[], newParticipantIds: string[], currentMemberIds = ["a", "b", "c"]) =>
  resolveApprovalPolicy({ operation, requesterUserId: "a", oldParticipantIds, newParticipantIds, currentMemberIds });

describe("approval policy foundation", () => {
  test("covers self, other, and shared create/update policy", () => {
    expect(resolve("create", [], ["a"])).toEqual({ policy: "none", candidateUserIds: [] });
    expect(resolve("create", [], ["b"])).toEqual({ policy: "all_required", candidateUserIds: ["b"] });
    expect(resolve("create", [], ["a", "b", "c"])).toEqual({ policy: "all_required", candidateUserIds: ["b", "c"] });
    expect(resolve("update", ["a", "b"], ["a"])).toEqual({ policy: "all_required", candidateUserIds: ["b"] });
    expect(resolve("update", ["a"], ["b"])).toEqual({ policy: "all_required", candidateUserIds: ["b"] });
  });

  test("covers delete/restore any-one, affected members, and single-member exception", () => {
    expect(resolve("delete", ["a"], [])).toEqual({ policy: "any_one", candidateUserIds: ["b", "c"] });
    expect(resolve("delete", ["a", "b", "c"], [])).toEqual({ policy: "all_required", candidateUserIds: ["b", "c"] });
    expect(resolve("restore", ["a"], [])).toEqual({ policy: "any_one", candidateUserIds: ["b", "c"] });
    expect(resolveApprovalPolicy({ operation: "delete", requesterUserId: "a", oldParticipantIds: ["a"], currentMemberIds: ["a"] })).toEqual({ policy: "none", candidateUserIds: [] });
  });

  test("owner has no bypass and unavailable former-member consent is blocked", () => {
    expect(resolve("update", ["a", "b"], ["a", "b"])).toEqual({ policy: "all_required", candidateUserIds: ["b"] });
    expect(() => resolveApprovalPolicy({ operation: "update", requesterUserId: "a", oldParticipantIds: ["a", "former"], newParticipantIds: ["a"], currentMemberIds: ["a", "b"] })).toThrow(/former-member/);
  });

  test("treats description and time of day as the only direct-update fields", () => {
    const before: MetadataRevision = { ledgerAmountMinor: 100, ledgerCurrency: "NZD", expenseDate: "2026-11-27", originalText: "Lunch", description: "Lunch", frequency: "one_off", expectation: "expected", participantUserIds: ["a", "b"], tagIds: ["t2", "t1"], coarseTime: "morning", foreign: { amountMinor: 50, currency: "USD", rate: { numerator: "2", denominator: "1" }, source: "manual_rate", rateDate: "2026-11-27" } };
    expect(isMetadataOnlyUpdate(before, { ...before, description: "Dinner", tagIds: ["t1", "t2"], participantUserIds: ["b", "a"] })).toBe(true);
    expect(isMetadataOnlyUpdate(before, { ...before, coarseTime: "evening" })).toBe(true);
    expect(isMetadataOnlyUpdate(before, { ...before, coarseTime: undefined, exactTime: undefined })).toBe(true);
    expect(isMetadataOnlyUpdate({ ...before, coarseTime: undefined, exactTime: "14:30" }, { ...before, coarseTime: undefined, exactTime: "14:30", description: "Snack" })).toBe(true);
    expect(isMetadataOnlyUpdate({ ...before, coarseTime: undefined, exactTime: "14:30" }, { ...before, coarseTime: "afternoon", exactTime: undefined })).toBe(true);
    expect(isMetadataOnlyUpdate(before, { ...before, ledgerAmountMinor: 200 })).toBe(false);
    expect(isMetadataOnlyUpdate(before, { ...before, description: "Dinner", categoryId: "cat" })).toBe(false);
    expect(isMetadataOnlyUpdate(before, { ...before, exactTime: "15:00" })).toBe(false);
    expect(isMetadataOnlyUpdate(before, { ...before, foreign: { ...before.foreign!, rate: { numerator: "3", denominator: "1" } } })).toBe(false);
    expect(isMetadataOnlyUpdate(before, { ...before, participantUserIds: ["a"] })).toBe(false);
  });

  test("evaluates NONE, ALL_REQUIRED and ANY_ONE decisions", () => {
    expect(evaluateApprovalDecision({ policy: "none", candidateUserIds: [] }, new Map())).toBe("approved");
    expect(evaluateApprovalDecision({ policy: "all_required", candidateUserIds: ["b", "c"] }, new Map([["b", "approve"]]))).toBe("pending");
    expect(evaluateApprovalDecision({ policy: "all_required", candidateUserIds: ["b", "c"] }, new Map([["b", "approve"], ["c", "reject"]]))).toBe("rejected");
    expect(evaluateApprovalDecision({ policy: "any_one", candidateUserIds: ["b", "c"] }, new Map([["b", "reject"], ["c", "approve"]]))).toBe("approved");
    expect(evaluateApprovalDecision({ policy: "any_one", candidateUserIds: ["b", "c"] }, new Map([["b", "reject"], ["c", "reject"]]))).toBe("rejected");
    expect(() => evaluateApprovalDecision({ policy: "any_one", candidateUserIds: ["b"] }, new Map([["x", "approve"]]))).toThrow(/ineligible/);
  });
});
