export const MAX_STORED_MINOR = 9_007_199_254_740_991n;

export const CURRENCY_MINOR_UNITS = {
  AUD: 2, CAD: 2, CHF: 2, CNY: 2, EUR: 2, GBP: 2, HKD: 2, INR: 2,
  JPY: 0, KRW: 0, KWD: 3, NZD: 2, SGD: 2, THB: 2, USD: 2,
} as const;

export type SupportedCurrency = keyof typeof CURRENCY_MINOR_UNITS;
export type ExactRatio = { numerator: bigint; denominator: bigint };

export function isSupportedCurrency(value: string): value is SupportedCurrency {
  return Object.hasOwn(CURRENCY_MINOR_UNITS, value);
}

export function minorUnitFor(currency: string) {
  if (!isSupportedCurrency(currency)) throw new Error(`Unsupported currency: ${currency}`);
  return CURRENCY_MINOR_UNITS[currency];
}

export function assertStoredMinor(value: bigint, label = "Amount") {
  if (value <= 0n) throw new Error(`${label} must be positive.`);
  if (value > MAX_STORED_MINOR) throw new Error(`${label} exceeds the supported storage bound.`);
  return Number(value);
}

export function parseDecimalToMinor(input: string, currency: string) {
  const exponent = minorUnitFor(currency);
  const match = input.trim().match(/^(0|[1-9]\d*)(?:\.(\d+))?$/);
  if (!match) throw new Error("Amount must be an unsigned decimal value.");
  const fraction = match[2] ?? "";
  if (fraction.length > exponent) throw new Error(`${currency} supports at most ${exponent} decimal places.`);
  const minor = BigInt(match[1]) * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, "0") || "0");
  return assertStoredMinor(minor);
}

export function formatMinor(minor: number | bigint, currency: string) {
  const exponent = minorUnitFor(currency);
  const value = typeof minor === "bigint" ? minor : BigInt(minor);
  if (value < 0n || value > MAX_STORED_MINOR) throw new Error("Amount is outside the supported storage bound.");
  if (exponent === 0) return value.toString();
  const scale = 10n ** BigInt(exponent);
  return `${value / scale}.${(value % scale).toString().padStart(exponent, "0")}`;
}

export function parsePositiveDecimalRatio(input: string): ExactRatio {
  const match = input.trim().match(/^(0|[1-9]\d*)(?:\.(\d+))?$/);
  if (!match) throw new Error("Rate must be a positive decimal value.");
  const fraction = match[2] ?? "";
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(match[1]) * denominator + BigInt(fraction || "0");
  if (numerator <= 0n) throw new Error("Rate must be positive.");
  return reduceRatio({ numerator, denominator });
}

export function reduceRatio(ratio: ExactRatio): ExactRatio {
  if (ratio.numerator <= 0n || ratio.denominator <= 0n) throw new Error("Ratio values must be positive.");
  let a = ratio.numerator; let b = ratio.denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: ratio.numerator / a, denominator: ratio.denominator / a };
}

export function roundHalfUp(numerator: bigint, denominator: bigint) {
  if (numerator < 0n || denominator <= 0n) throw new Error("Rounding requires a non-negative value and positive denominator.");
  return (numerator * 2n + denominator) / (denominator * 2n);
}

export function convertForeignMinor(foreignMinor: number, foreignCurrency: string, ledgerCurrency: string, rate: ExactRatio) {
  if (!Number.isSafeInteger(foreignMinor) || foreignMinor <= 0) throw new Error("Foreign amount must be a positive safe integer.");
  if (rate.numerator <= 0n || rate.denominator <= 0n) throw new Error("Rate values must be positive.");
  const foreignExponent = minorUnitFor(foreignCurrency);
  const ledgerExponent = minorUnitFor(ledgerCurrency);
  const converted = roundHalfUp(
    BigInt(foreignMinor) * rate.numerator * 10n ** BigInt(ledgerExponent),
    rate.denominator * 10n ** BigInt(foreignExponent),
  );
  return assertStoredMinor(converted, "Converted amount");
}

export function derivePaymentRate(foreignMinor: number, foreignCurrency: string, ledgerMinor: number, ledgerCurrency: string) {
  if (!Number.isSafeInteger(foreignMinor) || foreignMinor <= 0 || !Number.isSafeInteger(ledgerMinor) || ledgerMinor <= 0) throw new Error("Payment amounts must be positive safe integers.");
  return reduceRatio({
    numerator: BigInt(ledgerMinor) * 10n ** BigInt(minorUnitFor(foreignCurrency)),
    denominator: BigInt(foreignMinor) * 10n ** BigInt(minorUnitFor(ledgerCurrency)),
  });
}

export function sumStoredMinor(values: readonly number[]) {
  if (values.length === 0) return 0;
  const total = values.reduce((sum, value) => {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Amounts must be positive safe integers.");
    return sum + BigInt(value);
  }, 0n);
  return assertStoredMinor(total, "Aggregate amount");
}
