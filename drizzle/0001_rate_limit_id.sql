CREATE TABLE `rate_limit_next` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `rate_limit_next` (`id`, `key`, `count`, `last_request`)
SELECT `key`, `key`, `count`, `last_request` FROM `rate_limit`;
--> statement-breakpoint
DROP TABLE `rate_limit`;
--> statement-breakpoint
ALTER TABLE `rate_limit_next` RENAME TO `rate_limit`;
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_uq` ON `rate_limit` (`key`);
