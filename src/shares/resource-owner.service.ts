import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/**
 * The owner of record for a resource in another service.
 *
 * Deliberately write-only from this service's point of view: it never asks
 * anyone who owns anything, because a sharing service that has to know every
 * resource-owning service in code is not a sharing service. The owning service
 * pushes the fact in when it creates the resource and removes it when the
 * resource is gone.
 */
@Injectable()
export class ResourceOwnerService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records ownership, overwriting whatever was there.
   *
   * Idempotent, so the owning service may re-assert freely — on a retry after a
   * failed call, or from a backfill over resources that predate the registry.
   */
  async set(
    resourceType: string,
    resourceId: string,
    ownerUserId: string,
  ): Promise<void> {
    await this.prisma.resourceOwner.upsert({
      where: { resourceType_resourceId: { resourceType, resourceId } },
      create: { resourceType, resourceId, ownerUserId },
      update: { ownerUserId },
    });
  }

  /**
   * Forgets ownership of a resource that no longer exists.
   *
   * deleteMany rather than delete: a row that is already absent is the state the
   * caller wanted, not a P2025 to handle. Deleting the resource is best-effort
   * in every caller, so this has to be safe to call twice.
   */
  async clear(resourceType: string, resourceId: string): Promise<void> {
    await this.prisma.resourceOwner.deleteMany({
      where: { resourceType, resourceId },
    });
  }

  /** Forgets every resource a deleted user owned; returns how many. */
  async removeAllForUser(
    tx: Prisma.TransactionClient,
    ownerUserId: string,
  ): Promise<number> {
    const { count } = await tx.resourceOwner.deleteMany({
      where: { ownerUserId },
    });
    return count;
  }

  async ownerOf(
    resourceType: string,
    resourceId: string,
  ): Promise<string | null> {
    const row = await this.prisma.resourceOwner.findUnique({
      where: { resourceType_resourceId: { resourceType, resourceId } },
      select: { ownerUserId: true },
    });
    return row?.ownerUserId ?? null;
  }

  /** Owners of many resources in one query, keyed `<type>:<id>`. */
  async ownersOf(
    resources: { resourceType: string; resourceId: string }[],
  ): Promise<Map<string, string>> {
    if (resources.length === 0) return new Map();
    const rows = await this.prisma.resourceOwner.findMany({
      where: {
        OR: resources.map((r) => ({
          resourceType: r.resourceType,
          resourceId: r.resourceId,
        })),
      },
      select: { resourceType: true, resourceId: true, ownerUserId: true },
    });
    return new Map(
      rows.map((r) => [`${r.resourceType}:${r.resourceId}`, r.ownerUserId]),
    );
  }
}
