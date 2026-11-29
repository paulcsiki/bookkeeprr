ALTER TABLE `mobile_tokens` ADD `previous_refresh_hash` text;--> statement-breakpoint
ALTER TABLE `mobile_tokens` ADD `rotated_at` integer;--> statement-breakpoint
CREATE INDEX `mobile_tokens_previous_refresh_idx` ON `mobile_tokens` (`previous_refresh_hash`);