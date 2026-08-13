import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Share } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateShareDto } from './dto/create-share.dto';
import type { UpdateShareDto } from './dto/update-share.dto';
import type { ListSharesQueryDto } from './dto/list-shares-query.dto';
import { UserResolverService } from '../user/user-resolver.service';

export type ParsedShare = Omit<Share, 'notifyChannels' | 'notifyRateLimits'> & {
  notifyChannels: string[];
  notifyRateLimits: Record<string, number | null>;
};

export interface SharePage {
  items: ParsedShare[];
  nextCursor: string | null;
}

@Injectable()
export class SharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly userResolver: UserResolverService,
  ) {}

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
      if (v && typeof v === 'object' && !Array.isArray(v)) notifyRateLimits = v;
    } catch {
      /* keep default */
    }
    return { ...share, notifyChannels, notifyRateLimits };
  }

  async create(ownerUserId: string, dto: CreateShareDto): Promise<ParsedShare> {
    const grantee = await this.userResolver.resolveUsername(dto.granteeUsername);

    if (grantee.id === ownerUserId) {
      throw new BadRequestException('Cannot share a resource with yourself');
    }

    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    return this.parseShare(
      await this.prisma.share.upsert({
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
          expiresAt,
          revokedAt: null,
          notifyOnUpload: dto.notifyOnUpload ?? false,
          notifyOnDelete: dto.notifyOnDelete ?? true,
          notifyOnModify: dto.notifyOnModify ?? false,
          notifyChannels: JSON.stringify(dto.notifyChannels ?? []),
          notifyRateLimits: JSON.stringify(dto.notifyRateLimits ?? {}),
          message: dto.message ?? null,
        },
      }),
    );
  }

  async list(ownerUserId: string, query: ListSharesQueryDto): Promise<SharePage> {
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
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    const lastItem = page[page.length - 1];
    return {
      items: page.map((s) => this.parseShare(s)),
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async listGranted(granteeUserId: string, query: ListSharesQueryDto): Promise<SharePage> {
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
      orderBy: { createdAt: 'desc' },
    });

    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    const lastItem = page[page.length - 1];
    return {
      items: page.map((s) => this.parseShare(s)),
      nextCursor: hasMore && lastItem ? lastItem.id : null,
    };
  }

  async get(ownerUserId: string, id: string): Promise<ParsedShare> {
    return this.parseShare(await this.getOwnedShare(ownerUserId, id));
  }

  async update(ownerUserId: string, id: string, dto: UpdateShareDto): Promise<ParsedShare> {
    await this.getOwnedShare(ownerUserId, id);

    return this.parseShare(
      await this.prisma.share.update({
        where: { id },
        data: {
          ...(dto.write !== undefined ? { permWrite: dto.write } : {}),
          ...(dto.delete !== undefined ? { permDelete: dto.delete } : {}),
          ...(dto.modify !== undefined ? { permModify: dto.modify } : {}),
          ...(dto.expiresAt !== undefined
            ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
            : {}),
          ...(dto.notifyOnUpload !== undefined ? { notifyOnUpload: dto.notifyOnUpload } : {}),
          ...(dto.notifyOnDelete !== undefined ? { notifyOnDelete: dto.notifyOnDelete } : {}),
          ...(dto.notifyOnModify !== undefined ? { notifyOnModify: dto.notifyOnModify } : {}),
          ...(dto.notifyChannels !== undefined
            ? { notifyChannels: JSON.stringify(dto.notifyChannels) }
            : {}),
          ...(dto.notifyRateLimits !== undefined
            ? { notifyRateLimits: JSON.stringify(dto.notifyRateLimits) }
            : {}),
          ...(dto.message !== undefined ? { message: dto.message || null } : {}),
        },
      }),
    );
  }

  async revoke(ownerUserId: string, id: string): Promise<void> {
    await this.getOwnedShare(ownerUserId, id);
    await this.prisma.share.update({ where: { id }, data: { revokedAt: new Date() } });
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
   * All active shares for one resource, regardless of owner. Unlike list()/
   * listGranted(), this is not scoped to the caller's own shares — it backs
   * the DelegationGuard-protected /internal/shares route, for services (e.g.
   * nexus-vacations) that need a resource's full membership independent of
   * who triggered the call. Capped rather than paginated: callers only ever
   * ask about one resource at a time, and a resource's guest list is small.
   */
  async listByResource(resourceType: string, resourceId: string): Promise<ParsedShare[]> {
    const now = new Date();
    const items = await this.prisma.share.findMany({
      where: {
        resourceType,
        resourceId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      take: 500,
      orderBy: { createdAt: 'desc' },
    });
    return items.map((s) => this.parseShare(s));
  }

  private async getOwnedShare(ownerUserId: string, id: string): Promise<Share> {
    const share = await this.prisma.share.findFirst({ where: { id } });
    if (!share) throw new NotFoundException('Share not found');
    if (share.ownerUserId !== ownerUserId) throw new ForbiddenException('Access denied');
    return share;
  }
}
