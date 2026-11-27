CREATE TABLE `__m42_legacy_allocation_guard` (
	`allocation_count` integer NOT NULL CHECK (`allocation_count` = 0)
);
--> statement-breakpoint
INSERT INTO `__m42_legacy_allocation_guard` (`allocation_count`) SELECT count(*) FROM `expense_allocation`;
--> statement-breakpoint
DROP TABLE `__m42_legacy_allocation_guard`;
--> statement-breakpoint
CREATE TABLE `expense_participant` (
	`revision_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`revision_id`, `user_id`),
	FOREIGN KEY (`revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expense_participant_user_idx` ON `expense_participant` (`user_id`,`revision_id`);--> statement-breakpoint
CREATE TABLE `notification` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`recipient_user_id` text NOT NULL,
	`type` text NOT NULL,
	`actor_user_id` text,
	`expense_id` text,
	`request_id` text,
	`dedupe_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`expense_id`) REFERENCES `expense`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`request_id`) REFERENCES `expense_request`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_dedupe_uq` ON `notification` (`household_id`,`recipient_user_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notification_recipient_unread_idx` ON `notification` (`recipient_user_id`,`household_id`,`read_at`,`created_at`);--> statement-breakpoint
DROP TRIGGER `expense_allocation_immutable`;--> statement-breakpoint
DROP TRIGGER `expense_allocation_no_delete`;--> statement-breakpoint
DROP TABLE `expense_allocation`;--> statement-breakpoint
DROP TRIGGER `expense_request_scope_insert`;--> statement-breakpoint
DROP TRIGGER `expense_approval_candidate_insert`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_expense_request` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`expense_id` text NOT NULL,
	`operation` text NOT NULL,
	`requester_user_id` text NOT NULL,
	`base_revision_id` text,
	`proposed_revision_id` text,
	`policy` text NOT NULL,
	`candidate_user_ids` text NOT NULL,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`resolved_by_user_id` text,
	`resolution_cause` text,
	`resolution_reason` text,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`expense_id`) REFERENCES `expense`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requester_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`base_revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`proposed_revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`resolved_by_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_request_operation" CHECK("__new_expense_request"."operation" in ('create','update','delete','restore')),
	CONSTRAINT "expense_request_policy" CHECK("__new_expense_request"."policy" in ('none','all_required','any_one')),
	CONSTRAINT "expense_request_state" CHECK("__new_expense_request"."state" in ('pending','approved','rejected','withdrawn','cancelled')),
	CONSTRAINT "expense_request_candidates" CHECK(json_valid("__new_expense_request"."candidate_user_ids") and json_type("__new_expense_request"."candidate_user_ids") = 'array')
);
--> statement-breakpoint
INSERT INTO `__new_expense_request`("id", "household_id", "expense_id", "operation", "requester_user_id", "base_revision_id", "proposed_revision_id", "policy", "candidate_user_ids", "state", "created_at", "decided_at", "resolved_by_user_id", "resolution_cause", "resolution_reason") SELECT "id", "household_id", "expense_id", "operation", "requester_user_id", "base_revision_id", "proposed_revision_id", "policy", "candidate_user_ids", "state", "created_at", "decided_at", NULL, NULL, NULL FROM `expense_request`;--> statement-breakpoint
DROP TABLE `expense_request`;--> statement-breakpoint
ALTER TABLE `__new_expense_request` RENAME TO `expense_request`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `expense_request_household_state_idx` ON `expense_request` (`household_id`,`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `expense_request_expense_idx` ON `expense_request` (`expense_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `expense_request_one_pending_uq` ON `expense_request` (`expense_id`) WHERE "expense_request"."state" = 'pending';--> statement-breakpoint
CREATE TABLE `__new_expense_idempotency` (
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`action_scope` text NOT NULL,
	`key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`result_type` text NOT NULL,
	`result_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`household_id`, `user_id`, `action_scope`, `key`),
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_idempotency_values" CHECK(length("__new_expense_idempotency"."key") between 1 and 128 and length("__new_expense_idempotency"."fingerprint") between 16 and 256)
);
--> statement-breakpoint
INSERT INTO `__new_expense_idempotency`("household_id", "user_id", "action_scope", "key", "fingerprint", "result_type", "result_id", "created_at") SELECT "household_id", "user_id", 'request', "key", "fingerprint", "result_type", "result_id", "created_at" FROM `expense_idempotency`;--> statement-breakpoint
DROP TABLE `expense_idempotency`;--> statement-breakpoint
ALTER TABLE `__new_expense_idempotency` RENAME TO `expense_idempotency`;--> statement-breakpoint
ALTER TABLE `expense_approval` ADD `comment` text;--> statement-breakpoint
ALTER TABLE `expense_revision` ADD `is_deleted` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `expense_revision` ADD `sealed_at` integer;--> statement-breakpoint
DROP TRIGGER `expense_revision_immutable`;--> statement-breakpoint
DROP TRIGGER `expense_revision_tag_immutable`;--> statement-breakpoint
DROP TRIGGER `expense_revision_tag_no_delete`;--> statement-breakpoint
DROP TRIGGER `expense_revision_tag_scope_insert`;--> statement-breakpoint
DROP TRIGGER `expense_current_revision_scope`;--> statement-breakpoint
CREATE TRIGGER `expense_revision_m42_validate_insert` BEFORE INSERT ON `expense_revision`
BEGIN
  SELECT CASE WHEN typeof(NEW.ledger_amount_minor) <> 'integer' OR NEW.ledger_amount_minor < 1 OR NEW.ledger_amount_minor > 9007199254740991
    THEN RAISE(ABORT, 'ledger amount must be a positive safe integer') END;
  SELECT CASE WHEN NEW.foreign_amount_minor IS NOT NULL AND (typeof(NEW.foreign_amount_minor) <> 'integer' OR NEW.foreign_amount_minor < 1 OR NEW.foreign_amount_minor > 9007199254740991)
    THEN RAISE(ABORT, 'foreign amount must be a positive safe integer') END;
  SELECT CASE WHEN (NEW.foreign_amount_minor IS NULL) <> (NEW.foreign_currency IS NULL)
    OR (NEW.foreign_amount_minor IS NULL) <> (NEW.exchange_rate_numerator IS NULL)
    OR (NEW.foreign_amount_minor IS NULL) <> (NEW.exchange_rate_denominator IS NULL)
    OR (NEW.foreign_amount_minor IS NULL) <> (NEW.exchange_rate_source IS NULL)
    THEN RAISE(ABORT, 'foreign details must be all present or all absent') END;
  SELECT CASE WHEN NEW.exchange_rate_numerator IS NOT NULL AND (
    NEW.exchange_rate_numerator = '' OR NEW.exchange_rate_numerator GLOB '*[^0-9]*' OR CAST(NEW.exchange_rate_numerator AS INTEGER) < 1
    OR NEW.exchange_rate_denominator = '' OR NEW.exchange_rate_denominator GLOB '*[^0-9]*' OR CAST(NEW.exchange_rate_denominator AS INTEGER) < 1)
    THEN RAISE(ABORT, 'exchange rate must be a positive exact ratio') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_revision_seal_only` BEFORE UPDATE ON `expense_revision`
BEGIN
  SELECT CASE WHEN OLD.sealed_at IS NOT NULL OR NEW.sealed_at IS NULL
    OR NEW.id <> OLD.id OR NEW.expense_id <> OLD.expense_id OR NEW.household_id <> OLD.household_id
    OR NEW.revision_number <> OLD.revision_number OR NEW.currency_period_id <> OLD.currency_period_id
    OR NEW.ledger_amount_minor <> OLD.ledger_amount_minor OR NEW.ledger_currency <> OLD.ledger_currency
    OR NEW.original_text <> OLD.original_text OR NEW.description <> OLD.description OR NEW.expense_date <> OLD.expense_date
    OR NEW.coarse_time IS NOT OLD.coarse_time OR NEW.exact_time IS NOT OLD.exact_time
    OR NEW.category_id IS NOT OLD.category_id OR NEW.category_label IS NOT OLD.category_label
    OR NEW.frequency <> OLD.frequency OR NEW.expectation <> OLD.expectation OR NEW.is_deleted <> OLD.is_deleted
    OR NEW.foreign_amount_minor IS NOT OLD.foreign_amount_minor OR NEW.foreign_currency IS NOT OLD.foreign_currency
    OR NEW.exchange_rate_numerator IS NOT OLD.exchange_rate_numerator OR NEW.exchange_rate_denominator IS NOT OLD.exchange_rate_denominator
    OR NEW.exchange_rate_source IS NOT OLD.exchange_rate_source OR NEW.exchange_rate_date IS NOT OLD.exchange_rate_date
    OR NEW.actor_user_id <> OLD.actor_user_id OR NEW.created_at <> OLD.created_at
    THEN RAISE(ABORT, 'expense revisions are immutable except for initial sealing') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_participant p WHERE p.revision_id=OLD.id)
    THEN RAISE(ABORT, 'revision requires at least one participant before sealing') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_participant_unsealed_insert` BEFORE INSERT ON `expense_participant`
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_revision r JOIN membership m ON m.household_id=r.household_id AND m.user_id=NEW.user_id WHERE r.id=NEW.revision_id AND r.sealed_at IS NULL)
    THEN RAISE(ABORT, 'participant must be a current household member on an unsealed revision') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_participant_immutable` BEFORE UPDATE ON `expense_participant`
