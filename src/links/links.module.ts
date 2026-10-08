import { Module } from "@nestjs/common";
import { SharesModule } from "../shares/shares.module";
import { LinksService } from "./links.service";
import { LinksController } from "./links.controller";
import { PublicLinksController } from "./public-links.controller";

@Module({
  imports: [SharesModule],
  providers: [LinksService],
  controllers: [LinksController, PublicLinksController],
  exports: [LinksService],
})
export class LinksModule {}
