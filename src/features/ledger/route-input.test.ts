import { describe, expect, test } from "vitest";
import { parseCrossPeriodConfirmation } from "./route-input";

describe("expense mutation API input", () => {
  test("accepts an explicit exact cross-period amount/currency confirmation", () => {
    expect(parseCrossPeriodConfirmation({ ledgerAmountMinor: 1_234, ledgerCurrency: "nzd" })).toEqual({ ledgerAmountMinor: 1_234, ledgerCurrency: "NZD" });
  });

  test("rejects missing, coerced, fractional, and malformed confirmation fields", () => {
    expect(() => parseCrossPeriodConfirmation([])).toThrow(/object/);
    expect(() => parseCrossPeriodConfirmation({ ledgerAmountMinor: "1234", ledgerCurrency: "NZD" })).toThrow(/positive safe integer/);
    expect(() => parseCrossPeriodConfirmation({ ledgerAmountMinor: 12.5, ledgerCurrency: "NZD" })).toThrow(/positive safe integer/);
    expect(() => parseCrossPeriodConfirmation({ ledgerAmountMinor: 1_234, ledgerCurrency: {} })).toThrow(/currency/);
  });
});
