import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { AuthzModule } from './authz/authz.module';
import { SharesModule } from './shares/shares.module';
import { LinksModule } from './links/links.module';
import { AccessModule } from './access/access.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [PrismaModule, AuthzModule, SharesModule, LinksModule, AccessModule],
  controllers: [HealthController],
})
export class AppModule {}
