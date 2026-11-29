ALTER TABLE `series` ADD `future_floor` real;
--> statement-breakpoint
UPDATE `series` SET `future_floor` = (
  SELECT CASE
    WHEN k.known IS NULL THEN k.owned
    WHEN k.owned IS NULL THEN k.known
    WHEN k.known >= k.owned THEN k.known
    ELSE k.owned
  END
  FROM (
    SELECT
      COALESCE((SELECT MAX(`number`) FROM `volumes` WHERE `volumes`.`series_id` = `series`.`id`), `series`.`total_volumes`) AS known,
      (SELECT MAX(`v`.`number`) FROM `library_files` `lf` INNER JOIN `volumes` `v` ON `lf`.`volume_id` = `v`.`id` WHERE `lf`.`series_id` = `series`.`id`) AS owned
  ) k
)
WHERE `monitoring` = 'future' AND `granularity` = 'volume';
--> statement-breakpoint
UPDATE `series` SET `future_floor` = (
  SELECT CASE
    WHEN k.known IS NULL THEN k.owned
    WHEN k.owned IS NULL THEN k.known
    WHEN k.known >= k.owned THEN k.known
    ELSE k.owned
  END
  FROM (
    SELECT
      COALESCE((SELECT MAX(`number_sort`) FROM `chapters` WHERE `chapters`.`series_id` = `series`.`id`), `series`.`total_chapters`) AS known,
      (SELECT MAX(`c`.`number_sort`) FROM `library_files` `lf` INNER JOIN `chapters` `c` ON `lf`.`chapter_id` = `c`.`id` WHERE `lf`.`series_id` = `series`.`id`) AS owned
  ) k
)
WHERE `monitoring` = 'future' AND `granularity` = 'chapter';
