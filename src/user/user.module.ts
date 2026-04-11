import { Module } from '@nestjs/common';
import { UserResolverService } from './user-resolver.service';

@Module({
  providers: [UserResolverService],
  exports: [UserResolverService],
})
export class UserModule {}
