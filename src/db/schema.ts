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

export const householdCurrencyPeriod = sqliteTable("household_currency_period", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  currency: text("currency").notNull(),
  effectiveFrom: text("effective_from").notNull(),
  effectiveTo: text("effective_to"),
  createdBy: text("created_by").notNull().references(() => user.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  uniqueIndex("currency_period_household_from_uq").on(table.householdId, table.effectiveFrom),
  uniqueIndex("currency_period_one_open_uq").on(table.householdId).where(sql`${table.effectiveTo} is null`),
  index("currency_period_resolve_idx").on(table.householdId, table.effectiveFrom, table.effectiveTo),
  check("currency_period_currency", sql`length(${table.currency}) = 3 and ${table.currency} = upper(${table.currency})`),
  check("currency_period_from_date", sql`${table.effectiveFrom} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`),
  check("currency_period_to_date", sql`${table.effectiveTo} is null or (${table.effectiveTo} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and ${table.effectiveTo} > ${table.effectiveFrom})`),
]);

export const category = sqliteTable("category", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  label: text("label").notNull(),
  iconKey: text("icon_key").notNull(),
  colorKey: text("color_key").notNull(),
  sortOrder: integer("sort_order").notNull(),
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  uniqueIndex("category_household_key_uq").on(table.householdId, table.key),
  index("category_household_active_idx").on(table.householdId, table.archivedAt, table.sortOrder),
  check("category_key_nonempty", sql`length(${table.key}) between 1 and 64`),
  check("category_label_nonempty", sql`length(${table.label}) between 1 and 80`),
]);

export const tag = sqliteTable("tag", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  uniqueIndex("tag_household_name_uq").on(table.householdId, table.normalizedName),
  index("tag_household_active_idx").on(table.householdId, table.archivedAt),
  check("tag_name_nonempty", sql`length(${table.name}) between 1 and 80 and length(${table.normalizedName}) between 1 and 80`),
]);

export const expense = sqliteTable("expense", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  createdBy: text("created_by").notNull().references(() => user.id),
  currentRevisionId: text("current_revision_id"),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  index("expense_household_current_idx").on(table.householdId, table.currentRevisionId, table.deletedAt),
]);

