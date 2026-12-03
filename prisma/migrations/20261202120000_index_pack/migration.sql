-- Share and link lists filter on owner or grantee with revoked_at IS NULL and
-- sort by created_at DESC: with created_at in the index they are read in index
-- order (backwards) instead of being sorted. Each new index replaces the one it
-- extends, in one ALTER per table: secondary index changes run in place
-- without blocking reads or writes.
ALTER TABLE `shares`
    ADD INDEX `idx_share_grantee_revoked_created`(`grantee_user_id`, `revoked_at`, `created_at`),
    ADD INDEX `idx_share_owner_revoked_created`(`owner_user_id`, `revoked_at`, `created_at`),
    DROP INDEX `idx_share_grantee_revoked`,
    DROP INDEX `idx_share_owner_revoked`;

ALTER TABLE `public_links`
    ADD INDEX `idx_link_owner_revoked_created`(`owner_user_id`, `revoked_at`, `created_at`),
    DROP INDEX `idx_link_owner_revoked`;
