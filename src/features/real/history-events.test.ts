import { describe, expect, test } from "vitest";
import { buildHistoryEvents, approvalViewForRequest } from "./history-events";
import type { RequestView, RevisionView } from "./types";

const revision = (patch: Partial<RevisionView> = {}): RevisionView => ({
  id: "rev", revisionNumber: 1, currencyPeriodId: "period", ledgerAmountMinor: 100, ledgerCurrency: "NZD", originalText: "Lunch", description: "Lunch", expenseDate: "2026-11-27", coarseTime: null, exactTime: null, category: null, frequency: "one_off", expectation: "expected", deleted: false, participantUserIds: ["oscar"], participants: [{ id: "oscar", name: "Oscar" }], tags: [], actorUserId: "oscar", actorName: "Oscar", createdAt: 1, foreign: null, ...patch,
});

const request = (patch: Partial<RequestView>): RequestView => ({
  id: "request", expenseId: "expense", operation: "create", status: "approved", policy: "none", requester: { id: "oscar", name: "Oscar" }, candidates: [], decisions: [], createdAt: 10, resolvedAt: 10, resolutionActor: { id: "oscar", name: "Oscar" }, resolutionCause: "policy_none", resolutionReason: null, base: null, proposed: revision(), ...patch,
});

describe("history timeline", () => {
  test("orders events latest first and does not describe a direct edit as someone else's approval", () => {
    const events = buildHistoryEvents([
      request({ id: "created", createdAt: 10 }),
      request({ id: "edit", operation: "update", createdAt: 30, base: revision(), proposed: revision({ description: "Dinner" }) }),
      request({ id: "asked", operation: "update", status: "rejected", policy: "all_required", createdAt: 20, resolvedAt: 25, resolutionCause: "decision", base: revision(), proposed: revision({ ledgerAmountMinor: 200 }), candidates: [{ id: "rosie", name: "Rosie" }], decisions: [{ userId: "rosie", userName: "Rosie", decision: "reject", comment: "Too high", decidedAt: 25 }] }),
    ]);
    expect(events.map((event) => event.text)).toEqual([
      "Oscar updated the description.",
      "Rosie rejected the request.",
      "Oscar requested an amount change.",
      "Oscar created the expense.",
    ]);
    expect(events[1]?.detail).toBe("Too high");
    expect(events.some((event) => event.text.includes("approved"))).toBe(false);
  });

  test("opens the approval view that contains the linked request", () => {
    const pending = request({ status: "pending", policy: "all_required", resolutionCause: null, candidates: [{ id: "rosie", name: "Rosie" }] });
    expect(approvalViewForRequest(pending, "rosie")).toBe("needs");
    expect(approvalViewForRequest(pending, "oscar")).toBe("waiting");
    expect(approvalViewForRequest({ ...pending, decisions: [{ userId: "rosie", userName: "Rosie", decision: "approve", comment: null, decidedAt: 12 }] }, "rosie")).toBe("waiting");
    expect(approvalViewForRequest(request({ status: "withdrawn", policy: "all_required", resolutionCause: "withdrawal" }), "oscar")).toBe("resolved");
  });
});
