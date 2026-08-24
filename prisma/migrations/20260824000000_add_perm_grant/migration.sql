-- Non-owner granting for group resource types (chat rooms). Defaults to false
-- so every existing share, and every file/folder share created from now on,
-- keeps the owner-only grant rule it has today.
ALTER TABLE `shares` ADD COLUMN `perm_grant` BOOLEAN NOT NULL DEFAULT false;
