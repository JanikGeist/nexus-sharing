import { GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { randomBytes } from "crypto";
import type { PublicLink } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SharesService } from "../shares/shares.service";
import type { CreateLinkDto } from "./dto/create-link.dto";
import type { UpdateLinkDto } from "./dto/update-link.dto";
import type { ListLinksQueryDto } from "./dto/list-links-query.dto";

export interface LinkPage {
  items: PublicLink[];
  nextCursor: string | null;
}

@Injectable()
export class LinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shares: SharesService,
  ) {}

  /**
   * A link hands read (and optionally write and delete) to anyone holding it,
   * and nexus-files trusts the access token minted from it, so only the
   * resource's owner of record may create one. Anyone else gets a 404, as for a
   * resource that does not exist.
   */
  async create(ownerUserId: string, dto: CreateLinkDto): Promise<PublicLink> {
    const owner = await this.shares.ownerOfRecord(
      dto.resourceType,
      dto.resourceId,
    );
    if (owner === null || owner !== ownerUserId)
      throw new NotFoundException("Resource not found");

    const token = randomBytes(32).toString("base64url");
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    return this.prisma.publicLink.create({
      data: {
        token,
        resourceType: dto.resourceType,
        resourceId: dto.resourceId,
        ownerUserId,
        permRead: true,
        permWrite: dto.write ?? false,
        permDelete: dto.delete ?? false,
        permModify: dto.modify ?? false,
        notifyOnUpload: dto.notifyOnUpload ?? false,
        notifyOnDelete: dto.notifyOnDelete ?? true,
        notifyOnModify: dto.notifyOnModify ?? false,
        notifyChannels: JSON.stringify(dto.notifyChannels ?? []),
        notifyRateLimits: JSON.stringify(dto.notifyRateLimits ?? {}),
        message: dto.message ?? null,
        expiresAt,
      },
    });
  }

  async list(ownerUserId: string, query: ListLinksQueryDto): Promise<LinkPage> {
    const limit = query.limit ?? 50;

    const items = await this.prisma.publicLink.findMany({
      where: {
        ownerUserId,
        revokedAt: null,
        ...(query.resourceType ? { resourceType: query.resourceType } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
      },
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: { createdAt: "desc" },
    });

    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    const lastItem = page[page.length - 1];
    return {
      items: page,
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async get(ownerUserId: string, id: string): Promise<PublicLink> {
    return this.getOwnedLink(ownerUserId, id);
  }

  async update(
    ownerUserId: string,
    id: string,
    dto: UpdateLinkDto,
  ): Promise<PublicLink> {
    await this.getOwnedLink(ownerUserId, id);

    return this.prisma.publicLink.update({
      where: { id },
      data: {
        ...(dto.write !== undefined ? { permWrite: dto.write } : {}),
        ...(dto.delete !== undefined ? { permDelete: dto.delete } : {}),
        ...(dto.modify !== undefined ? { permModify: dto.modify } : {}),
        ...(dto.expiresAt !== undefined
          ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
          : {}),
        ...(dto.notifyOnUpload !== undefined
          ? { notifyOnUpload: dto.notifyOnUpload }
          : {}),
        ...(dto.notifyOnDelete !== undefined
          ? { notifyOnDelete: dto.notifyOnDelete }
          : {}),
        ...(dto.notifyOnModify !== undefined
          ? { notifyOnModify: dto.notifyOnModify }
          : {}),
        ...(dto.notifyChannels !== undefined
          ? { notifyChannels: JSON.stringify(dto.notifyChannels) }
          : {}),
        ...(dto.notifyRateLimits !== undefined
          ? { notifyRateLimits: JSON.stringify(dto.notifyRateLimits) }
          : {}),
        ...(dto.message !== undefined ? { message: dto.message || null } : {}),
      },
    });
  }

  async revoke(ownerUserId: string, id: string): Promise<void> {
    await this.getOwnedLink(ownerUserId, id);
    await this.prisma.publicLink.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  /** Deletes every link a deleted user created. Returns how many. */
  async removeAllForUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<number> {
    const { count } = await tx.publicLink.deleteMany({
      where: { ownerUserId: userId },
    });
    return count;
  }

  /** Revokes every active link to a resource that no longer exists. Returns how many. */
  async revokeAllForResource(
    tx: Prisma.TransactionClient,
    resourceType: string,
    resourceId: string,
  ): Promise<number> {
    const { count } = await tx.publicLink.updateMany({
      where: { resourceType, resourceId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count;
  }

  /**
   * Resolves a public link token.
   * Throws NotFoundException if the token does not exist or has been revoked.
   * Throws GoneException (HTTP 410) if the link has expired.
   */
  async resolve(token: string): Promise<PublicLink> {
    const link = await this.prisma.publicLink.findFirst({
      where: { token, revokedAt: null },
    });

    if (!link)
      throw new NotFoundException("Public link not found or has been revoked");

    if (link.expiresAt !== null && link.expiresAt < new Date()) {
      throw new GoneException("Public link has expired");
    }

    return link;
  }

  private async getOwnedLink(
    ownerUserId: string,
    id: string,
  ): Promise<PublicLink> {
    const link = await this.prisma.publicLink.findFirst({ where: { id } });
    if (!link || link.ownerUserId !== ownerUserId)
      throw new NotFoundException("Public link not found");
    return link;
  }
}
