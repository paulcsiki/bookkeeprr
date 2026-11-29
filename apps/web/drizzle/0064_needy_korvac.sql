ALTER TABLE `users` ADD `avatar_updated_at` integer;--> statement-breakpoint
UPDATE `users` SET `avatar_updated_at` = `updated_at` WHERE `avatar_path` IS NOT NULL;
