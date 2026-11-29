import { convertForeignMinor, derivePaymentRate, parseDecimalToMinor, parsePositiveDecimalRatio } from "@/domain/money";
import { formatLedger } from "./format";
import type { ExpenseContentInput, ForeignInput, Frequency, Expectation, RevisionView } from "./types";

export type DiffRow = { label: string; before: string; after: string };

const frequencyLabel: Record<Frequency, string> = { recurring: "Recurring", one_off: "One-off", unknown: "Not set" };
const expectationLabel: Record<Expectation, string> = { expected: "Expected", unexpected: "Unexpected", unknown: "Not set" };

export class SecureRandomUnavailableError extends Error {
  constructor() {
    super("This browser cannot create a secure save id. Open the app in a supported browser and try again.");
    this.name = "SecureRandomUnavailableError";
  }
}

type RandomSource = { randomUUID?: () => string; getRandomValues?: (bytes: Uint8Array) => Uint8Array };

export function createIdempotencyKey(cryptoRef: RandomSource | undefined = globalThis.crypto) {
  if (cryptoRef && typeof cryptoRef.randomUUID === "function") return cryptoRef.randomUUID();
  if (!cryptoRef || typeof cryptoRef.getRandomValues !== "function") throw new SecureRandomUnavailableError();
  const bytes = new Uint8Array(16);
  cryptoRef.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function frequencyText(frequency: Frequency) {
  switch (frequency) {
    case "recurring": return "Recurring";
    case "one_off": return "One-off";
    case "unknown": return "";
    default: { const unreachable: never = frequency; return unreachable; }
  }
}

function expectationText(expectation: Expectation) {
  switch (expectation) {
    case "expected": return "Expected";
    case "unexpected": return "Unexpected";
    case "unknown": return "";
    default: { const unreachable: never = expectation; return unreachable; }
  }
}

export function describeClassification(frequency: Frequency, expectation: Expectation) {
  return [frequencyText(frequency), expectationText(expectation)].filter(Boolean).join(" · ");
}

export function nextIdempotency(current: { key: string; fingerprint: string } | null, fingerprint: string, createKey: () => string) {
  if (current?.fingerprint === fingerprint) return current;
  return { key: createKey(), fingerprint };
}

export function describeTime(revision: Pick<RevisionView, "coarseTime" | "exactTime">) {
  if (revision.exactTime) return revision.exactTime;
  if (revision.coarseTime === "morning") return "Morning";
  if (revision.coarseTime === "afternoon") return "Afternoon";
  if (revision.coarseTime === "evening") return "Evening";
  return "";
}

export function describeForeign(revision: Pick<RevisionView, "foreign">) {
  if (!revision.foreign) return "None";
  return `${formatLedger(revision.foreign.amountMinor, revision.foreign.currency)} at ${revision.foreign.rateNumerator}/${revision.foreign.rateDenominator}`;
}

export function describeParticipants(revision: Pick<RevisionView, "participants">) {
  return revision.participants.map((person) => person.name).join(", ");
}

export function revisionDiff(before: RevisionView | null, after: RevisionView): DiffRow[] {
  if (!before) return [];
  const rows: DiffRow[] = [];
  const push = (label: string, left: string, right: string) => { if (left !== right) rows.push({ label, before: left, after: right }); };
  push("Amount", formatLedger(before.ledgerAmountMinor, before.ledgerCurrency), formatLedger(after.ledgerAmountMinor, after.ledgerCurrency));
  const foreignKey = (revision: RevisionView) => revision.foreign ? `${revision.foreign.amountMinor}|${revision.foreign.currency}|${revision.foreign.rateNumerator}|${revision.foreign.rateDenominator}|${revision.foreign.source}|${revision.foreign.rateDate ?? ""}` : "";
  if (foreignKey(before) !== foreignKey(after)) rows.push({ label: "Foreign purchase", before: describeForeign(before), after: describeForeign(after) });
  push("Description", before.description, after.description);
  push("Original text", before.originalText, after.originalText);
  push("Date", before.expenseDate, after.expenseDate);
  const beforeTime = `${before.coarseTime ?? ""}|${before.exactTime ?? ""}`;
  const afterTime = `${after.coarseTime ?? ""}|${after.exactTime ?? ""}`;
  if (beforeTime !== afterTime) rows.push({ label: "Time", before: describeTime(before) || "None", after: describeTime(after) || "None" });
  push("Category", before.category?.id ?? "", after.category?.id ?? "");
  if (rows.at(-1)?.label === "Category") {
    rows[rows.length - 1] = { label: "Category", before: before.category?.label ?? "Unclassified", after: after.category?.label ?? "Unclassified" };
  }
  push("Frequency", frequencyLabel[before.frequency], frequencyLabel[after.frequency]);
  push("Expectation", expectationLabel[before.expectation], expectationLabel[after.expectation]);
  const beforeTags = before.tags.map((tag) => tag.id).sort().join("\0");
  const afterTags = after.tags.map((tag) => tag.id).sort().join("\0");
  if (beforeTags !== afterTags) rows.push({ label: "Tags", before: before.tags.map((tag) => tag.name).sort().join(", ") || "None", after: after.tags.map((tag) => tag.name).sort().join(", ") || "None" });
  const beforeParticipants = before.participants.map((person) => person.id).sort().join("\0");
  const afterParticipants = after.participants.map((person) => person.id).sort().join("\0");
  if (beforeParticipants !== afterParticipants) rows.push({ label: "Participants", before: describeParticipants(before), after: describeParticipants(after) });
  if (before.deleted !== after.deleted) rows.push({ label: "Ledger state", before: before.deleted ? "Removed from spending" : "In spending", after: after.deleted ? "Removed from spending" : "In spending" });
  return rows;
}

export function preservedTime(original: { coarseTime?: string | null; exactTime?: string | null }, selectedCoarse: "" | "morning" | "afternoon" | "evening"): { coarseTime?: "morning" | "afternoon" | "evening"; exactTime?: string } {
  const originalCoarse = original.coarseTime ?? "";
  if (selectedCoarse === originalCoarse) {
    const coarseTime = original.coarseTime === "morning" || original.coarseTime === "afternoon" || original.coarseTime === "evening" ? original.coarseTime : undefined;
    return { coarseTime, exactTime: original.exactTime || undefined };
  }
  const coarseTime = selectedCoarse || undefined;
  return { coarseTime, exactTime: undefined };
}

export type StoredForeign = {
  amountMinor: number;
  currency: string;
  rateNumerator: string;
  rateDenominator: string;
  source: "derived_from_payment" | "manual_rate";
  rateDate: string | null;
};

export function foreignDetailForSubmit(input: {
  removed: boolean;
  original: StoredForeign | null;
  ledgerAmount: string;
  ledgerCurrency: string;
  foreignAmount: string;
  foreignCurrency: string;
  mode: "derived" | "manual";
  manualRate: string;
  originalLedgerAmount: string;
  originalLedgerCurrency: string;
  originalForeignAmount: string;
  originalForeignCurrency: string;
  originalMode: "derived" | "manual";
  ledgerAmountMinor: number;
  rateDate?: string;
}): ForeignInput | undefined {
  if (input.removed) return undefined;
  const unchanged = input.original
    && input.ledgerAmount === input.originalLedgerAmount
    && input.ledgerCurrency === input.originalLedgerCurrency
    && input.foreignAmount === input.originalForeignAmount
    && input.foreignCurrency === input.originalForeignCurrency
    && input.mode === input.originalMode
    && (input.mode !== "manual" || input.manualRate.trim() === "");
  if (input.original && unchanged) {
    return {
      amountMinor: input.original.amountMinor,
      currency: input.original.currency,
      rate: { numerator: input.original.rateNumerator, denominator: input.original.rateDenominator },
      source: input.original.source,
      rateDate: input.original.rateDate ?? undefined,
    };
  }
  return buildForeignDetail({
    ledgerAmountMinor: input.ledgerAmountMinor,
    ledgerCurrency: input.ledgerCurrency,
    foreignAmount: input.foreignAmount,
    foreignCurrency: input.foreignCurrency,
    mode: input.mode,
    manualRate: input.manualRate,
    rateDate: input.rateDate,
  });
}

export function buildForeignDetail(input: { ledgerAmountMinor: number; ledgerCurrency: string; foreignAmount: string; foreignCurrency: string; mode: "derived" | "manual"; manualRate: string; rateDate?: string }): ForeignInput | undefined {
  if (!input.foreignAmount.trim()) return undefined;
  const amountMinor = parseDecimalToMinor(input.foreignAmount, input.foreignCurrency);
  const rate = input.mode === "derived"
    ? derivePaymentRate(amountMinor, input.foreignCurrency, input.ledgerAmountMinor, input.ledgerCurrency)
    : parsePositiveDecimalRatio(input.manualRate);
  if (convertForeignMinor(amountMinor, input.foreignCurrency, input.ledgerCurrency, rate) !== input.ledgerAmountMinor) throw new Error("The exchange rate does not reconcile to the ledger amount.");
  return { amountMinor, currency: input.foreignCurrency, rate: { numerator: rate.numerator.toString(), denominator: rate.denominator.toString() }, source: input.mode === "derived" ? "derived_from_payment" : "manual_rate", rateDate: input.rateDate };
}

export function contentFingerprint(content: ExpenseContentInput) {
  return JSON.stringify(content);
}
