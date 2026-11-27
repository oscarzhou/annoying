import { describe, expect, test } from "vitest";
import { convertForeignMinor, derivePaymentRate, formatMinor, MAX_STORED_MINOR, parseDecimalToMinor, parsePositiveDecimalRatio, sumStoredMinor } from "./money";

describe("exact money", () => {
  test("parses and formats currencies with 0, 2, and 3 minor-unit exponents", () => {
    expect(parseDecimalToMinor("123", "JPY")).toBe(123);
    expect(parseDecimalToMinor("12.34", "NZD")).toBe(1234);
    expect(parseDecimalToMinor("12.345", "KWD")).toBe(12345);
    expect(formatMinor(123, "JPY")).toBe("123");
    expect(formatMinor(1234, "NZD")).toBe("12.34");
    expect(formatMinor(12345, "KWD")).toBe("12.345");
  });

  test("rejects malformed, unsupported, nonpositive, excess-precision, and overflow values", () => {
    for (const value of ["", "1e2", "-1", "+1", "1.234"]) expect(() => parseDecimalToMinor(value, "NZD")).toThrow();
    expect(() => parseDecimalToMinor("1", "ZZZ")).toThrow(/Unsupported/);
    expect(() => parseDecimalToMinor("0", "NZD")).toThrow(/positive/);
    expect(parseDecimalToMinor(formatMinor(MAX_STORED_MINOR, "JPY"), "JPY")).toBe(Number(MAX_STORED_MINOR));
    expect(() => parseDecimalToMinor((MAX_STORED_MINOR + 1n).toString(), "JPY")).toThrow(/bound/);
    expect(() => sumStoredMinor([Number(MAX_STORED_MINOR), 1])).toThrow(/Aggregate/);
    expect(sumStoredMinor([])).toBe(0);
    expect(() => convertForeignMinor(Number(MAX_STORED_MINOR) + 1, "JPY", "NZD", { numerator: 1n, denominator: 1n })).toThrow(/safe integer/);
  });

  test("converts exact manual rates half-up across differing exponents", () => {
    const rate = parsePositiveDecimalRatio("0.0045");
    expect(rate).toEqual({ numerator: 9n, denominator: 2000n });
    expect(convertForeignMinor(1234, "JPY", "KWD", rate)).toBe(5553);
    expect(convertForeignMinor(1, "KWD", "JPY", parsePositiveDecimalRatio("500"))).toBe(1);
  });

  test("derives and preserves an exact actual-payment ratio", () => {
    const rate = derivePaymentRate(10_000, "JPY", 4_567, "NZD");
    expect(rate).toEqual({ numerator: 4567n, denominator: 1_000_000n });
    expect(convertForeignMinor(10_000, "JPY", "NZD", rate)).toBe(4567);
  });
});
