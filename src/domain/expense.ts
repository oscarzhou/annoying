import { convertForeignMinor, isSupportedCurrency, type ExactRatio } from "./money";

export type ForeignDetail = {
  amountMinor: number;
  currency: string;
  rate: ExactRatio;
  source: "manual_rate" | "derived_from_payment";
  rateDate?: string;
};

export function isLocalDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "0001-01-01") return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0); date.setUTCHours(0, 0, 0, 0); date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
}

export function validateExpenseContent(input: {
  ledgerAmountMinor: number; ledgerCurrency: string; periodCurrency: string; expenseDate: string;
  originalText: string; description: string; coarseTime?: "morning" | "afternoon" | "evening"; exactTime?: string;
  frequency: "recurring" | "one_off" | "unknown"; expectation: "expected" | "unexpected" | "unknown";
  foreign?: ForeignDetail;
}) {
  if (!Number.isSafeInteger(input.ledgerAmountMinor) || input.ledgerAmountMinor <= 0) throw new Error("Ledger amount must be a positive safe integer.");
  if (!isSupportedCurrency(input.ledgerCurrency) || input.ledgerCurrency !== input.periodCurrency) throw new Error("Ledger currency must match the resolved household currency period.");
  if (!isLocalDate(input.expenseDate)) throw new Error("Expense date must be a real local calendar date.");
  if (!input.originalText.trim() || input.originalText.length > 2000 || !input.description.trim() || input.description.length > 240) throw new Error("Expense text is missing or too long.");
  if (input.exactTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.exactTime)) throw new Error("Exact time must be HH:MM.");
  if (input.exactTime && input.coarseTime) throw new Error("Use either exact time or a coarse time, not both.");
  if (!input.foreign) return input;
  if (!isSupportedCurrency(input.foreign.currency) || input.foreign.currency === input.ledgerCurrency) throw new Error("Foreign currency must be supported and differ from ledger currency.");
  if (!Number.isSafeInteger(input.foreign.amountMinor) || input.foreign.amountMinor <= 0) throw new Error("Foreign amount must be positive.");
  if (input.foreign.rateDate !== undefined && !isLocalDate(input.foreign.rateDate)) throw new Error("Rate date must be a real local date when supplied.");
  if (convertForeignMinor(input.foreign.amountMinor, input.foreign.currency, input.ledgerCurrency, input.foreign.rate) !== input.ledgerAmountMinor) throw new Error("Foreign detail does not reconcile to the ledger amount.");
  return input;
}
