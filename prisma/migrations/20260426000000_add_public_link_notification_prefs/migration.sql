ALTER TABLE `public_links`
  ADD COLUMN `notify_on_upload`   TINYINT(1)   NOT NULL DEFAULT 0   AFTER `perm_modify`,
  ADD COLUMN `notify_on_delete`   TINYINT(1)   NOT NULL DEFAULT 1   AFTER `notify_on_upload`,
  ADD COLUMN `notify_on_modify`   TINYINT(1)   NOT NULL DEFAULT 0   AFTER `notify_on_delete`,
  ADD COLUMN `notify_channels`    VARCHAR(1000) NOT NULL DEFAULT '[]' AFTER `notify_on_modify`,
  ADD COLUMN `notify_rate_limits` VARCHAR(1000) NOT NULL DEFAULT '{}' AFTER `notify_channels`;
