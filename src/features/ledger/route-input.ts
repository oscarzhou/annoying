import { LedgerError, type CrossPeriodConfirmation, type RevisionContent } from "./expense-service";

const text = (value: unknown, label: string, maximum = 128) => { if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) throw new LedgerError(`${label} is invalid.`); return value.trim(); };
const optionalText = (value: unknown, label: string, maximum = 128) => value === undefined || value === null || value === "" ? undefined : text(value, label, maximum);

export function parseRevisionContent(value: unknown): RevisionContent {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LedgerError("Expense content must be an object.");
  const body = value as Record<string, unknown>;
  if (!Number.isSafeInteger(body.ledgerAmountMinor) || (body.ledgerAmountMinor as number) <= 0) throw new LedgerError("Ledger amount must be a positive safe integer.");
  if (!Array.isArray(body.participantUserIds) || body.participantUserIds.some((item) => typeof item !== "string")) throw new LedgerError("Participants must be an array of identifiers.");
  if (body.tagIds !== undefined && (!Array.isArray(body.tagIds) || body.tagIds.some((item) => typeof item !== "string"))) throw new LedgerError("Tags must be an array of identifiers.");
  let foreign: RevisionContent["foreign"];
  if (body.foreign !== undefined && body.foreign !== null) {
    if (!body.foreign || typeof body.foreign !== "object" || Array.isArray(body.foreign)) throw new LedgerError("Foreign detail must be an object.");
    const item = body.foreign as Record<string, unknown>; const rate = item.rate;
    if (!rate || typeof rate !== "object" || Array.isArray(rate)) throw new LedgerError("Foreign rate must be exact.");
    const ratio = rate as Record<string, unknown>; if (typeof ratio.numerator !== "string" || !/^\d+$/.test(ratio.numerator) || typeof ratio.denominator !== "string" || !/^[1-9]\d*$/.test(ratio.denominator)) throw new LedgerError("Foreign rate must use positive integer strings.");
    if (!Number.isSafeInteger(item.amountMinor) || (item.amountMinor as number) <= 0 || (item.source !== "manual_rate" && item.source !== "derived_from_payment")) throw new LedgerError("Foreign detail is invalid.");
    foreign = { amountMinor: item.amountMinor as number, currency: text(item.currency, "Foreign currency", 3), rate: { numerator: BigInt(ratio.numerator), denominator: BigInt(ratio.denominator) }, source: item.source, rateDate: optionalText(item.rateDate, "Rate date", 10) };
  }
  if (!(["recurring", "one_off", "unknown"] as unknown[]).includes(body.frequency) || !(["expected", "unexpected", "unknown"] as unknown[]).includes(body.expectation)) throw new LedgerError("Expense classifications are invalid.");
  const coarseTime = body.coarseTime === undefined || body.coarseTime === null ? undefined : body.coarseTime;
  if (coarseTime !== undefined && !(["morning", "afternoon", "evening"] as unknown[]).includes(coarseTime)) throw new LedgerError("Coarse time is invalid.");
  return { ledgerAmountMinor: body.ledgerAmountMinor as number, ledgerCurrency: text(body.ledgerCurrency, "Ledger currency", 3), expenseDate: text(body.expenseDate, "Expense date", 10), originalText: text(body.originalText, "Original text", 2000), description: text(body.description, "Description", 240), coarseTime: coarseTime as RevisionContent["coarseTime"], exactTime: optionalText(body.exactTime, "Exact time", 5), categoryId: optionalText(body.categoryId, "Category"), frequency: body.frequency as RevisionContent["frequency"], expectation: body.expectation as RevisionContent["expectation"], foreign, tagIds: body.tagIds as string[] | undefined, participantUserIds: body.participantUserIds as string[] };
}

export function parseCrossPeriodConfirmation(value: unknown): CrossPeriodConfirmation | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new LedgerError("Cross-period confirmation must be an object.");
  const item = value as Record<string, unknown>;
  if (!Number.isSafeInteger(item.ledgerAmountMinor) || (item.ledgerAmountMinor as number) <= 0) throw new LedgerError("Confirmed target amount must be a positive safe integer.");
  return { ledgerAmountMinor: item.ledgerAmountMinor as number, ledgerCurrency: text(item.ledgerCurrency, "Confirmed target currency", 3).toUpperCase() };
}
