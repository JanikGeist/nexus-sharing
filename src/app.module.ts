import { Module } from "@nestjs/common";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";
import { AuthzModule } from "@janikgeist/nexus-authz";
import {
  MessagingModule,
  prismaIdempotencyStore,
  prismaOutboxStore,
} from "@janikgeist/nexus-messaging";
import type { Prisma } from "@prisma/client";
import { SharesModule } from "./shares/shares.module";
import { LinksModule } from "./links/links.module";
import { AccessModule } from "./access/access.module";
import { CleanupModule } from "./cleanup/cleanup.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    PrismaModule,
    AuthzModule.forRoot({ serviceName: "nexus-sharing", callsServices: true }),
    MessagingModule.forRoot({
      serviceName: "sharing",
      outbox: {
        inject: [PrismaService],
        useFactory: (prisma: PrismaService) =>
          prismaOutboxStore<Prisma.TransactionClient>(
            (tx) => (tx ?? prisma).outboxMessage,
          ),
      },
      idempotency: {
        inject: [PrismaService],
        useFactory: (prisma: PrismaService) =>
          prismaIdempotencyStore(() => prisma.processedMessage),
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
