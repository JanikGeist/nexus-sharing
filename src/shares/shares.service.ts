import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type Share } from "@prisma/client";
import { OutboxService } from "@nexusofconstructs/messaging";
import { PrismaService } from "../prisma/prisma.service";
import {
  isCollaborativeResourceType,
  isGroupResourceType,
} from "./resource-types";
import { ResourceOwnerService } from "./resource-owner.service";
import type { CreateShareDto } from "./dto/create-share.dto";
import type { UpdateShareDto } from "./dto/update-share.dto";
import type { ListSharesQueryDto } from "./dto/list-shares-query.dto";
import type { InternalGrantDto } from "./dto/internal-grant.dto";
import type { InternalUpdateGrantDto } from "./dto/internal-update-grant.dto";
import { UserResolverService } from "../user/user-resolver.service";

export type ParsedShare = Omit<Share, "notifyChannels" | "notifyRateLimits"> & {
  notifyChannels: string[];
  notifyRateLimits: Record<string, number | null>;
};

export interface SharePage {
  items: ParsedShare[];
  nextCursor: string | null;
}

/**
 * Minimal view of a share: who holds it and whether they can write. Everything
 * else on the row (notification prefs, expiry, the free-text message) is
 * withheld — membership listings never need it.
 */
export interface ShareMember {
  id: string;
  granteeUserId: string;
  granteeUsername: string;
  permWrite: boolean;
  /** Whether this member may invite others — how a caller renders "admin". */
  permGrant: boolean;
}

/** One resource's member count and first few members (SharesService.rosters). */
export interface ResourceRoster {
  resourceType: string;
  resourceId: string;
  /** Active shares on the resource; the owner, who holds none, is not counted. */
  memberCount: number;
  members: ShareMember[];
}

interface RosterRow {
  id: string;
  resource_type: string;
  resource_id: string;
  grantee_user_id: string;
  grantee_username: string;
  perm_write: number | boolean;
  perm_grant: number | boolean;
  member_count: bigint | number;
}

/** The columns a ShareMember is built from, and nothing else. */
const SHARE_MEMBER_SELECT = {
  id: true,
  granteeUserId: true,
  granteeUsername: true,
  permWrite: true,
  permGrant: true,
} as const;

/** Neither revoked nor expired. */
function isActive(share: {
  revokedAt: Date | null;
  expiresAt: Date | null;
}): boolean {
  return (
    share.revokedAt === null &&
    (share.expiresAt === null || share.expiresAt > new Date())
  );
}

function toShareMember(share: ShareMember): ShareMember {
  return {
    id: share.id,
    granteeUserId: share.granteeUserId,
    granteeUsername: share.granteeUsername,
    permWrite: share.permWrite,
    permGrant: share.permGrant,
  };
}

/**
 * One user's standing on one resource, for services that need to authorize a
 * single person rather than render a roster.
 */
/** One resource a user holds access to, with what that access allows. */
export interface GrantedResource {
  resourceType: string;
  resourceId: string;
  permWrite: boolean;
  permGrant: boolean;
}

/**
 * Payload of `sharing.share.granted` / `sharing.share.revoked`, published
 * whenever someone gains or loses access to a resource. Consumers (e.g.
 * nexus-realtime) react to membership changes without polling.
 */
export interface ShareEventData {
  shareId: string;
  resourceType: string;
  resourceId: string;
  ownerUserId: string;
  /** The grantee who gained or lost access. */
  userId: string;
}

export const SHARE_GRANTED = "sharing.share.granted";
export const SHARE_REVOKED = "sharing.share.revoked";

type ShareEventSource = Pick<
  Share,
  "id" | "resourceType" | "resourceId" | "ownerUserId" | "granteeUserId"
>;

const SHARE_EVENT_SELECT = {
  id: true,
  resourceType: true,
  resourceId: true,
  ownerUserId: true,
  granteeUserId: true,
} as const;

function shareEvent(share: ShareEventSource): ShareEventData {
  return {
    shareId: share.id,
    resourceType: share.resourceType,
    resourceId: share.resourceId,
    ownerUserId: share.ownerUserId,
    userId: share.granteeUserId,
  };
}

export interface MembershipCheck {
  member: boolean;
  owner: boolean;
  permWrite: boolean;
  permGrant: boolean;
}

