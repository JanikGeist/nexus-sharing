import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module';
import { LinksService } from './links.service';
import { LinksController } from './links.controller';
import { PublicLinksController } from './public-links.controller';

@Module({
  imports: [AuthzModule],
  providers: [LinksService],
  controllers: [LinksController, PublicLinksController],
  exports: [LinksService],
})
export class LinksModule {}