export const expenseRevision = sqliteTable("expense_revision", {
  id: text("id").primaryKey(),
  expenseId: text("expense_id").notNull().references(() => expense.id, { onDelete: "cascade" }),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  revisionNumber: integer("revision_number").notNull(),
  currencyPeriodId: text("currency_period_id").notNull().references(() => householdCurrencyPeriod.id),
  ledgerAmountMinor: integer("ledger_amount_minor").notNull(),
  ledgerCurrency: text("ledger_currency").notNull(),
  originalText: text("original_text").notNull(),
  description: text("description").notNull(),
  expenseDate: text("expense_date").notNull(),
  coarseTime: text("coarse_time", { enum: ["morning", "afternoon", "evening"] }),
  exactTime: text("exact_time"),
  categoryId: text("category_id").references(() => category.id),
  categoryLabel: text("category_label"),
  frequency: text("frequency", { enum: ["recurring", "one_off", "unknown"] }).notNull(),
  expectation: text("expectation", { enum: ["expected", "unexpected", "unknown"] }).notNull(),
  isDeleted: integer("is_deleted", { mode: "boolean" }).notNull().default(false),
  sealedAt: integer("sealed_at", { mode: "timestamp_ms" }),
  foreignAmountMinor: integer("foreign_amount_minor"),
  foreignCurrency: text("foreign_currency"),
  exchangeRateNumerator: text("exchange_rate_numerator"),
  exchangeRateDenominator: text("exchange_rate_denominator"),
  exchangeRateSource: text("exchange_rate_source", { enum: ["manual_rate", "derived_from_payment"] }),
  exchangeRateDate: text("exchange_rate_date"),
  actorUserId: text("actor_user_id").notNull().references(() => user.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  uniqueIndex("expense_revision_sequence_uq").on(table.expenseId, table.revisionNumber),
  index("expense_revision_household_date_idx").on(table.householdId, table.expenseDate),
  index("expense_revision_category_idx").on(table.householdId, table.categoryId),
  check("expense_revision_number_positive", sql`${table.revisionNumber} > 0`),
  check("expense_revision_amount_positive", sql`${table.ledgerAmountMinor} > 0`),
  check("expense_revision_currency", sql`length(${table.ledgerCurrency}) = 3 and ${table.ledgerCurrency} = upper(${table.ledgerCurrency})`),
  check("expense_revision_date", sql`${table.expenseDate} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`),
  check("expense_revision_coarse_time", sql`${table.coarseTime} is null or ${table.coarseTime} in ('morning','afternoon','evening')`),
  check("expense_revision_exact_time", sql`${table.exactTime} is null or ${table.exactTime} glob '[0-2][0-9]:[0-5][0-9]'`),
  check("expense_revision_frequency", sql`${table.frequency} in ('recurring','one_off','unknown')`),
  check("expense_revision_expectation", sql`${table.expectation} in ('expected','unexpected','unknown')`),
  check("expense_revision_text", sql`length(${table.originalText}) between 1 and 2000 and length(${table.description}) between 1 and 240`),
  check("expense_revision_fx", sql`(
    ${table.foreignAmountMinor} is null and ${table.foreignCurrency} is null and ${table.exchangeRateNumerator} is null and ${table.exchangeRateDenominator} is null and ${table.exchangeRateSource} is null and ${table.exchangeRateDate} is null
  ) or (
    ${table.foreignAmountMinor} > 0 and length(${table.foreignCurrency}) = 3 and ${table.foreignCurrency} <> ${table.ledgerCurrency}
    and ${table.exchangeRateNumerator} is not null and ${table.exchangeRateDenominator} is not null
    and ${table.exchangeRateSource} in ('manual_rate','derived_from_payment')
    and (${table.exchangeRateDate} is null or ${table.exchangeRateDate} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
  )`),
]);

export const expenseParticipant = sqliteTable("expense_participant", {
  revisionId: text("revision_id").notNull().references(() => expenseRevision.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id),
}, (table) => [
  primaryKey({ columns: [table.revisionId, table.userId] }),
  index("expense_participant_user_idx").on(table.userId, table.revisionId),
]);

export const expenseRevisionTag = sqliteTable("expense_revision_tag", {
  revisionId: text("revision_id").notNull().references(() => expenseRevision.id, { onDelete: "cascade" }),
  tagId: text("tag_id").notNull().references(() => tag.id),
  tagName: text("tag_name").notNull(),
}, (table) => [
  primaryKey({ columns: [table.revisionId, table.tagId] }),
  index("expense_revision_tag_tag_idx").on(table.tagId, table.revisionId),
  check("expense_revision_tag_name", sql`length(${table.tagName}) between 1 and 80`),
]);

export const expenseRequest = sqliteTable("expense_request", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  expenseId: text("expense_id").notNull().references(() => expense.id, { onDelete: "cascade" }),
  operation: text("operation", { enum: ["create", "update", "delete", "restore"] }).notNull(),
  requesterUserId: text("requester_user_id").notNull().references(() => user.id),
  baseRevisionId: text("base_revision_id").references(() => expenseRevision.id),
  proposedRevisionId: text("proposed_revision_id").references(() => expenseRevision.id),
  policy: text("policy", { enum: ["none", "all_required", "any_one"] }).notNull(),
  candidateUserIds: text("candidate_user_ids").notNull(),
  state: text("state", { enum: ["pending", "approved", "rejected", "withdrawn", "cancelled"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  resolvedByUserId: text("resolved_by_user_id").references(() => user.id),
  resolutionCause: text("resolution_cause"),
  resolutionReason: text("resolution_reason"),
}, (table) => [
  index("expense_request_household_state_idx").on(table.householdId, table.state, table.createdAt),
  index("expense_request_expense_idx").on(table.expenseId, table.createdAt),
  uniqueIndex("expense_request_one_pending_uq").on(table.expenseId).where(sql`${table.state} = 'pending'`),
  check("expense_request_operation", sql`${table.operation} in ('create','update','delete','restore')`),
  check("expense_request_policy", sql`${table.policy} in ('none','all_required','any_one')`),
  check("expense_request_state", sql`${table.state} in ('pending','approved','rejected','withdrawn','cancelled')`),
  check("expense_request_candidates", sql`json_valid(${table.candidateUserIds}) and json_type(${table.candidateUserIds}) = 'array'`),
]);

export const expenseApproval = sqliteTable("expense_approval", {
  requestId: text("request_id").notNull().references(() => expenseRequest.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id),
  decision: text("decision", { enum: ["approve", "reject"] }).notNull(),
  comment: text("comment"),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.requestId, table.userId] }),
  index("expense_approval_user_idx").on(table.userId, table.decidedAt),
  check("expense_approval_decision", sql`${table.decision} in ('approve','reject')`),
]);

export const expenseIdempotency = sqliteTable("expense_idempotency", {
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id),
  actionScope: text("action_scope").notNull(),
  key: text("key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  resultType: text("result_type").notNull(),
  resultId: text("result_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.householdId, table.userId, table.actionScope, table.key] }),
  check("expense_idempotency_values", sql`length(${table.key}) between 1 and 128 and length(${table.fingerprint}) between 16 and 256`),
]);

export const notification = sqliteTable("notification", {
  id: text("id").primaryKey(),
  householdId: text("household_id").notNull().references(() => household.id, { onDelete: "cascade" }),
  recipientUserId: text("recipient_user_id").notNull().references(() => user.id),
  type: text("type").notNull(),
  actorUserId: text("actor_user_id").references(() => user.id),
  expenseId: text("expense_id").references(() => expense.id),
  requestId: text("request_id").references(() => expenseRequest.id),
  dedupeKey: text("dedupe_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
}, (table) => [
  uniqueIndex("notification_dedupe_uq").on(table.householdId, table.recipientUserId, table.dedupeKey),
  index("notification_recipient_unread_idx").on(table.recipientUserId, table.householdId, table.readAt, table.createdAt),
]);
