import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DeepMockProxy } from 'jest-mock-extended';
import { mockDeep } from 'jest-mock-extended';
import { SharesService } from '../src/shares/shares.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { UserResolverService } from '../src/user/user-resolver.service';
import type { Share } from '@prisma/client';

function parsedShare(share: Share) {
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

function makeShare(overrides: Partial<Share> = {}): Share {
  return {
    id: 'share-1',
    resourceType: 'file',
    resourceId: 'file-uuid-1',
    ownerUserId: 'owner-1',
    granteeUserId: 'grantee-1',
    granteeUsername: 'grantee-user',
    permRead: true,
    permWrite: false,
    permDelete: false,
    permModify: false,
    notifyOnUpload: false,
    notifyOnDelete: true,
    notifyOnModify: false,
    notifyChannels: '[]',
    notifyRateLimits: '{}',
    message: null,
    expiresAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    revokedAt: null,
    ...overrides,
  };
}

describe('SharesService', () => {
  let service: SharesService;
  let prisma: DeepMockProxy<PrismaService>;
  let userResolver: jest.Mocked<UserResolverService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    userResolver = {
      resolveUsername: jest.fn().mockResolvedValue({ id: 'grantee-1', username: 'grantee-user' }),
    } as unknown as jest.Mocked<UserResolverService>;
    service = new SharesService(
      prisma as unknown as PrismaService,
      userResolver as unknown as UserResolverService,
    );
  });

  // --- create ---

  describe('create', () => {
    it('creates a share with default read-only permissions', async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      const result = await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
      });

      expect(result).toEqual(parsedShare(share));
      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            permRead: true,
            permWrite: false,
            permDelete: false,
            permModify: false,
          }),
        }),
      );
    });

    it('creates a share with explicit write/delete/modify flags', async () => {
      const share = makeShare({ permWrite: true, permDelete: true, permModify: true });
      prisma.share.upsert.mockResolvedValue(share);

      await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
        write: true,
        delete: true,
        modify: true,
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            permRead: true,
            permWrite: true,
            permDelete: true,
            permModify: true,
          }),
        }),
      );
    });

    it('forces permRead=true even if read=false is passed', async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ permRead: true }),
          update: expect.objectContaining({ permRead: true }),
        }),
      );
    });

    it('throws BadRequestException when owner tries to share with themselves', async () => {
      userResolver.resolveUsername.mockResolvedValue({ id: 'owner-1', username: 'owner-user' });

      await expect(
        service.create('owner-1', {
          resourceType: 'file',
          resourceId: 'file-uuid-1',
          granteeUsername: 'owner-user',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when grantee username does not exist', async () => {
      userResolver.resolveUsername.mockRejectedValue(
        new NotFoundException('User "nobody" not found'),
      );

      await expect(
        service.create('owner-1', {
          resourceType: 'file',
          resourceId: 'file-uuid-1',
          granteeUsername: 'nobody',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('sets expiresAt when provided', async () => {
      const expiresAt = new Date('2027-01-01T00:00:00.000Z');
      const share = makeShare({ expiresAt });
      prisma.share.upsert.mockResolvedValue(share);

      await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
        expiresAt: '2027-01-01T00:00:00.000Z',
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ expiresAt }),
        }),
      );
    });

    it('persists the message when provided', async () => {
      const share = makeShare({ message: 'Here are the photos' });
      prisma.share.upsert.mockResolvedValue(share);

      const result = await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
        message: 'Here are the photos',
      });

      expect(result.message).toBe('Here are the photos');
      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ message: 'Here are the photos' }),
          update: expect.objectContaining({ message: 'Here are the photos' }),
        }),
      );
    });

    it('defaults message to null when omitted', async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      await service.create('owner-1', {
        resourceType: 'file',
        resourceId: 'file-uuid-1',
        granteeUsername: 'grantee-user',
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ message: null }),
        }),
      );
    });
  });

  // --- get ---

  describe('get', () => {
    it('returns share when owned by user', async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      await expect(service.get('owner-1', 'share-1')).resolves.toEqual(parsedShare(share));
    });

    it('throws NotFoundException when share does not exist', async () => {
      prisma.share.findFirst.mockResolvedValue(null);
      await expect(service.get('owner-1', 'missing')).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when share belongs to another owner', async () => {
      prisma.share.findFirst.mockResolvedValue(makeShare({ ownerUserId: 'other-owner' }));
      await expect(service.get('owner-1', 'share-1')).rejects.toThrow(ForbiddenException);
    });
  });

  // --- revoke ---

  describe('revoke', () => {
    it('sets revokedAt on the share', async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, revokedAt: new Date() });

      await service.revoke('owner-1', 'share-1');

      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'share-1' },
          data: expect.objectContaining({ revokedAt: expect.any(Date) }),
        }),
      );
    });

    it('throws ForbiddenException when caller is not the owner', async () => {
      prisma.share.findFirst.mockResolvedValue(makeShare({ ownerUserId: 'other-owner' }));
      await expect(service.revoke('owner-1', 'share-1')).rejects.toThrow(ForbiddenException);
    });
  });

  // --- findActiveShareForGrantee ---

  describe('findActiveShareForGrantee', () => {
    it('returns share when active and not expired', async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);

      const result = await service.findActiveShareForGrantee('grantee-1', 'file', 'file-uuid-1');
      expect(result).toEqual(share);
    });

    it('returns null when no matching share exists', async () => {
      prisma.share.findFirst.mockResolvedValue(null);

      const result = await service.findActiveShareForGrantee('grantee-1', 'file', 'file-uuid-1');
      expect(result).toBeNull();
    });

    it('queries with correct active-share filter', async () => {
      prisma.share.findFirst.mockResolvedValue(null);
      await service.findActiveShareForGrantee('grantee-1', 'file', 'file-uuid-1');

      expect(prisma.share.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            granteeUserId: 'grantee-1',
            resourceType: 'file',
            resourceId: 'file-uuid-1',
            revokedAt: null,
          }),
        }),
      );
    });
  });

  // --- update ---

  describe('update', () => {
    it('updates permission flags', async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, permWrite: true });

      const result = await service.update('owner-1', 'share-1', { write: true });
      expect(result.permWrite).toBe(true);
    });

    it('updates the message', async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, message: 'Updated note' });

      const result = await service.update('owner-1', 'share-1', { message: 'Updated note' });

      expect(result.message).toBe('Updated note');
      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: 'Updated note' }),
        }),
      );
    });

    it('clears the message when given an empty string', async () => {
      const share = makeShare({ message: 'old' });
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, message: null });

      await service.update('owner-1', 'share-1', { message: '' });

      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: null }),
        }),
      );
    });

    it('throws ForbiddenException when caller is not the owner', async () => {
      prisma.share.findFirst.mockResolvedValue(makeShare({ ownerUserId: 'other-owner' }));
      await expect(service.update('owner-1', 'share-1', { write: true })).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  // --- listMembersForGrantee (user-authorised co-grantee listing) ---

  describe('listMembersForGrantee', () => {
    const tripShares = [
      makeShare({
        id: 's-1',
        ownerUserId: 'owner-1',
        granteeUserId: 'grantee-1',
        resourceType: 'trip',
      }),
      makeShare({
        id: 's-2',
        ownerUserId: 'owner-1',
        granteeUserId: 'grantee-2',
        resourceType: 'trip',
      }),
    ];

    it('lets a grantee see the other grantees', async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      const result = await service.listMembersForGrantee('grantee-1', 'trip', 'trip-uuid-1');

      expect(result.map((m) => m.granteeUserId)).toEqual(['grantee-1', 'grantee-2']);
    });

    it("lets the shares' owner see them too", async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      const result = await service.listMembersForGrantee('owner-1', 'trip', 'trip-uuid-1');

      expect(result).toHaveLength(2);
    });

    it('denies someone with no share on the resource', async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      await expect(
        service.listMembersForGrantee('stranger', 'trip', 'trip-uuid-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuses non-collaborative resource types outright', async () => {
      await expect(
        service.listMembersForGrantee('grantee-1', 'file', 'file-uuid-1'),
      ).rejects.toThrow(ForbiddenException);
      // Rejected before touching the database at all.
      expect(prisma.share.findMany).not.toHaveBeenCalled();
    });

    it('returns an empty list (not 403) when the resource has no shares yet', async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await expect(
        service.listMembersForGrantee('owner-1', 'trip', 'trip-uuid-1'),
      ).resolves.toEqual([]);
    });

    it('withholds notification prefs, expiry and the share message', async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({ granteeUserId: 'grantee-1', resourceType: 'trip', message: 'private note' }),
      ]);

      const [member] = await service.listMembersForGrantee('grantee-1', 'trip', 'trip-uuid-1');

      expect(Object.keys(member!).sort()).toEqual([
        'granteeUserId',
        'granteeUsername',
        'id',
        'permWrite',
      ]);
    });
  });

  // --- listByResource (backs the internal, DelegationGuard-protected route) ---

  describe('listByResource', () => {
    it('returns active shares for the resource regardless of owner', async () => {
      const shareA = makeShare({ id: 'share-a', ownerUserId: 'owner-1', resourceType: 'trip' });
      const shareB = makeShare({ id: 'share-b', ownerUserId: 'owner-2', resourceType: 'trip' });
      prisma.share.findMany.mockResolvedValue([shareA, shareB]);

      const result = await service.listByResource('trip', 'trip-uuid-1');

      // Same minimal projection as the user-facing path — never the full row.
      expect(result).toEqual([
        {
          id: shareA.id,
          granteeUserId: shareA.granteeUserId,
          granteeUsername: shareA.granteeUsername,
          permWrite: shareA.permWrite,
        },
        {
          id: shareB.id,
          granteeUserId: shareB.granteeUserId,
          granteeUsername: shareB.granteeUsername,
          permWrite: shareB.permWrite,
        },
      ]);
      expect(prisma.share.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            resourceType: 'trip',
            resourceId: 'trip-uuid-1',
            revokedAt: null,
          }),
        }),
      );
    });

    it('is not scoped to a single owner (unlike list())', async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await service.listByResource('trip', 'trip-uuid-1');

      const call = prisma.share.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where).not.toHaveProperty('ownerUserId');
      expect(call.where).not.toHaveProperty('granteeUserId');
    });
  });
});
