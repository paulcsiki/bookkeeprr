ALTER TABLE `downloads` ADD `client` text DEFAULT 'qbittorrent' NOT NULL;--> statement-breakpoint
ALTER TABLE `downloads` ADD `client_ref` text;--> statement-breakpoint
ALTER TABLE `downloads` ADD `progress` real;--> statement-breakpoint
UPDATE `downloads` SET `client_ref` = `qbt_hash`;
