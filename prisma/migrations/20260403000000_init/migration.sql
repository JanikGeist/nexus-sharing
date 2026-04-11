-- CreateTable
CREATE TABLE `shares` (
    `id` VARCHAR(36) NOT NULL,
    `resource_type` VARCHAR(50) NOT NULL,
    `resource_id` VARCHAR(36) NOT NULL,
    `owner_user_id` VARCHAR(36) NOT NULL,
    `grantee_user_id` VARCHAR(36) NOT NULL,
    `perm_read` BOOLEAN NOT NULL DEFAULT true,
    `perm_write` BOOLEAN NOT NULL DEFAULT false,
    `perm_delete` BOOLEAN NOT NULL DEFAULT false,
    `perm_modify` BOOLEAN NOT NULL DEFAULT false,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `uq_share_resource_grantee`(`resource_type`, `resource_id`, `grantee_user_id`),
    INDEX `idx_share_grantee_revoked`(`grantee_user_id`, `revoked_at`),
    INDEX `idx_share_owner_revoked`(`owner_user_id`, `revoked_at`),
    INDEX `idx_share_resource_revoked`(`resource_id`, `resource_type`, `revoked_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `public_links` (
    `id` VARCHAR(36) NOT NULL,
    `token` VARCHAR(64) NOT NULL,
    `resource_type` VARCHAR(50) NOT NULL,
    `resource_id` VARCHAR(36) NOT NULL,
    `owner_user_id` VARCHAR(36) NOT NULL,
    `perm_read` BOOLEAN NOT NULL DEFAULT true,
    `perm_write` BOOLEAN NOT NULL DEFAULT false,
    `perm_delete` BOOLEAN NOT NULL DEFAULT false,
    `perm_modify` BOOLEAN NOT NULL DEFAULT false,
    `expires_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `public_links_token_key`(`token`),
    INDEX `idx_link_owner_revoked`(`owner_user_id`, `revoked_at`),
    INDEX `idx_link_resource_revoked`(`resource_id`, `resource_type`, `revoked_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
