import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  EVENTS_EXCHANGE,
  MessageConsumers,
  PoisonMessageError,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";
import { SharesService } from "../shares/shares.service";
import { LinksService } from "../links/links.service";
import { ResourceOwnerService } from "../shares/resource-owner.service";

/** Published by nexus-user after an admin deleted a user. */
export const USER_DELETED = "user.user.deleted";

export interface UserDeleted {
  /** The deleted user's Keycloak sub. */
  userId: string;
}

/**
 * Removes a deleted user's shares (owned and held), public links and owner of
 * record entries. The
 * resources themselves belong to the owning services, which clean up after
 * the same event.
 */
@Injectable()
export class UserCleanupConsumer implements OnModuleInit {
  private readonly logger = new Logger(UserCleanupConsumer.name);

  constructor(
    private readonly consumers: MessageConsumers,
    private readonly shares: SharesService,
    private readonly links: LinksService,
    private readonly owners: ResourceOwnerService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.consumers.register<UserDeleted, Prisma.TransactionClient>({
      purpose: "user-cleanup",
      bindings: [{ exchange: EVENTS_EXCHANGE, routingKey: USER_DELETED }],
      validate: toUserDeleted,
      handle: async ({ data, tx }) => {
        const shares = await this.shares.removeAllForUser(tx, data.userId);
        const links = await this.links.removeAllForUser(tx, data.userId);
        const owned = await this.owners.removeAllForUser(tx, data.userId);
        this.logger.log(
          `user ${data.userId} deleted: removed ${shares} share(s), ${links} link(s), ${owned} owner record(s)`,
        );
      },
    });
  }
}

export function toUserDeleted(data: unknown): UserDeleted {
  const userId = (data as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || userId === "") {
    throw new PoisonMessageError("user.user.deleted without a userId");
  }
  return { userId };
}
