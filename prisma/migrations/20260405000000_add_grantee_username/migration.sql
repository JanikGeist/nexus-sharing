-- AlterTable: add grantee_username to shares
ALTER TABLE `shares` ADD COLUMN `grantee_username` VARCHAR(150) NOT NULL DEFAULT '';
