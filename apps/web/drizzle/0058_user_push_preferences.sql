ALTER TABLE `user_notification_preferences` ADD `push_grab_success` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_notification_preferences` ADD `push_import_success` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_notification_preferences` ADD `push_failure` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `user_notification_preferences` ADD `push_update_available` integer DEFAULT true NOT NULL;