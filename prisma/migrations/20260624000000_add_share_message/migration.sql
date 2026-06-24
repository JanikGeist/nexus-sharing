ALTER TABLE `public_links`
  ADD COLUMN `message` VARCHAR(1000) NULL AFTER `notify_rate_limits`;

ALTER TABLE `shares`
  ADD COLUMN `message` VARCHAR(1000) NULL AFTER `notify_rate_limits`;
