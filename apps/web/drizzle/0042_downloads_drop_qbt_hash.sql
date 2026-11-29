PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_downloads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`release_id` integer NOT NULL,
	`client` text DEFAULT 'qbittorrent' NOT NULL,
	`client_ref` text NOT NULL,
	`progress` real,
	`status` text DEFAULT 'queued' NOT NULL,
	`added_at` integer NOT NULL,
	`completed_at` integer,
	`imported_at` integer,
	`error` text,
	`bytes_downloaded` integer DEFAULT 0 NOT NULL,
	`last_progress_at` integer,
	FOREIGN KEY (`release_id`) REFERENCES `releases`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_downloads`("id", "release_id", "client", "client_ref", "progress", "status", "added_at", "completed_at", "imported_at", "error", "bytes_downloaded", "last_progress_at") SELECT "id", "release_id", "client", "client_ref", "progress", "status", "added_at", "completed_at", "imported_at", "error", "bytes_downloaded", "last_progress_at" FROM `downloads`;--> statement-breakpoint
DROP TABLE `downloads`;--> statement-breakpoint
ALTER TABLE `__new_downloads` RENAME TO `downloads`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `downloads_client_ref_uniq` ON `downloads` (`client`,`client_ref`);