BEGIN SELECT RAISE(ABORT, 'expense participants are immutable'); END;--> statement-breakpoint
CREATE TRIGGER `expense_participant_no_delete` BEFORE DELETE ON `expense_participant`
BEGIN SELECT RAISE(ABORT, 'expense participants cannot be deleted'); END;--> statement-breakpoint
CREATE TRIGGER `expense_revision_tag_scope_insert` BEFORE INSERT ON `expense_revision_tag`
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_revision r JOIN tag t ON t.id=NEW.tag_id WHERE r.id=NEW.revision_id AND r.household_id=t.household_id AND r.sealed_at IS NULL)
    THEN RAISE(ABORT, 'tag must belong to the household and revision must be unsealed') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_revision_tag_immutable` BEFORE UPDATE ON `expense_revision_tag`
BEGIN SELECT RAISE(ABORT, 'expense revision tags are immutable'); END;--> statement-breakpoint
CREATE TRIGGER `expense_revision_tag_no_delete` BEFORE DELETE ON `expense_revision_tag`
BEGIN SELECT RAISE(ABORT, 'expense revision tags cannot be deleted'); END;--> statement-breakpoint
CREATE TRIGGER `expense_request_scope_insert` BEFORE INSERT ON `expense_request`
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense e WHERE e.id=NEW.expense_id AND e.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'request expense household mismatch') END;
  SELECT CASE WHEN NEW.proposed_revision_id IS NULL OR NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.proposed_revision_id AND r.expense_id=NEW.expense_id AND r.household_id=NEW.household_id AND r.sealed_at IS NOT NULL)
    THEN RAISE(ABORT, 'request requires a sealed proposed revision') END;
  SELECT CASE WHEN NEW.base_revision_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.base_revision_id AND r.expense_id=NEW.expense_id AND r.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'request base revision mismatch') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_request_terminal_transition` BEFORE UPDATE ON `expense_request`
