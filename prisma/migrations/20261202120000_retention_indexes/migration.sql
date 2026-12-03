-- Let the daily purge find revoked or expired shares and links without
-- scanning the tables.
CREATE INDEX `idx_share_revoked` ON `shares`(`revoked_at`);
CREATE INDEX `idx_share_expires` ON `shares`(`expires_at`);
CREATE INDEX `idx_link_revoked` ON `public_links`(`revoked_at`);
CREATE INDEX `idx_link_expires` ON `public_links`(`expires_at`);
