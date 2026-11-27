CREATE TABLE `category` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`icon_key` text NOT NULL,
	`color_key` text NOT NULL,
	`sort_order` integer NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "category_key_nonempty" CHECK(length("category"."key") between 1 and 64),
	CONSTRAINT "category_label_nonempty" CHECK(length("category"."label") between 1 and 80)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `category_household_key_uq` ON `category` (`household_id`,`key`);--> statement-breakpoint
CREATE INDEX `category_household_active_idx` ON `category` (`household_id`,`archived_at`,`sort_order`);--> statement-breakpoint
CREATE TABLE `expense` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`created_by` text NOT NULL,
	`current_revision_id` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `expense_household_current_idx` ON `expense` (`household_id`,`current_revision_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `expense_allocation` (
	`revision_id` text NOT NULL,
	`user_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	PRIMARY KEY(`revision_id`, `user_id`),
	FOREIGN KEY (`revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_allocation_positive" CHECK("expense_allocation"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `expense_allocation_user_idx` ON `expense_allocation` (`user_id`,`revision_id`);--> statement-breakpoint
CREATE TABLE `expense_approval` (
	`request_id` text NOT NULL,
	`user_id` text NOT NULL,
	`decision` text NOT NULL,
	`decided_at` integer NOT NULL,
	PRIMARY KEY(`request_id`, `user_id`),
	FOREIGN KEY (`request_id`) REFERENCES `expense_request`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_approval_decision" CHECK("expense_approval"."decision" in ('approve','reject'))
);
--> statement-breakpoint
CREATE INDEX `expense_approval_user_idx` ON `expense_approval` (`user_id`,`decided_at`);--> statement-breakpoint
CREATE TABLE `expense_idempotency` (
	`household_id` text NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`result_type` text NOT NULL,
	`result_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`household_id`, `user_id`, `key`),
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_idempotency_values" CHECK(length("expense_idempotency"."key") between 1 and 128 and length("expense_idempotency"."fingerprint") between 16 and 256)
);
--> statement-breakpoint
CREATE TABLE `expense_request` (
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
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`expense_id`) REFERENCES `expense`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requester_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`base_revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`proposed_revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_request_operation" CHECK("expense_request"."operation" in ('create','update','delete','restore')),
	CONSTRAINT "expense_request_policy" CHECK("expense_request"."policy" in ('none','all_required','any_one')),
	CONSTRAINT "expense_request_state" CHECK("expense_request"."state" in ('pending','approved','rejected','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `expense_request_household_state_idx` ON `expense_request` (`household_id`,`state`,`created_at`);--> statement-breakpoint
CREATE INDEX `expense_request_expense_idx` ON `expense_request` (`expense_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `expense_request_one_pending_uq` ON `expense_request` (`expense_id`) WHERE "expense_request"."state" = 'pending';--> statement-breakpoint
CREATE TABLE `expense_revision` (
	`id` text PRIMARY KEY NOT NULL,
	`expense_id` text NOT NULL,
	`household_id` text NOT NULL,
	`revision_number` integer NOT NULL,
	`currency_period_id` text NOT NULL,
	`ledger_amount_minor` integer NOT NULL,
	`ledger_currency` text NOT NULL,
	`original_text` text NOT NULL,
	`description` text NOT NULL,
	`expense_date` text NOT NULL,
	`coarse_time` text,
	`exact_time` text,
	`category_id` text,
	`category_label` text,
	`frequency` text NOT NULL,
	`expectation` text NOT NULL,
	`foreign_amount_minor` integer,
	`foreign_currency` text,
	`exchange_rate_numerator` text,
	`exchange_rate_denominator` text,
	`exchange_rate_source` text,
	`exchange_rate_date` text,
	`actor_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`expense_id`) REFERENCES `expense`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`currency_period_id`) REFERENCES `household_currency_period`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `category`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_revision_number_positive" CHECK("expense_revision"."revision_number" > 0),
	CONSTRAINT "expense_revision_amount_positive" CHECK("expense_revision"."ledger_amount_minor" > 0),
	CONSTRAINT "expense_revision_currency" CHECK(length("expense_revision"."ledger_currency") = 3 and "expense_revision"."ledger_currency" = upper("expense_revision"."ledger_currency")),
	CONSTRAINT "expense_revision_date" CHECK("expense_revision"."expense_date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "expense_revision_coarse_time" CHECK("expense_revision"."coarse_time" is null or "expense_revision"."coarse_time" in ('morning','afternoon','evening')),
	CONSTRAINT "expense_revision_exact_time" CHECK("expense_revision"."exact_time" is null or "expense_revision"."exact_time" glob '[0-2][0-9]:[0-5][0-9]'),
	CONSTRAINT "expense_revision_frequency" CHECK("expense_revision"."frequency" in ('recurring','one_off','unknown')),
	CONSTRAINT "expense_revision_expectation" CHECK("expense_revision"."expectation" in ('expected','unexpected','unknown')),
	CONSTRAINT "expense_revision_text" CHECK(length("expense_revision"."original_text") between 1 and 2000 and length("expense_revision"."description") between 1 and 240),
	CONSTRAINT "expense_revision_fx" CHECK((
    "expense_revision"."foreign_amount_minor" is null and "expense_revision"."foreign_currency" is null and "expense_revision"."exchange_rate_numerator" is null and "expense_revision"."exchange_rate_denominator" is null and "expense_revision"."exchange_rate_source" is null and "expense_revision"."exchange_rate_date" is null
  ) or (
    "expense_revision"."foreign_amount_minor" > 0 and length("expense_revision"."foreign_currency") = 3 and "expense_revision"."foreign_currency" <> "expense_revision"."ledger_currency"
    and "expense_revision"."exchange_rate_numerator" is not null and "expense_revision"."exchange_rate_denominator" is not null
    and "expense_revision"."exchange_rate_source" in ('manual_rate','derived_from_payment')
    and ("expense_revision"."exchange_rate_date" is null or "expense_revision"."exchange_rate_date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
  ))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expense_revision_sequence_uq` ON `expense_revision` (`expense_id`,`revision_number`);--> statement-breakpoint
CREATE INDEX `expense_revision_household_date_idx` ON `expense_revision` (`household_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `expense_revision_category_idx` ON `expense_revision` (`household_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `expense_revision_tag` (
	`revision_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`tag_name` text NOT NULL,
	PRIMARY KEY(`revision_id`, `tag_id`),
	FOREIGN KEY (`revision_id`) REFERENCES `expense_revision`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tag`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_revision_tag_name" CHECK(length("expense_revision_tag"."tag_name") between 1 and 80)
);
--> statement-breakpoint
CREATE INDEX `expense_revision_tag_tag_idx` ON `expense_revision_tag` (`tag_id`,`revision_id`);--> statement-breakpoint
CREATE TABLE `household_currency_period` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`currency` text NOT NULL,
	`effective_from` text NOT NULL,
	`effective_to` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "currency_period_currency" CHECK(length("household_currency_period"."currency") = 3 and "household_currency_period"."currency" = upper("household_currency_period"."currency")),
	CONSTRAINT "currency_period_from_date" CHECK("household_currency_period"."effective_from" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "currency_period_to_date" CHECK("household_currency_period"."effective_to" is null or ("household_currency_period"."effective_to" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' and "household_currency_period"."effective_to" > "household_currency_period"."effective_from"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `currency_period_household_from_uq` ON `household_currency_period` (`household_id`,`effective_from`);--> statement-breakpoint
CREATE UNIQUE INDEX `currency_period_one_open_uq` ON `household_currency_period` (`household_id`) WHERE "household_currency_period"."effective_to" is null;--> statement-breakpoint
CREATE INDEX `currency_period_resolve_idx` ON `household_currency_period` (`household_id`,`effective_from`,`effective_to`);--> statement-breakpoint
CREATE TABLE `tag` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `household`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tag_name_nonempty" CHECK(length("tag"."name") between 1 and 80 and length("tag"."normalized_name") between 1 and 80)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tag_household_name_uq` ON `tag` (`household_id`,`normalized_name`);--> statement-breakpoint
CREATE INDEX `tag_household_active_idx` ON `tag` (`household_id`,`archived_at`);
--> statement-breakpoint
INSERT INTO `household_currency_period` (`id`,`household_id`,`currency`,`effective_from`,`effective_to`,`created_by`,`created_at`)
SELECT `id` || ':currency:0001-01-01', `id`, upper(`default_currency`), '0001-01-01', NULL, `created_by`, `created_at`
FROM `household`;
--> statement-breakpoint
INSERT INTO `category` (`id`,`household_id`,`key`,`label`,`icon_key`,`color_key`,`sort_order`,`created_at`,`updated_at`)
SELECT h.id || ':category:' || d.key, h.id, d.key, d.label, d.icon_key, d.color_key, d.sort_order, h.created_at, h.updated_at
FROM household h CROSS JOIN (
  SELECT 'housing' key,'Housing' label,'house' icon_key,'chart-2' color_key,10 sort_order UNION ALL
  SELECT 'groceries','Groceries','shopping-basket','chart-8',20 UNION ALL
  SELECT 'transport','Transport','car','chart-3',30 UNION ALL
  SELECT 'dining','Dining','soup','chart-4',40 UNION ALL
  SELECT 'utilities','Utilities','utility-pole','chart-5',50 UNION ALL
  SELECT 'health','Health','heart-pulse','chart-6',60 UNION ALL
  SELECT 'shopping','Shopping','shopping-bag','chart-5',70 UNION ALL
  SELECT 'entertainment','Entertainment','clapperboard','chart-4',80 UNION ALL
  SELECT 'subscriptions','Subscriptions','receipt','chart-3',90 UNION ALL
  SELECT 'travel','Travel','luggage','chart-2',100 UNION ALL
  SELECT 'education','Education','graduation-cap','chart-8',110 UNION ALL
  SELECT 'insurance','Insurance','shield-check','chart-7',120 UNION ALL
  SELECT 'gifts','Gifts','gift','chart-6',130 UNION ALL
  SELECT 'household','Household','sparkles','chart-2',140 UNION ALL
  SELECT 'other','Other','book-open','chart-7',150
) d;
--> statement-breakpoint
CREATE TRIGGER currency_period_no_overlap_insert BEFORE INSERT ON household_currency_period
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM household_currency_period p
    WHERE p.household_id = NEW.household_id
      AND NEW.effective_from < COALESCE(p.effective_to, '9999-12-31')
      AND p.effective_from < COALESCE(NEW.effective_to, '9999-12-31')
  ) THEN RAISE(ABORT, 'currency period overlaps existing period') END;
END;
--> statement-breakpoint
CREATE TRIGGER currency_period_no_overlap_update BEFORE UPDATE OF effective_from,effective_to,household_id ON household_currency_period
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM household_currency_period p
    WHERE p.household_id = NEW.household_id AND p.id <> OLD.id
      AND NEW.effective_from < COALESCE(p.effective_to, '9999-12-31')
      AND p.effective_from < COALESCE(NEW.effective_to, '9999-12-31')
  ) THEN RAISE(ABORT, 'currency period overlaps existing period') END;
END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_scope_insert BEFORE INSERT ON expense_revision
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense e WHERE e.id=NEW.expense_id AND e.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'revision expense household mismatch') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM household_currency_period p WHERE p.id=NEW.currency_period_id AND p.household_id=NEW.household_id AND p.currency=NEW.ledger_currency AND NEW.expense_date>=p.effective_from AND (p.effective_to IS NULL OR NEW.expense_date<p.effective_to))
    THEN RAISE(ABORT, 'revision currency period mismatch') END;
  SELECT CASE WHEN NEW.category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM category c WHERE c.id=NEW.category_id AND c.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'revision category household mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_immutable BEFORE UPDATE ON expense_revision
