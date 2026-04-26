ALTER TABLE `shares`
  ADD COLUMN `notify_rate_limits` VARCHAR(1000) NOT NULL DEFAULT '{}';
