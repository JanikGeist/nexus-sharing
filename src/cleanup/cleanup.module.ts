import { Module } from '@nestjs/common';
import { SharesModule } from '../shares/shares.module';
import { LinksModule } from '../links/links.module';
import { FileCleanupConsumer } from './file-cleanup.consumer';

/** Consumers that tidy up after resources other services have deleted. */
@Module({
  imports: [SharesModule, LinksModule],
  providers: [FileCleanupConsumer],
})
export class CleanupModule {}
