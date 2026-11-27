import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false), image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
export const session = sqliteTable("session", {
  id: text("id").primaryKey(), expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(), token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  ipAddress: text("ip_address"), userAgent: text("user_agent"), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (table) => [index("session_user_id_idx").on(table.userId)]);
export const account = sqliteTable("account", {
  id: text("id").primaryKey(), accountId: text("account_id").notNull(), providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }), accessToken: text("access_token"), refreshToken: text("refresh_token"),
  idToken: text("id_token"), accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }), refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
  scope: text("scope"), password: text("password"), createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("account_user_id_idx").on(table.userId)]);
export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(), identifier: text("identifier").notNull(), value: text("value").notNull(), expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("verification_identifier_idx").on(table.identifier)]);

export const instanceState = sqliteTable("instance_state", {
  id: integer("id").primaryKey(), status: text("status", { enum: ["uninitialized", "provisioning", "initialized"] }).notNull(),
  provisioningEmail: text("provisioning_email"), provisioningStartedAt: integer("provisioning_started_at", { mode: "timestamp_ms" }),
  provisioningAttemptId: text("provisioning_attempt_id"),
  initializedAt: integer("initialized_at", { mode: "timestamp_ms" }), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [check("instance_singleton", sql`${table.id} = 1`), check("instance_status", sql`${table.status} in ('uninitialized','provisioning','initialized')`)]);
export const household = sqliteTable("household", {
  id: text("id").primaryKey(), name: text("name").notNull(), defaultCurrency: text("default_currency").notNull().default("NZD"), timezone: text("timezone").notNull().default("Pacific/Auckland"),
  createdBy: text("created_by").notNull().references(() => user.id), createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [check("household_currency", sql`length(${table.defaultCurrency}) = 3`)]);
export const membership = sqliteTable("membership", {
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["owner", "member"] }).notNull(), createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [primaryKey({ columns: [table.householdId, table.userId] }), index("membership_user_idx").on(table.userId), check("membership_role", sql`${table.role} in ('owner','member')`)]);
export const userPreference = sqliteTable("user_preference", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }), activeHouseholdId: text("active_household_id").references(() => household.id, { onDelete: "set null" }), updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
export const invitation = sqliteTable("invitation", {
  id: text("id").primaryKey(), householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }), tokenHash: text("token_hash").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id), role: text("role", { enum: ["member"] }).notNull().default("member"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(), revokedAt: integer("revoked_at", { mode: "timestamp_ms" }), consumedAt: integer("consumed_at", { mode: "timestamp_ms" }), consumedBy: text("consumed_by").references(() => user.id),
  processingEmail: text("processing_email"), processingAt: integer("processing_at", { mode: "timestamp_ms" }), createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  claimId: text("claim_id"), claimExpiresAt: integer("claim_expires_at", { mode: "timestamp_ms" }),
}, (table) => [uniqueIndex("invitation_token_hash_uq").on(table.tokenHash), index("invitation_household_idx").on(table.householdId)]);
export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(), key: text("key").notNull(), count: integer("count").notNull(), lastRequest: integer("last_request").notNull(),
}, (table) => [uniqueIndex("rate_limit_key_uq").on(table.key)]);
