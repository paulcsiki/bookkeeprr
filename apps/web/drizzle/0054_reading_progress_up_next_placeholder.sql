ALTER TABLE `reading_progress` ADD `up_next_placeholder` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `reading_progress` SET `up_next_placeholder` = 1
WHERE `position` = 0.0001 AND `locator_json` = 'null' AND `device_name` IS NULL;
