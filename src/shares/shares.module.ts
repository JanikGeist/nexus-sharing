import { Module } from "@nestjs/common";
import { UserModule } from "../user/user.module";
import { SharesService } from "./shares.service";
import { SharesController } from "./shares.controller";
import { InternalSharesController } from "./internal-shares.controller";
import { InternalResourcesController } from "./internal-resources.controller";
import { ResourceOwnerService } from "./resource-owner.service";

@Module({
  imports: [UserModule],
  providers: [SharesService, ResourceOwnerService],
  controllers: [
    SharesController,
    InternalSharesController,
    InternalResourcesController,
  ],
  exports: [SharesService, ResourceOwnerService],
})
export class SharesModule {}
