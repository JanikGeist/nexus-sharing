import { Module } from '@nestjs/common';
import { SharesModule } from '../shares/shares.module';
import { LinksModule } from '../links/links.module';
import { AccessService } from './access.service';
import { AccessController } from './access.controller';

@Module({
  imports: [SharesModule, LinksModule],
  providers: [AccessService],
  controllers: [AccessController],
})
export class AccessModule {}
