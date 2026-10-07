-- The owner of record for a resource, pushed in by the service that owns that
-- resource's lifecycle. Until this existed, `shares.owner_user_id` was the only
-- record of ownership, and it was written from an unverified claim made by
-- whoever created the share — so anyone could name themselves owner of anyone
-- else's file or trip. Grants are now refused for a resource whose owner is not
-- known here (or derivable from shares predating this table).
CREATE TABLE `resource_owners` (
  `resource_type`  VARCHAR(50) NOT NULL,
  `resource_id`    VARCHAR(36) NOT NULL,
  `owner_user_id`  VARCHAR(36) NOT NULL,
  `created_at`     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at`     DATETIME(3) NOT NULL,

  PRIMARY KEY (`resource_type`, `resource_id`),
  INDEX `idx_resource_owner_user` (`owner_user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