BEGIN
  SELECT CASE WHEN OLD.state <> 'pending' OR NEW.id <> OLD.id OR NEW.household_id <> OLD.household_id OR NEW.expense_id <> OLD.expense_id
    OR NEW.operation <> OLD.operation OR NEW.requester_user_id <> OLD.requester_user_id
    OR NEW.base_revision_id IS NOT OLD.base_revision_id OR NEW.proposed_revision_id IS NOT OLD.proposed_revision_id
    OR NEW.policy <> OLD.policy OR NEW.candidate_user_ids <> OLD.candidate_user_ids OR NEW.created_at <> OLD.created_at
    OR NEW.state NOT IN ('approved','rejected','withdrawn','cancelled') OR NEW.decided_at IS NULL OR NEW.resolution_cause IS NULL
    THEN RAISE(ABORT, 'request identity is frozen and only one terminal transition is allowed') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_request_no_delete` BEFORE DELETE ON `expense_request`
BEGIN SELECT RAISE(ABORT, 'expense requests cannot be deleted'); END;--> statement-breakpoint
CREATE TRIGGER `expense_approval_candidate_insert` BEFORE INSERT ON `expense_approval`
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_request q, json_each(q.candidate_user_ids) c JOIN membership m ON m.household_id=q.household_id AND m.user_id=NEW.user_id WHERE q.id=NEW.request_id AND c.value=NEW.user_id AND q.state='pending')
    THEN RAISE(ABORT, 'approval user is not a current pending request candidate') END;
END;--> statement-breakpoint
CREATE TRIGGER `expense_approval_immutable` BEFORE UPDATE ON `expense_approval`
BEGIN SELECT RAISE(ABORT, 'expense approvals are immutable'); END;--> statement-breakpoint
CREATE TRIGGER `expense_approval_no_delete` BEFORE DELETE ON `expense_approval`
BEGIN SELECT RAISE(ABORT, 'expense approvals cannot be deleted'); END;--> statement-breakpoint
CREATE TRIGGER `expense_current_revision_scope` BEFORE UPDATE OF `current_revision_id` ON `expense`
WHEN NEW.current_revision_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.current_revision_id AND r.expense_id=NEW.id AND r.household_id=NEW.household_id AND r.sealed_at IS NOT NULL)
    THEN RAISE(ABORT, 'current revision must be a sealed revision for this expense') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_request q WHERE q.expense_id=NEW.id AND q.proposed_revision_id=NEW.current_revision_id AND q.state IN ('pending','approved') AND q.base_revision_id IS OLD.current_revision_id)
    THEN RAISE(ABORT, 'current revision requires an approved request with the current base') END;
END;--> statement-breakpoint
CREATE TRIGGER `notification_read_only` BEFORE UPDATE ON `notification`
BEGIN
  SELECT CASE WHEN OLD.read_at IS NOT NULL OR NEW.read_at IS NULL OR NEW.id <> OLD.id OR NEW.household_id <> OLD.household_id
    OR NEW.recipient_user_id <> OLD.recipient_user_id OR NEW.type <> OLD.type OR NEW.actor_user_id IS NOT OLD.actor_user_id
    OR NEW.expense_id IS NOT OLD.expense_id OR NEW.request_id IS NOT OLD.request_id OR NEW.dedupe_key <> OLD.dedupe_key OR NEW.created_at <> OLD.created_at
    THEN RAISE(ABORT, 'notifications are immutable except for first read') END;
END;--> statement-breakpoint
CREATE TRIGGER `notification_no_delete` BEFORE DELETE ON `notification`
BEGIN SELECT RAISE(ABORT, 'notifications cannot be deleted'); END;