@Injectable()
export class SharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly userResolver: UserResolverService,
    private readonly outbox: OutboxService,
    private readonly owners: ResourceOwnerService,
  ) {}

  /** Writes the share and its event in one transaction, so neither exists without the other. */
  private grant(
    write: (tx: Prisma.TransactionClient) => Promise<Share>,
  ): Promise<Share> {
    return this.prisma.$transaction(async (tx) => {
      const share = await write(tx);
      await this.outbox.enqueueEvent(SHARE_GRANTED, shareEvent(share), { tx });
      return share;
    });
  }

  private parseShare(share: Share): ParsedShare {
    let notifyChannels: string[] = [];
    let notifyRateLimits: Record<string, number | null> = {};
    try {
      const v = JSON.parse(share.notifyChannels);
      if (Array.isArray(v)) notifyChannels = v;
    } catch {
      /* keep default */
    }
    try {
      const v = JSON.parse(share.notifyRateLimits);
      if (v && typeof v === "object" && !Array.isArray(v)) notifyRateLimits = v;
    } catch {
      /* keep default */
    }
    return { ...share, notifyChannels, notifyRateLimits };
  }

  async create(actorUserId: string, dto: CreateShareDto): Promise<ParsedShare> {
    const grantee = await this.userResolver.resolveUsername(
      dto.granteeUsername,
    );

    if (grantee.id === actorUserId) {
      throw new BadRequestException("Cannot share a resource with yourself");
    }

    const ownerUserId = await this.resolveGrantOwner(
      actorUserId,
      dto.resourceType,
      dto.resourceId,
    );

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    return this.parseShare(
      await this.grant(async (tx) => {
        await this.assertNoActiveShare(
          tx,
          dto.resourceType,
          dto.resourceId,
          grantee.id,
        );
        return tx.share.upsert({
          where: {
            uq_share_resource_grantee: {
              resourceType: dto.resourceType,
              resourceId: dto.resourceId,
              granteeUserId: grantee.id,
            },
          },
          create: {
            resourceType: dto.resourceType,
            resourceId: dto.resourceId,
            ownerUserId,
            granteeUserId: grantee.id,
            granteeUsername: grantee.username,
            permRead: true,
            permWrite: dto.write ?? false,
            permDelete: dto.delete ?? false,
            permModify: dto.modify ?? false,
            permGrant: dto.grant ?? false,
            expiresAt,
            revokedAt: null,
            notifyOnUpload: dto.notifyOnUpload ?? false,
            notifyOnDelete: dto.notifyOnDelete ?? true,
            notifyOnModify: dto.notifyOnModify ?? false,
            notifyChannels: JSON.stringify(dto.notifyChannels ?? []),
            notifyRateLimits: JSON.stringify(dto.notifyRateLimits ?? {}),
            message: dto.message ?? null,
          },
          update: {
            ownerUserId,
            granteeUsername: grantee.username,
            permRead: true,
            permWrite: dto.write ?? false,
            permDelete: dto.delete ?? false,
            permModify: dto.modify ?? false,
            permGrant: dto.grant ?? false,
            expiresAt,
            revokedAt: null,
            notifyOnUpload: dto.notifyOnUpload ?? false,
            notifyOnDelete: dto.notifyOnDelete ?? true,
            notifyOnModify: dto.notifyOnModify ?? false,
            notifyChannels: JSON.stringify(dto.notifyChannels ?? []),
            notifyRateLimits: JSON.stringify(dto.notifyRateLimits ?? {}),
            message: dto.message ?? null,
          },
        });
      }),
    );
  }

  /**
   * Refuses to re-create a share that is still active.
   *
   * Creating used to be an upsert that overwrote whatever was there: anyone who
   * could create a share on a resource could silently rewrite another grantee's
   * permissions, expiry and notification settings, and for a group resource
   * that meant any member with permGrant. Changing a share is `update`, by its
   * administrator. A revoked or expired share is gone as far as anyone can see,
   * so creating one again starts it afresh (an invite after a kick).
   */
  private async assertNoActiveShare(
    tx: Prisma.TransactionClient,
    resourceType: string,
    resourceId: string,
    granteeUserId: string,
  ): Promise<void> {
    const existing = await tx.share.findUnique({
      where: {
        uq_share_resource_grantee: { resourceType, resourceId, granteeUserId },
      },
      select: { revokedAt: true, expiresAt: true },
    });
    const active =
      existing !== null &&
      existing.revokedAt === null &&
      (existing.expiresAt === null || existing.expiresAt > new Date());
    if (active) {
      throw new ConflictException(
        "Already shared with this person; edit the share instead",
      );
    }
  }

  async list(
    ownerUserId: string,
    query: ListSharesQueryDto,
  ): Promise<SharePage> {
    const limit = query.limit ?? 50;

    const items = await this.prisma.share.findMany({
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
      items: page.map((s) => this.parseShare(s)),
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async listGranted(
    granteeUserId: string,
    query: ListSharesQueryDto,
  ): Promise<SharePage> {
    const limit = query.limit ?? 50;
    const now = new Date();

    const items = await this.prisma.share.findMany({
      where: {
        granteeUserId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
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
      items: page.map((s) => this.parseShare(s)),
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async get(actorUserId: string, id: string): Promise<ParsedShare> {
    return this.parseShare(await this.getAdministrableShare(actorUserId, id));
  }

  async update(
    actorUserId: string,
    id: string,
    dto: UpdateShareDto,
  ): Promise<ParsedShare> {
    await this.getAdministrableShare(actorUserId, id);

    return this.parseShare(
      await this.prisma.share.update({
        where: { id },
        data: {
          ...(dto.write !== undefined ? { permWrite: dto.write } : {}),
          ...(dto.delete !== undefined ? { permDelete: dto.delete } : {}),
          ...(dto.modify !== undefined ? { permModify: dto.modify } : {}),
          ...(dto.grant !== undefined ? { permGrant: dto.grant } : {}),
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
          ...(dto.message !== undefined
            ? { message: dto.message || null }
            : {}),
        },
      }),
    );
  }

  async revoke(actorUserId: string, id: string): Promise<void> {
    const share = await this.prisma.share.findFirst({ where: { id } });
    if (!share) throw new NotFoundException("Share not found");

    // Leaving. Anyone may drop their own membership of a group resource — you
    // do not need the room owner's permission to walk out of a conversation.
    // Handled here rather than in getAdministrableShare because it must not
    // also make `update` self-serviceable: a member editing their own share
    // could otherwise grant themselves permGrant.
    const isLeaving =
      share.granteeUserId === actorUserId &&
      isGroupResourceType(share.resourceType);
    if (!isLeaving) await this.assertMayAdminister(actorUserId, share);

    if (share.revokedAt !== null) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.share.update({ where: { id }, data: { revokedAt: new Date() } });
      await this.outbox.enqueueEvent(SHARE_REVOKED, shareEvent(share), { tx });
    });
  }

  async findActiveShareForGrantee(
    granteeUserId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<Share | null> {
    const now = new Date();
    return this.prisma.share.findFirst({
      where: {
        granteeUserId,
        resourceType,
        resourceId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
  }

  /**
   * The active shares a user holds on any of these resources, in one query
   * (the batch form of findActiveShareForGrantee). At most one share per
   * resource exists for a grantee: the unique key.
   */
  async findActiveSharesForGrantee(
    granteeUserId: string,
    resources: { resourceType: string; resourceId: string }[],
  ): Promise<Share[]> {
    if (resources.length === 0) return [];
    const now = new Date();
    return this.prisma.share.findMany({
      where: {
        granteeUserId,
        revokedAt: null,
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          {
            OR: resources.map((r) => ({
              resourceType: r.resourceType,
              resourceId: r.resourceId,
            })),
          },
        ],
      },
    });
  }

  /** Owners of record for many resources, keyed `<type>:<id>`. */
  ownersOfRecord(
    resources: { resourceType: string; resourceId: string }[],
  ): Promise<Map<string, string>> {
    return this.owners.ownersOf(resources);
  }

  /**
   * The people a resource is shared with, as seen by someone who is themselves
   * part of it — no service token involved, the caller's own identity
   * authorises the read.
   *
   * Two guards, in order:
   *  1. The resource type must be collaborative (resource-types.ts). Grantees of
   *     a file have no business learning who else holds it.
   *  2. The caller must hold an active share on the resource, or own one of the
   *     shares on it (which is how a resource's owner qualifies).
   *
   * A resource with no shares returns an empty list rather than 403: there is
   * nothing to disclose, and 403-ing here would break the legitimate case of an
   * owner opening the roster before inviting anyone.
   *
   * Returns a deliberately minimal projection — never the notification
   * preferences, expiry, or the free-text message on a share.
   */
  async listMembersForGrantee(
    requestingUserId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<ShareMember[]> {
    if (!isCollaborativeResourceType(resourceType)) {
      throw new ForbiddenException(
        `Members of a "${resourceType}" share are not visible to each other`,
      );
    }

    const shares = await this.findActiveSharesForResource(
      resourceType,
      resourceId,
    );
    if (shares.length === 0) return [];

    // Only the registry says who owns it: a share's ownerUserId is whatever
    // its creator claimed before the registry existed.
    const isOwner =
      (await this.owners.ownerOf(resourceType, resourceId)) ===
      requestingUserId;
    const belongs =
      isOwner || shares.some((s) => s.granteeUserId === requestingUserId);
    if (!belongs) throw new NotFoundException("Resource not found");

    return shares.map((s) => toShareMember(s));
  }

  /**
   * Same underlying rows, for the ServiceTokenGuard-protected /internal/shares
   * route — used by services that must resolve a resource's membership with no
   * user in the request at all (notification fan-out triggered by any member,
   * and revoking a resource's shares when it is deleted).
   *
   * Same minimal projection as the user-facing path: callers only need to know
   * who the members are, never their notification settings or share message.
   */
  async listByResource(
    resourceType: string,
    resourceId: string,
  ): Promise<ShareMember[]> {
    const shares = await this.findActiveSharesForResource(
      resourceType,
      resourceId,
    );
    return shares.map((s) => toShareMember(s));
  }

  /**
   * Whether one user may act on one resource, in a single row rather than the
   * whole roster.
   *
   * Separate from listByResource because the caller is a hot path: nexus-realtime
   * authorizes a topic subscription and every message send with this, where
   * fetching and scanning a 500-row guest list would be wasteful. The resource's
   * owner counts as a member without holding a share of their own — they never
   * appear in their own grantee list.
   */
  async checkMembership(
    resourceType: string,
    resourceId: string,
    userId: string,
  ): Promise<MembershipCheck> {
    // The registry first, and on its own: an owner holds no share, so for a
    // resource nobody has been invited to yet this is the only thing that can
    // say its creator belongs to it.
    const registered = await this.owners.ownerOf(resourceType, resourceId);
    if (registered === userId) {
      return { member: true, owner: true, permWrite: true, permGrant: true };
    }

    // Ownership is never inferred from shares: before the registry existed a
    // share's ownerUserId was whatever its creator claimed (TKT-116).
    //
    // The second probe is one row by the (type, id, grantee) unique key, never
    // the roster: the free-text message and everything else on the row stay
    // unread, and the cost does not grow with the guest list.
    const share = await this.prisma.share.findUnique({
      where: {
        uq_share_resource_grantee: {
          resourceType,
          resourceId,
          granteeUserId: userId,
        },
      },
      select: {
        permWrite: true,
        permGrant: true,
        revokedAt: true,
        expiresAt: true,
      },
    });
    if (!share || !isActive(share)) {
      return {
        member: false,
        owner: false,
        permWrite: false,
        permGrant: false,
      };
    }

    return {
      member: true,
      owner: false,
      permWrite: share.permWrite,
      permGrant: share.permGrant,
    };
  }

  /**
   * Member counts and the first few members of many resources at once, for a
   * caller rendering a list (nexus-realtime's room list facepile).
   *
   * One query for all of them instead of a roster call per resource. Same
   * minimal projection as listByResource, newest share first like it, and an
   * owner is never in it: they hold no share.
   */
  async rosters(
    resources: { resourceType: string; resourceId: string }[],
    firstMembers: number,
  ): Promise<ResourceRoster[]> {
    const unique = new Map(
      resources.map((r) => [`${r.resourceType}:${r.resourceId}`, r]),
    );
    if (unique.size === 0) return [];

    const pairs = Prisma.join(
      [...unique.values()].map(
        (r) => Prisma.sql`(${r.resourceType}, ${r.resourceId})`,
      ),
    );
    const now = new Date();
    const rows = await this.prisma.$queryRaw<RosterRow[]>`
      SELECT id, resource_type, resource_id, grantee_user_id, grantee_username,
             perm_write, perm_grant, member_count
      FROM (
        SELECT id, resource_type, resource_id, grantee_user_id, grantee_username,
               perm_write, perm_grant,
               ROW_NUMBER() OVER (
                 PARTITION BY resource_type, resource_id
                 ORDER BY created_at DESC, id DESC
               ) AS rn,
               COUNT(*) OVER (PARTITION BY resource_type, resource_id) AS member_count
        FROM shares
        WHERE (resource_type, resource_id) IN (${pairs})
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > ${now})
      ) ranked
      WHERE rn <= ${firstMembers}
      ORDER BY resource_type, resource_id, rn`;

    const byResource = new Map<string, ResourceRoster>(
      [...unique.entries()].map(([key, r]) => [
        key,
        {
          resourceType: r.resourceType,
          resourceId: r.resourceId,
          memberCount: 0,
          members: [],
        },
      ]),
    );
    for (const row of rows) {
      const roster = byResource.get(`${row.resource_type}:${row.resource_id}`);
      if (!roster) continue;
      roster.memberCount = Number(row.member_count);
      roster.members.push({
        id: row.id,
        granteeUserId: row.grantee_user_id,
        granteeUsername: row.grantee_username,
        permWrite: Boolean(row.perm_write),
        permGrant: Boolean(row.perm_grant),
      });
    }
    return [...byResource.values()];
  }

  /**
   * Grants access on behalf of a service that has already authorised it.
   *
   * Deliberately not `create`: that infers the owner from the caller, which is
   * right for a person asserting they own a file and wrong here. A chat room's
   * owner is known to nexus-realtime and unknowable to this service, so it is
   * passed in — otherwise whoever granted first would become the owner of
   * record for a room they may have had nothing to do with.
   *
   * The calling service is trusted to have checked that the acting user may
   * grant at all; ServiceTokenGuard plus ALLOWED_CALLERS is what makes that
   * trustworthy.
   */
  async grantForService(dto: InternalGrantDto): Promise<ParsedShare> {
    const grantee = dto.granteeUserId
      ? { id: dto.granteeUserId, username: dto.granteeUsername ?? "" }
      : await this.userResolver.resolveUsername(dto.granteeUsername ?? "");

    if (grantee.id === dto.ownerUserId) {
      throw new BadRequestException("The resource owner already has access");
    }

    const permissions = {
      permRead: true,
      permWrite: dto.write ?? true,
      permGrant: dto.grant ?? false,
      permDelete: false,
      permModify: false,
    };

    return this.parseShare(
      await this.grant(async (tx) => {
        await this.assertNoActiveShare(
          tx,
          dto.resourceType,
          dto.resourceId,
          grantee.id,
        );
        return tx.share.upsert({
          where: {
            uq_share_resource_grantee: {
              resourceType: dto.resourceType,
              resourceId: dto.resourceId,
              granteeUserId: grantee.id,
            },
          },
          create: {
            resourceType: dto.resourceType,
            resourceId: dto.resourceId,
            ownerUserId: dto.ownerUserId,
            granteeUserId: grantee.id,
            granteeUsername: grantee.username,
            ...permissions,
            revokedAt: null,
          },
          // Re-granting someone previously removed clears revokedAt, so an invite
          // after a kick works rather than silently doing nothing.
          update: {
            ownerUserId: dto.ownerUserId,
            ...(grantee.username ? { granteeUsername: grantee.username } : {}),
            ...permissions,
            revokedAt: null,
          },
        });
      }),
    );
  }

  /**
   * Revokes one grantee's access, for a service that has authorised it.
   *
   * Idempotent: revoking someone who is already gone is not an error, because
   * the caller's intent — that this person no longer has access — is satisfied
   * either way.
   */
  /**
   * Changes an existing member's write and grant flags, for a service that has
   * authorised it (nexus-realtime's "can invite" toggle). The grant refuses an
   * active share, so this is the one way a service edits one; a member who is
   * not active is a 404 rather than a silent new membership.
   */
  async updateForService(dto: InternalUpdateGrantDto): Promise<ParsedShare> {
    const active = await this.findActiveShareForGrantee(
      dto.granteeUserId,
      dto.resourceType,
      dto.resourceId,
    );
    if (!active) throw new NotFoundException("Share not found");
    return this.parseShare(
      await this.prisma.share.update({
        where: { id: active.id },
        data: {
          ...(dto.write !== undefined ? { permWrite: dto.write } : {}),
          ...(dto.grant !== undefined ? { permGrant: dto.grant } : {}),
        },
      }),
    );
  }

  async revokeForService(
    resourceType: string,
    resourceId: string,
    granteeUserId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const active = await tx.share.findFirst({
        where: { resourceType, resourceId, granteeUserId, revokedAt: null },
      });
      if (!active) return;
      await tx.share.update({
        where: { id: active.id },
        data: { revokedAt: new Date() },
      });
      await this.outbox.enqueueEvent(SHARE_REVOKED, shareEvent(active), { tx });
    });
  }

  /**
   * Revokes every active share on a resource that no longer exists (e.g. a file
   * nexus-files hard-deleted), announcing each one like any other revocation.
   * Idempotent: a second call finds nothing active. Returns how many ended.
   */
  async revokeAllForResource(
    tx: Prisma.TransactionClient,
    resourceType: string,
    resourceId: string,
  ): Promise<number> {
    const active = await tx.share.findMany({
      where: { resourceType, resourceId, revokedAt: null },
      select: SHARE_EVENT_SELECT,
    });
    if (active.length === 0) return 0;
    await tx.share.updateMany({
      where: { id: { in: active.map((s) => s.id) } },
      data: { revokedAt: new Date() },
    });
    for (const share of active) {
      await this.outbox.enqueueEvent(SHARE_REVOKED, shareEvent(share), { tx });
    }
    return active.length;
  }

  /**
   * Ends every active share on a resource its owning service is deleting, in
   * one transaction and one call, announced like any other revocation.
   * Idempotent. Returns how many ended.
   */
  revokeAllForService(
    resourceType: string,
    resourceId: string,
  ): Promise<number> {
    return this.prisma.$transaction((tx) =>
      this.revokeAllForResource(tx, resourceType, resourceId),
    );
  }

  /**
   * Removes every share a deleted user owned or held. Active ones are announced
   * as revoked first, so consumers (e.g. open realtime streams) react as they
   * would to any revocation; then the rows are deleted, so nothing keyed by the
   * user remains. Idempotent. Returns how many rows were deleted.
   */
  async removeAllForUser(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<number> {
    const involving = {
      OR: [{ ownerUserId: userId }, { granteeUserId: userId }],
    };
    const active = await tx.share.findMany({
      where: { ...involving, revokedAt: null },
    });
    for (const share of active) {
      await this.outbox.enqueueEvent(SHARE_REVOKED, shareEvent(share), { tx });
    }
    const { count } = await tx.share.deleteMany({ where: involving });
    return count;
  }

  /**
   * Every resource this user currently holds a share on.
   *
   * The inverse direction of listByResource, and the one a caller needs to build
   * "your rooms" without mirroring shares into its own database. Owned resources
   * are not included — an owner holds no share of their own, so callers that
   * care must union this with whatever they consider ownership.
   */
  async listGrantedTo(
    userId: string,
    resourceType?: string,
  ): Promise<GrantedResource[]> {
    const now = new Date();
    const shares = await this.prisma.share.findMany({
      where: {
        granteeUserId: userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        ...(resourceType ? { resourceType } : {}),
      },
      select: {
        resourceType: true,
        resourceId: true,
        permWrite: true,
        permGrant: true,
      },
      take: 500,
      orderBy: { createdAt: "desc" },
    });

    return shares.map((s) => ({
      resourceType: s.resourceType,
      resourceId: s.resourceId,
      permWrite: s.permWrite,
      permGrant: s.permGrant,
    }));
  }

  /**
   * Active (not revoked, not expired) shares on one resource, regardless of
   * owner. Capped rather than paginated: callers only ever ask about a single
   * resource, and a resource's guest list is small.
   */
  private async findActiveSharesForResource(
    resourceType: string,
    resourceId: string,
  ): Promise<ShareMember[]> {
    const now = new Date();
    return this.prisma.share.findMany({
      where: {
        resourceType,
        resourceId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: SHARE_MEMBER_SELECT,
      take: 500,
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * The share, if this actor is allowed to administer it.
   *
   * For file, folder and trip this is the owner-only rule that has always
   * applied. Group resources additionally admit a member holding permGrant,
   * which is what makes "any participant can manage the roster" possible
   * without handing that power to grantees of a shared document.
   */
  private async getAdministrableShare(
    actorUserId: string,
    id: string,
  ): Promise<Share> {
    const share = await this.prisma.share.findFirst({ where: { id } });
    if (!share) throw new NotFoundException("Share not found");
    await this.assertMayAdminister(actorUserId, share);
    return share;
  }

  /**
   * The actor's own active share on the same resource, or null. Only looked up
   * for group resources — every other type decides on ownership alone, and a
   * query per authorization check would be pure cost there.
   */
  private async actorShareFor(
    actorUserId: string,
    share: Share,
  ): Promise<Share | null> {
    if (!isGroupResourceType(share.resourceType)) return null;
    return this.findActiveShareForGrantee(
      actorUserId,
      share.resourceType,
      share.resourceId,
    );
  }

  /**
   * Who owns a resource, according to the registry, or null if nobody has
   * registered it.
   *
   * The registry is the only source. Until TKT-116 an unregistered resource
   * fell back to the owner stamped on its shares, for resources that predated
   * the registry; every owning service has since backfilled (0 disagreements
   * in the 2026-10 audit), and that stamp is exactly what a forged share set.
   */
  ownerOfRecord(
    resourceType: string,
    resourceId: string,
  ): Promise<string | null> {
    return this.owners.ownerOf(resourceType, resourceId);
  }

  /**
   * Whether this actor may see, edit or revoke someone else's share.
   *
   * Resolved against the owner of record rather than `share.ownerUserId`, which
   * before the registry existed was whatever the share's creator claimed. A
   * forged row named its forger as owner and so let them administer the roster
   * of a resource they had nothing to do with. Anyone else gets the same 404 as
   * for a share that does not exist, so share ids can't be probed.
   */
  private async assertMayAdminister(
    actorUserId: string,
    share: Share,
  ): Promise<void> {
    const owner = await this.ownerOfRecord(
      share.resourceType,
      share.resourceId,
    );
    if (owner === actorUserId) return;
    if (isGroupResourceType(share.resourceType)) {
      const actorShare = await this.actorShareFor(actorUserId, share);
      if (actorShare?.permGrant) return;
    }
    throw new NotFoundException("Share not found");
  }

  /**
   * Which user id a newly created share should be stamped with, and whether
   * this actor may create it at all.
   *
   * This used to return the actor verbatim for file, folder and trip, on the
   * theory that the claim was enforced downstream when the access token was
   * redeemed. It was not: nexus-files reads the token's ownerUserId only to
   * decide who to notify, and nexus-vacations ignores it entirely. So anyone
   * could name themselves owner of anyone else's resource and hand a chosen
   * third party read, write and delete on it.
   *
   * Now every type resolves the same way, against the registry and no network
   * call — a sharing service that has to know every resource-owning service in
   * code is not a sharing service, so ownership is pushed in, never fetched
   * out, by the service that creates the resource over a delegation-guarded
   * route.
   *
   * If the registry can't vouch for the resource, nobody may claim it. Someone
   * who is neither its owner nor a member gets a 404, as if it did not exist;
   * a member without permGrant may see it and gets a 403. An invite made by a
   * permGrant member is still stamped with the resource's real owner, so the
   * roster keeps exactly one administrator of record no matter who did the
   * inviting.
   */
  private async resolveGrantOwner(
    actorUserId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<string> {
    const owner = await this.ownerOfRecord(resourceType, resourceId);
    if (owner === actorUserId) return owner;

    // This is where the code used to `return actorUserId`.
    const actorShare = owner
      ? (await this.findActiveSharesForResource(resourceType, resourceId)).find(
          (s) => s.granteeUserId === actorUserId,
        )
      : undefined;
    if (!owner || !actorShare)
      throw new NotFoundException("Resource not found");
    if (isGroupResourceType(resourceType) && actorShare.permGrant) return owner;
    throw new ForbiddenException("You may not add members to this resource");
  }
}
