import "server-only";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";

type Store = ReturnType<typeof openDatabase>;

export const DEFAULT_CATEGORIES = [
  ["housing", "Housing", "house", "chart-2"], ["groceries", "Groceries", "shopping-basket", "chart-8"],
  ["transport", "Transport", "car", "chart-3"], ["dining", "Dining", "soup", "chart-4"],
  ["utilities", "Utilities", "utility-pole", "chart-5"], ["health", "Health", "heart-pulse", "chart-6"],
  ["shopping", "Shopping", "shopping-bag", "chart-5"], ["entertainment", "Entertainment", "clapperboard", "chart-4"],
  ["subscriptions", "Subscriptions", "receipt", "chart-3"], ["travel", "Travel", "luggage", "chart-2"],
  ["education", "Education", "graduation-cap", "chart-8"], ["insurance", "Insurance", "shield-check", "chart-7"],
  ["gifts", "Gifts", "gift", "chart-6"], ["household", "Household", "sparkles", "chart-2"],
  ["other", "Other", "book-open", "chart-7"],
] as const;

export function seedDefaultCategories(householdId: string, store: Store = database, now = Date.now()) {
  const insert = store.sqlite.prepare(`insert into category(id,household_id,key,label,icon_key,color_key,sort_order,created_at,updated_at)
    values(?,?,?,?,?,?,?,?,?) on conflict(household_id,key) do nothing`);
  DEFAULT_CATEGORIES.forEach(([key, label, icon, color], index) => insert.run(`${householdId}:category:${key}`, householdId, key, label, icon, color, (index + 1) * 10, now, now));
}

export function archiveCategory(householdId: string, categoryId: string, store: Store = database, now = Date.now()) {
  const result = store.sqlite.prepare("update category set archived_at=?,updated_at=? where id=? and household_id=? and archived_at is null").run(now, now, categoryId, householdId);
  if (result.changes !== 1) throw new Error("Active category was not found in this household.");
}

export function archiveTag(householdId: string, tagId: string, store: Store = database, now = Date.now()) {
  const result = store.sqlite.prepare("update tag set archived_at=?,updated_at=? where id=? and household_id=? and archived_at is null").run(now, now, tagId, householdId);
  if (result.changes !== 1) throw new Error("Active tag was not found in this household.");
}
