-- Push toggles used to be server-wide (settings 'notifications': pushGrabSuccess ...).
-- They are per user now (0058) and default to on; carry an "off" the admin had set
-- over to every existing user so a phone does not start getting those pushes.
INSERT OR IGNORE INTO `user_notification_preferences` (`user_id`)
SELECT `id` FROM `users` WHERE EXISTS (
  SELECT 1 FROM `settings` WHERE `key` = 'notifications' AND (
    json_extract(`value_json`, '$.pushGrabSuccess') = 0 OR
    json_extract(`value_json`, '$.pushImportSuccess') = 0 OR
    json_extract(`value_json`, '$.pushFailure') = 0 OR
    json_extract(`value_json`, '$.pushUpdateAvailable') = 0
  )
);--> statement-breakpoint
UPDATE `user_notification_preferences` SET `push_grab_success` = 0
WHERE EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'notifications' AND json_extract(`value_json`, '$.pushGrabSuccess') = 0);--> statement-breakpoint
UPDATE `user_notification_preferences` SET `push_import_success` = 0
WHERE EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'notifications' AND json_extract(`value_json`, '$.pushImportSuccess') = 0);--> statement-breakpoint
UPDATE `user_notification_preferences` SET `push_failure` = 0
WHERE EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'notifications' AND json_extract(`value_json`, '$.pushFailure') = 0);--> statement-breakpoint
UPDATE `user_notification_preferences` SET `push_update_available` = 0
WHERE EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'notifications' AND json_extract(`value_json`, '$.pushUpdateAvailable') = 0);
