import { describe, expect, test } from "vitest";
import { buildForeignDetail, createIdempotencyKey, describeClassification, foreignDetailForSubmit, nextIdempotency, preservedTime, revisionDiff } from "./expense-form";
import type { RevisionView } from "./types";

const revision = (patch: Partial<RevisionView>): RevisionView => ({
  id: "rev", revisionNumber: 1, currencyPeriodId: "period", ledgerAmountMinor: 1250, ledgerCurrency: "NZD", originalText: "Lunch", description: "Lunch", expenseDate: "2026-11-27", coarseTime: null, exactTime: null, category: null, frequency: "one_off", expectation: "expected", deleted: false, participantUserIds: ["owner"], participants: [{ id: "owner", name: "Oscar" }], tags: [], actorUserId: "owner", actorName: "Oscar", createdAt: 1, foreign: null, ...patch,
});

describe("real expense form helpers", () => {
  test("creates an idempotency key without requiring a secure-context UUID", () => {
    expect(createIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  test("hides unset frequency and expectation", () => {
    expect(describeClassification("unknown", "unknown")).toBe("");
    expect(describeClassification("one_off", "unknown")).toBe("One-off");
    expect(describeClassification("unknown", "unexpected")).toBe("Unexpected");
  });

  test("reuses an idempotency key until the payload changes", () => {
    const first = nextIdempotency(null, "same", () => "key-1");
    expect(nextIdempotency(first, "same", () => "key-2")).toEqual(first);
    expect(nextIdempotency(first, "changed", () => "key-2").key).toBe("key-2");
  });

  test("derives an exact foreign rate from the two amounts", () => {
    const foreign = buildForeignDetail({ ledgerAmountMinor: 1950, ledgerCurrency: "NZD", foreignAmount: "10", foreignCurrency: "USD", mode: "derived", manualRate: "" });
    expect(foreign?.source).toBe("derived_from_payment");
    expect(foreign?.rate.numerator).toBe("39");
    expect(foreign?.rate.denominator).toBe("20");
  });

  test("lists every changed field, including participants", () => {
    const rows = revisionDiff(revision({}), revision({ description: "Dinner", participants: [{ id: "owner", name: "Oscar" }, { id: "rosie", name: "Rosie" }], participantUserIds: ["owner", "rosie"] }));
    expect(rows.map((row) => row.label)).toEqual(["Description", "Participants"]);
    expect(rows[1]).toMatchObject({ before: "Oscar", after: "Oscar, Rosie" });
  });

  test("builds a UUID from getRandomValues when randomUUID is missing", () => {
    const key = createIdempotencyKey({ getRandomValues: (bytes) => { bytes.fill(7); return bytes; } });
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(key).not.toMatch(/^77777777/);
  });

  test("refuses to invent an idempotency key without secure randomness", () => {
    expect(() => createIdempotencyKey({})).toThrow(/secure save id/);
  });

  test("keeps historical exact time until time of day changes", () => {
    expect(preservedTime({ coarseTime: null, exactTime: "14:30" }, "")).toEqual({ coarseTime: undefined, exactTime: "14:30" });
    expect(preservedTime({ coarseTime: "morning", exactTime: null }, "morning")).toEqual({ coarseTime: "morning", exactTime: undefined });
    expect(preservedTime({ coarseTime: null, exactTime: "14:30" }, "evening")).toEqual({ coarseTime: "evening", exactTime: undefined });
    expect(preservedTime({ coarseTime: "morning", exactTime: null }, "")).toEqual({ coarseTime: undefined, exactTime: undefined });
  });

  test("keeps the original foreign ratio when only non-financial fields would be saved", () => {
    const original = { amountMinor: 1000, currency: "USD", rateNumerator: "39", rateDenominator: "20", source: "manual_rate" as const, rateDate: "2026-11-01" };
    const kept = foreignDetailForSubmit({
      removed: false, original, ledgerAmount: "19.50", ledgerCurrency: "NZD", foreignAmount: "10.00", foreignCurrency: "USD", mode: "manual", manualRate: "",
      originalLedgerAmount: "19.50", originalLedgerCurrency: "NZD", originalForeignAmount: "10.00", originalForeignCurrency: "USD", originalMode: "manual", ledgerAmountMinor: 1950,
    });
    expect(kept?.rate).toEqual({ numerator: "39", denominator: "20" });
    expect(kept?.source).toBe("manual_rate");
    expect(foreignDetailForSubmit({
      removed: true, original, ledgerAmount: "19.50", ledgerCurrency: "NZD", foreignAmount: "10.00", foreignCurrency: "USD", mode: "manual", manualRate: "",
      originalLedgerAmount: "19.50", originalLedgerCurrency: "NZD", originalForeignAmount: "10.00", originalForeignCurrency: "USD", originalMode: "manual", ledgerAmountMinor: 1950,
    })).toBeUndefined();
  });
});
