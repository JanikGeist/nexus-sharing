import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module';
import { UserModule } from '../user/user.module';
import { SharesService } from './shares.service';
import { SharesController } from './shares.controller';
import { InternalSharesController } from './internal-shares.controller';

@Module({
  imports: [AuthzModule, UserModule],
  providers: [SharesService],
  controllers: [SharesController, InternalSharesController],
  exports: [SharesService],
})
export class SharesModule {}
