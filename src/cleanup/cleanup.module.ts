import { Module } from '@nestjs/common';
import { SharesModule } from '../shares/shares.module';
import { LinksModule } from '../links/links.module';
import { FileCleanupConsumer } from './file-cleanup.consumer';
import { UserCleanupConsumer } from './user-cleanup.consumer';

/** Consumers that tidy up after resources and users other services have deleted. */
@Module({
  imports: [SharesModule, LinksModule],
  providers: [FileCleanupConsumer, UserCleanupConsumer],
})
export class CleanupModule {}
