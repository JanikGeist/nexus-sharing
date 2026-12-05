import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import {
  EVENTS_EXCHANGE,
  MessageConsumers,
  PoisonMessageError,
  type MessageEnvelope,
} from "@nexusofconstructs/messaging";
import type { Prisma } from "@prisma/client";
import { SharesService } from "../shares/shares.service";
import { LinksService } from "../links/links.service";

/** Published by nexus-files once a file's or folder's hard delete has run. */
export const FILE_DELETED = "files.file.deleted";
export const FOLDER_DELETED = "files.folder.deleted";

export interface DeletedResource {
  resourceType: "file" | "folder";
  resourceId: string;
}

/**
 * Ends every share and public link on a file or folder nexus-files has deleted
 * for good, so no link points at something that is gone.
 */
@Injectable()
export class FileCleanupConsumer implements OnModuleInit {
  private readonly logger = new Logger(FileCleanupConsumer.name);

  constructor(
    private readonly consumers: MessageConsumers,
    private readonly shares: SharesService,
    private readonly links: LinksService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.consumers.register<DeletedResource, Prisma.TransactionClient>({
      purpose: "file-cleanup",
      bindings: [
        { exchange: EVENTS_EXCHANGE, routingKey: FILE_DELETED },
        { exchange: EVENTS_EXCHANGE, routingKey: FOLDER_DELETED },
      ],
      validate: toDeletedResource,
      handle: async ({ data, tx }) => {
        const shares = await this.shares.revokeAllForResource(
          tx,
          data.resourceType,
          data.resourceId,
        );
        const links = await this.links.revokeAllForResource(
          tx,
          data.resourceType,
          data.resourceId,
        );
        if (shares + links > 0) {
          this.logger.log(
            `${data.resourceType} ${data.resourceId} deleted: revoked ${shares} share(s), ${links} link(s)`,
          );
        }
      },
    });
  }
}

export function toDeletedResource(
  data: unknown,
  envelope: MessageEnvelope,
): DeletedResource {
  const d = (data ?? {}) as Record<string, unknown>;
  const resourceType = envelope.type === FOLDER_DELETED ? "folder" : "file";
  const resourceId = resourceType === "folder" ? d["folderId"] : d["fileId"];
  if (typeof resourceId !== "string" || resourceId === "") {
    throw new PoisonMessageError(
      `${envelope.type} without a ${resourceType} id`,
    );
  }
  return { resourceType, resourceId };
}
