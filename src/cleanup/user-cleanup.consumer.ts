import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  EVENTS_EXCHANGE,
  MessageConsumers,
  PoisonMessageError,
} from "@janikgeist/nexus-messaging";
import { SharesService } from "../shares/shares.service";
import { LinksService } from "../links/links.service";

/** Published by nexus-user after an admin deleted a user. */
export const USER_DELETED = "user.user.deleted";

export interface UserDeleted {
  /** The deleted user's Keycloak sub. */
  userId: string;
}

/**
 * Removes a deleted user's shares (owned and held) and public links. The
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
  ) {}

  async onModuleInit(): Promise<void> {
    await this.consumers.register<UserDeleted>({
      purpose: "user-cleanup",
      bindings: [{ exchange: EVENTS_EXCHANGE, routingKey: USER_DELETED }],
      validate: toUserDeleted,
      handle: async ({ data }) => {
        const shares = await this.shares.removeAllForUser(data.userId);
        const links = await this.links.removeAllForUser(data.userId);
        this.logger.log(
          `user ${data.userId} deleted: removed ${shares} share(s), ${links} link(s)`,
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
