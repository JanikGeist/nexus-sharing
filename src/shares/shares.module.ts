import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module';
import { UserModule } from '../user/user.module';
import { SharesService } from './shares.service';
import { SharesController } from './shares.controller';

@Module({
  imports: [AuthzModule, UserModule],
  providers: [SharesService],
  controllers: [SharesController],
  exports: [SharesService],
})
export class SharesModule {}
