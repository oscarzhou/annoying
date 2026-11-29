import { describe, expect, test } from "vitest";
import { validateExpenseContent } from "./expense";

const base = { ledgerAmountMinor: 1234, ledgerCurrency: "NZD", periodCurrency: "NZD", expenseDate: "2026-11-27", originalText: "groceries 12.34", description: "Groceries", frequency: "one_off" as const, expectation: "expected" as const };

describe("expense content validation", () => {
  test("accepts ordinary and exact foreign content without inventing rate dates", () => {
    expect(validateExpenseContent(base)).toBe(base);
    expect(validateExpenseContent({ ...base, foreign: { amountMinor: 1000, currency: "AUD", rate: { numerator: 617n, denominator: 500n }, source: "manual_rate" } }).foreign?.rateDate).toBeUndefined();
  });
  test("rejects invalid dates, times, period mismatch, and unreconciled FX", () => {
    expect(() => validateExpenseContent({ ...base, expenseDate: "2026-02-30" })).toThrow(/date/);
    expect(() => validateExpenseContent({ ...base, exactTime: "25:00" })).toThrow(/HH:MM/);
    expect(() => validateExpenseContent({ ...base, periodCurrency: "AUD" })).toThrow(/period/);
    expect(() => validateExpenseContent({ ...base, foreign: { amountMinor: 1000, currency: "AUD", rate: { numerator: 1n, denominator: 1n }, source: "manual_rate" } })).toThrow(/reconcile/);
  });
  test("handles the supported four-digit calendar without Date.UTC year coercion", () => {
    expect(validateExpenseContent({ ...base, expenseDate: "0004-02-29" }).expenseDate).toBe("0004-02-29");
    expect(() => validateExpenseContent({ ...base, expenseDate: "0001-02-29" })).toThrow(/date/);
    expect(validateExpenseContent({ ...base, expenseDate: "0099-12-31" }).expenseDate).toBe("0099-12-31");
  });
});
