import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";
import { AuthzModule } from "@nexusofconstructs/authz";
import {
  MessagingModule,
  prismaIdempotencyStore,
  prismaOutboxStore,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";
import { SharesModule } from "./shares/shares.module";
import { LinksModule } from "./links/links.module";
import { AccessModule } from "./access/access.module";
import { CleanupModule } from "./cleanup/cleanup.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthzModule.forRoot({ serviceName: "nexus-sharing", callsServices: true }),
    MessagingModule.forRoot({
      serviceName: "sharing",
      outbox: {
        inject: [PrismaService],
        useFactory: (prisma: PrismaService) =>
          prismaOutboxStore<Prisma.TransactionClient>(prisma),
      },
      idempotency: {
        inject: [PrismaService],
        useFactory: (prisma: PrismaService) =>
          prismaIdempotencyStore<Prisma.TransactionClient>(prisma),
      },
    }),
    SharesModule,
    LinksModule,
    AccessModule,
    CleanupModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
