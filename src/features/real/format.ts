import { formatMinor, minorUnitFor } from "@/domain/money";

export function formatLedger(minor: number | bigint, currency: string) {
  const digits = minorUnitFor(currency);
  const text = formatMinor(minor, currency);
  const [whole, fraction = ""] = text.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const amount = digits === 0 ? grouped : `${grouped}.${fraction}`;
  return `${currency} ${amount}`;
}

export function formatStoredMinor(minorText: string, currency: string) {
  if (!/^\d+$/.test(minorText)) return `${currency} —`;
  return formatLedger(BigInt(minorText), currency);
}

export function formatLocalDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatTimestamp(value: number) {
  return new Intl.DateTimeFormat("en-NZ", { dateStyle: "medium", timeStyle: "short" }).format(value);
}

export function formatHouseholdTimestamp(value: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-NZ", { dateStyle: "medium", timeStyle: "short", timeZone }).format(value);
}

export function monthRange(today: string) {
  const [year, month] = today.split("-");
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return { dateFrom: `${year}-${month}-01`, dateTo: `${year}-${month}-${String(last).padStart(2, "0")}` };
}

export function shiftMonth(dateFrom: string, delta: number) {
  const [year, month] = dateFrom.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1 + delta, 1));
  const nextYear = next.getUTCFullYear();
  const nextMonth = next.getUTCMonth();
  const last = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
  const monthText = String(nextMonth + 1).padStart(2, "0");
  return { dateFrom: `${nextYear}-${monthText}-01`, dateTo: `${nextYear}-${monthText}-${String(last).padStart(2, "0")}` };
}

export function previousLocalDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - 1));
  return `${date.getUTCFullYear().toString().padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export type ActivityPreset = "week" | "month" | "last-month" | "three-months" | "all" | "custom";

export function activityRange(preset: Exclude<ActivityPreset, "custom">, today: string): { dateFrom?: string; dateTo?: string } {
  if (preset === "all") return {};
  if (preset === "month") return { dateFrom: `${today.slice(0, 8)}01`, dateTo: today };
  if (preset === "last-month") return shiftMonth(monthRange(today).dateFrom, -1);
  if (preset === "week") {
    const [year, month, day] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const offset = weekday === 0 ? 6 : weekday - 1;
    let cursor = today;
    for (let index = 0; index < offset; index += 1) cursor = previousLocalDate(cursor);
    return { dateFrom: cursor, dateTo: today };
  }
  const [year, month, day] = today.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 - 3, 1));
  const last = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  const dateFrom = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
  return { dateFrom, dateTo: today };
}

export function minorToInput(minor: number, currency: string) {
  return formatMinor(minor, currency);
}
