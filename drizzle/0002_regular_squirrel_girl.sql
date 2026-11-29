ALTER TABLE `instance_state` ADD `provisioning_attempt_id` text;--> statement-breakpoint
ALTER TABLE `invitation` ADD `claim_id` text;--> statement-breakpoint
ALTER TABLE `invitation` ADD `claim_expires_at` integer;