BEGIN SELECT RAISE(ABORT, 'expense revisions are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_no_delete BEFORE DELETE ON expense_revision
BEGIN SELECT RAISE(ABORT, 'expense revisions cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER expense_allocation_immutable BEFORE UPDATE ON expense_allocation
BEGIN SELECT RAISE(ABORT, 'expense allocations are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER expense_allocation_no_delete BEFORE DELETE ON expense_allocation
BEGIN SELECT RAISE(ABORT, 'expense allocations cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_tag_immutable BEFORE UPDATE ON expense_revision_tag
BEGIN SELECT RAISE(ABORT, 'expense revision tags are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_tag_no_delete BEFORE DELETE ON expense_revision_tag
BEGIN SELECT RAISE(ABORT, 'expense revision tags cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER expense_revision_tag_scope_insert BEFORE INSERT ON expense_revision_tag
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM expense_revision r JOIN tag t ON t.id=NEW.tag_id
    WHERE r.id=NEW.revision_id AND r.household_id=t.household_id
  ) THEN RAISE(ABORT, 'revision tag household mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER expense_current_revision_scope BEFORE UPDATE OF current_revision_id ON expense
WHEN NEW.current_revision_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.current_revision_id AND r.expense_id=NEW.id AND r.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'current revision mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER expense_request_scope_insert BEFORE INSERT ON expense_request
BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM expense e WHERE e.id=NEW.expense_id AND e.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'request expense household mismatch') END;
  SELECT CASE WHEN NEW.base_revision_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.base_revision_id AND r.expense_id=NEW.expense_id AND r.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'request base revision mismatch') END;
  SELECT CASE WHEN NEW.proposed_revision_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM expense_revision r WHERE r.id=NEW.proposed_revision_id AND r.expense_id=NEW.expense_id AND r.household_id=NEW.household_id)
    THEN RAISE(ABORT, 'request proposed revision mismatch') END;
END;
--> statement-breakpoint
CREATE TRIGGER expense_approval_candidate_insert BEFORE INSERT ON expense_approval
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM expense_request q, json_each(q.candidate_user_ids) c
    WHERE q.id=NEW.request_id AND c.value=NEW.user_id AND q.state='pending'
  ) THEN RAISE(ABORT, 'approval user is not a pending request candidate') END;
END;
--> statement-breakpoint
CREATE TRIGGER category_archive_only BEFORE DELETE ON category
BEGIN SELECT RAISE(ABORT, 'categories must be archived'); END;
--> statement-breakpoint
CREATE TRIGGER tag_archive_only BEFORE DELETE ON tag
BEGIN SELECT RAISE(ABORT, 'tags must be archived'); END;
--> statement-breakpoint
CREATE TRIGGER currency_period_no_delete BEFORE DELETE ON household_currency_period
BEGIN SELECT RAISE(ABORT, 'currency periods cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER currency_period_immutable_fields BEFORE UPDATE OF household_id,currency,effective_from,created_by,created_at ON household_currency_period
BEGIN SELECT RAISE(ABORT, 'currency period identity is immutable'); END;
