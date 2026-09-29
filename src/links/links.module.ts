import { Module } from '@nestjs/common';
import { LinksService } from './links.service';
import { LinksController } from './links.controller';
import { PublicLinksController } from './public-links.controller';

@Module({
  providers: [LinksService],
  controllers: [LinksController, PublicLinksController],
  exports: [LinksService],
})
export class LinksModule {}
