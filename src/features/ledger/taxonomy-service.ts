import "server-only";
import { randomUUID } from "node:crypto";
import type { openDatabase } from "@/db/database";
import { database } from "@/db/database";

type Store = ReturnType<typeof openDatabase>;

export const DEFAULT_CATEGORIES = [
  ["housing", "Housing", "house", "chart-2"], ["groceries", "Groceries", "shopping-basket", "chart-8"],
  ["transport", "Transport", "car", "chart-3"], ["dining", "Dining", "soup", "chart-4"],
  ["socializing", "Socializing", "users", "chart-6"],
  ["utilities", "Utilities", "utility-pole", "chart-5"], ["health", "Health", "heart-pulse", "chart-6"],
  ["shopping", "Shopping", "shopping-bag", "chart-5"], ["entertainment", "Entertainment", "clapperboard", "chart-4"],
  ["subscriptions", "Subscriptions", "receipt", "chart-3"], ["travel", "Travel", "luggage", "chart-2"],
  ["education", "Education", "graduation-cap", "chart-8"], ["insurance", "Insurance", "shield-check", "chart-7"],
  ["gifts", "Gifts", "gift", "chart-6"], ["household", "Household", "sparkles", "chart-2"],
  ["other", "Other", "book-open", "chart-7"],
] as const;

export function provisionMissingDefaultCategories(store: Store = database, now = Date.now()) {
  const households = store.sqlite.prepare("select id from household").all() as { id: string }[];
  for (const household of households) seedDefaultCategories(household.id, store, now);
}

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

export type CategoryRecord = { id: string; key: string; label: string; iconKey: string; colorKey: string; sortOrder: number; archivedAt: number | null };
export type TagRecord = { id: string; name: string; archivedAt: number | null };

const CATEGORY_ICONS = new Set(["house", "shopping-basket", "car", "soup", "users", "utility-pole", "heart-pulse", "shopping-bag", "clapperboard", "receipt", "luggage", "graduation-cap", "shield-check", "gift", "sparkles", "book-open"]);
const CATEGORY_COLORS = new Set(["chart-2", "chart-3", "chart-4", "chart-5", "chart-6", "chart-7", "chart-8"]);

function taxonomyLabel(value: string, name: string) {
  const result = value.trim().replace(/\s+/g, " ");
  if (result.length < 1 || result.length > 80) throw new Error(`${name} must be 1–80 characters.`);
  return result;
}

export function listCategories(householdId: string, store: Store = database) {
  return store.sqlite.prepare("select id,key,label,icon_key iconKey,color_key colorKey,sort_order sortOrder,archived_at archivedAt from category where household_id=? order by archived_at is not null, sort_order, label").all(householdId) as CategoryRecord[];
}

export function listTags(householdId: string, store: Store = database) {
  return store.sqlite.prepare("select id,name,archived_at archivedAt from tag where household_id=? order by archived_at is not null, name").all(householdId) as TagRecord[];
}

function normalizedName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function createCategory(input: { householdId: string; label: string; iconKey?: string; colorKey?: string }, store: Store = database, now = Date.now()) {
  const name = taxonomyLabel(input.label, "Category");
  const duplicate = (store.sqlite.prepare("select label from category where household_id=?").all(input.householdId) as { label: string }[])
    .some((row) => normalizedName(row.label) === normalizedName(name));
  if (duplicate) throw new Error("A category with this name already exists.");
  const iconKey = input.iconKey && CATEGORY_ICONS.has(input.iconKey) ? input.iconKey : "book-open";
  const colorKey = input.colorKey && CATEGORY_COLORS.has(input.colorKey) ? input.colorKey : "chart-7";
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category";
  let key = base.slice(0, 64);
  let suffix = 2;
  while (store.sqlite.prepare("select 1 from category where household_id=? and key=?").get(input.householdId, key)) {
    const extra = `-${suffix}`;
    key = `${base.slice(0, 64 - extra.length)}${extra}`;
    suffix += 1;
  }
  const sortOrder = (store.sqlite.prepare("select coalesce(max(sort_order),0) value from category where household_id=?").get(input.householdId) as { value: number }).value + 10;
  const id = randomUUID();
  store.sqlite.prepare("insert into category(id,household_id,key,label,icon_key,color_key,sort_order,created_at,updated_at) values(?,?,?,?,?,?,?,?,?)").run(id, input.householdId, key, name, iconKey, colorKey, sortOrder, now, now);
  return { id, key, label: name, iconKey, colorKey, sortOrder, archivedAt: null };
}

export function renameCategory(householdId: string, categoryId: string, nextLabel: string, store: Store = database, now = Date.now()) {
  const name = taxonomyLabel(nextLabel, "Category");
  const result = store.sqlite.prepare("update category set label=?,updated_at=? where id=? and household_id=? and archived_at is null").run(name, now, categoryId, householdId);
  if (result.changes !== 1) throw new Error("Active category was not found in this household.");
}

export function createTag(input: { householdId: string; name: string }, store: Store = database, now = Date.now()) {
  const name = taxonomyLabel(input.name, "Tag");
  const normalizedName = name.toLocaleLowerCase();
  if (store.sqlite.prepare("select 1 from tag where household_id=? and normalized_name=?").get(input.householdId, normalizedName)) throw new Error("A tag with that name already exists.");
  const id = randomUUID();
  store.sqlite.prepare("insert into tag(id,household_id,name,normalized_name,created_at,updated_at) values(?,?,?,?,?,?)").run(id, input.householdId, name, normalizedName, now, now);
  return { id, name, archivedAt: null };
}

export function renameTag(householdId: string, tagId: string, nextName: string, store: Store = database, now = Date.now()) {
  const name = taxonomyLabel(nextName, "Tag");
  const normalizedName = name.toLocaleLowerCase();
  const conflict = store.sqlite.prepare("select id from tag where household_id=? and normalized_name=? and id<>?").get(householdId, normalizedName, tagId) as { id: string } | undefined;
  if (conflict) throw new Error("A tag with that name already exists.");
  const result = store.sqlite.prepare("update tag set name=?,normalized_name=?,updated_at=? where id=? and household_id=? and archived_at is null").run(name, normalizedName, now, tagId, householdId);
  if (result.changes !== 1) throw new Error("Active tag was not found in this household.");
}
