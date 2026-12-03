import { Module } from "@nestjs/common";
import { SharesModule } from "../shares/shares.module";
import { LinksModule } from "../links/links.module";
import { FileCleanupConsumer } from "./file-cleanup.consumer";
import { UserCleanupConsumer } from "./user-cleanup.consumer";
import { RetentionService } from "./retention.service";

/**
 * Consumers that tidy up after resources and users other services have
 * deleted, and the daily purge of shares and links that ended long ago.
 */
@Module({
  imports: [SharesModule, LinksModule],
  providers: [FileCleanupConsumer, UserCleanupConsumer, RetentionService],
})
export class CleanupModule {}
