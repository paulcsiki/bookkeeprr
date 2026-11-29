CREATE TABLE `reader_bookmarks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`readable_key` text NOT NULL,
	`position` real NOT NULL,
	`locator_json` text DEFAULT 'null' NOT NULL,
	`label` text NOT NULL,
	`excerpt` text,
	`note` text,
	`device_name` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reader_bookmarks_user_key_idx` ON `reader_bookmarks` (`user_id`,`readable_key`);