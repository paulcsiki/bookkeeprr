-- 0015 (which creates mobile_tokens) carries an older journal timestamp than
-- 0009, so a database last migrated at 0009 or later skips it. Every real
-- database has the table; this keeps the ALTER below safe for one that
-- does not. A no-op wherever the table exists.
CREATE TABLE IF NOT EXISTS `mobile_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`token_hash` text NOT NULL,
	`refresh_token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`label` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `mobile_tokens_token_hash_uniq` ON `mobile_tokens` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `mobile_tokens_refresh_hash_uniq` ON `mobile_tokens` (`refresh_token_hash`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `mobile_tokens_user_idx` ON `mobile_tokens` (`user_id`);--> statement-breakpoint
ALTER TABLE `mobile_tokens` ADD `install_id` text;
