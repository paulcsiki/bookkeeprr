CREATE TABLE `suwayomi_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`series_id` integer NOT NULL,
	`source_id` text NOT NULL,
	`source_name` text NOT NULL,
	`manga_id` integer NOT NULL,
	`manga_title` text NOT NULL,
	`manga_url` text NOT NULL,
	`thumbnail_url` text,
	`chapter_count` integer,
	`status` text NOT NULL,
	`score` real,
	`broken_reason` text,
	`created_at` integer NOT NULL,
	`confirmed_at` integer,
	`last_checked_at` integer,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `suwayomi_links_series_uniq` ON `suwayomi_links` (`series_id`);--> statement-breakpoint
CREATE INDEX `suwayomi_links_status_idx` ON `suwayomi_links` (`status`);