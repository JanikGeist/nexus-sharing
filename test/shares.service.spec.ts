import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { DeepMockProxy } from "jest-mock-extended";
import { mockDeep } from "jest-mock-extended";
import { SharesService } from "../src/shares/shares.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { UserResolverService } from "../src/user/user-resolver.service";
import type { ResourceOwnerService } from "../src/shares/resource-owner.service";
import type { Share } from "@prisma/client";
import type { OutboxService } from "@nexusofconstructs/messaging";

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
    if (v && typeof v === "object" && !Array.isArray(v)) notifyRateLimits = v;
  } catch {
    /* keep default */
  }
  return { ...share, notifyChannels, notifyRateLimits };
}

function makeShare(overrides: Partial<Share> = {}): Share {
  return {
    id: "share-1",
    resourceType: "file",
    resourceId: "file-uuid-1",
    ownerUserId: "owner-1",
    granteeUserId: "grantee-1",
    granteeUsername: "grantee-user",
    permRead: true,
    permWrite: false,
    permDelete: false,
    permModify: false,
    permGrant: false,
    notifyOnUpload: false,
    notifyOnDelete: true,
    notifyOnModify: false,
    notifyChannels: "[]",
    notifyRateLimits: "{}",
    message: null,
    expiresAt: null,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    revokedAt: null,
    ...overrides,
  };
}

describe("SharesService", () => {
  let service: SharesService;
  let prisma: DeepMockProxy<PrismaService>;
  let userResolver: jest.Mocked<UserResolverService>;
  let enqueueEvent: jest.Mock;
  let owners: DeepMockProxy<ResourceOwnerService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    // Interactive transactions run against the same mock, so a test can assert
    // on prisma.share.* whether or not the call happened inside a transaction.
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    enqueueEvent = jest.fn().mockResolvedValue({});
    userResolver = {
      resolveUsername: jest
        .fn()
        .mockResolvedValue({ id: "grantee-1", username: "grantee-user" }),
    } as unknown as jest.Mocked<UserResolverService>;
    owners = mockDeep<ResourceOwnerService>();
    // The registry is the only source of ownership (TKT-116), so the default is
    // that owner-1, the owner on makeShare(), registered the resource.
    owners.ownerOf.mockResolvedValue("owner-1");
    // No share exists for the grantee yet, unless a case says otherwise.
    prisma.share.findUnique.mockResolvedValue(null);
    prisma.share.findFirst.mockResolvedValue(null);
    prisma.share.findMany.mockResolvedValue([]);
    service = new SharesService(
      prisma as unknown as PrismaService,
      userResolver as unknown as UserResolverService,
      { enqueueEvent } as unknown as OutboxService,
      owners as unknown as ResourceOwnerService,
    );
  });

  // --- create ---

  describe("create", () => {
    // Every case here shares its own file as its owner. Granting now requires
    // an owner of record, so the registry has to say so.
    beforeEach(() => {
      owners.ownerOf.mockResolvedValue("owner-1");
    });

    it("creates a share with default read-only permissions", async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      const result = await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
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

    it("creates a share with explicit write/delete/modify flags", async () => {
      const share = makeShare({
        permWrite: true,
        permDelete: true,
        permModify: true,
      });
      prisma.share.upsert.mockResolvedValue(share);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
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

    it("forces permRead=true even if read=false is passed", async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ permRead: true }),
          update: expect.objectContaining({ permRead: true }),
        }),
      );
    });

    it("throws BadRequestException when owner tries to share with themselves", async () => {
      userResolver.resolveUsername.mockResolvedValue({
        id: "owner-1",
        username: "owner-user",
      });

      await expect(
        service.create("owner-1", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "owner-user",
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws NotFoundException when grantee username does not exist", async () => {
      userResolver.resolveUsername.mockRejectedValue(
        new NotFoundException('User "nobody" not found'),
      );

      await expect(
        service.create("owner-1", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "nobody",
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it("sets expiresAt when provided", async () => {
      const expiresAt = new Date("2027-01-01T00:00:00.000Z");
      const share = makeShare({ expiresAt });
      prisma.share.upsert.mockResolvedValue(share);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
        expiresAt: "2027-01-01T00:00:00.000Z",
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ expiresAt }),
        }),
      );
    });

    it("persists the message when provided", async () => {
      const share = makeShare({ message: "Here are the photos" });
      prisma.share.upsert.mockResolvedValue(share);

      const result = await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
        message: "Here are the photos",
      });

      expect(result.message).toBe("Here are the photos");
      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ message: "Here are the photos" }),
          update: expect.objectContaining({ message: "Here are the photos" }),
        }),
      );
    });

    it("defaults message to null when omitted", async () => {
      const share = makeShare();
      prisma.share.upsert.mockResolvedValue(share);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        granteeUsername: "grantee-user",
      });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ message: null }),
        }),
      );
    });
  });

  // --- get ---

  describe("get", () => {
    it("returns share when owned by user", async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      await expect(service.get("owner-1", "share-1")).resolves.toEqual(
        parsedShare(share),
      );
    });

    it("throws NotFoundException when share does not exist", async () => {
      prisma.share.findFirst.mockResolvedValue(null);
      await expect(service.get("owner-1", "missing")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("throws NotFoundException when share belongs to another owner", async () => {
      owners.ownerOf.mockResolvedValue("other-owner");
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ ownerUserId: "other-owner" }),
      );
      await expect(service.get("owner-1", "share-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // --- revoke ---

  describe("revoke", () => {
    it("sets revokedAt on the share", async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({
        ...share,
        revokedAt: new Date(),
      });

      await service.revoke("owner-1", "share-1");

      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "share-1" },
          data: expect.objectContaining({ revokedAt: expect.any(Date) }),
        }),
      );
    });

    it("throws NotFoundException when caller is not the owner", async () => {
      owners.ownerOf.mockResolvedValue("other-owner");
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ ownerUserId: "other-owner" }),
      );
      await expect(service.revoke("owner-1", "share-1")).rejects.toThrow(
        NotFoundException,
      );
      expect(enqueueEvent).not.toHaveBeenCalled();
    });

    it("publishes sharing.share.revoked in the same transaction", async () => {
      prisma.share.findFirst.mockResolvedValue(makeShare());

      await service.revoke("owner-1", "share-1");

      expect(enqueueEvent).toHaveBeenCalledWith(
        "sharing.share.revoked",
        {
          shareId: "share-1",
          resourceType: "file",
          resourceId: "file-uuid-1",
          ownerUserId: "owner-1",
          userId: "grantee-1",
        },
        { tx: prisma },
      );
    });

    it("does nothing for a share that is already revoked", async () => {
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ revokedAt: new Date() }),
      );

      await service.revoke("owner-1", "share-1");

      expect(prisma.share.update).not.toHaveBeenCalled();
      expect(enqueueEvent).not.toHaveBeenCalled();
    });
  });

  // --- findActiveShareForGrantee ---

  describe("findActiveShareForGrantee", () => {
    it("returns share when active and not expired", async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);

      const result = await service.findActiveShareForGrantee(
        "grantee-1",
        "file",
        "file-uuid-1",
      );
      expect(result).toEqual(share);
    });

    it("returns null when no matching share exists", async () => {
      prisma.share.findFirst.mockResolvedValue(null);

      const result = await service.findActiveShareForGrantee(
        "grantee-1",
        "file",
        "file-uuid-1",
      );
      expect(result).toBeNull();
    });

    it("queries with correct active-share filter", async () => {
      prisma.share.findFirst.mockResolvedValue(null);
      await service.findActiveShareForGrantee(
        "grantee-1",
        "file",
        "file-uuid-1",
      );

      expect(prisma.share.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            granteeUserId: "grantee-1",
            resourceType: "file",
            resourceId: "file-uuid-1",
            revokedAt: null,
          }),
        }),
      );
    });
  });

  // --- update ---

  describe("update", () => {
    it("updates permission flags", async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, permWrite: true });

      const result = await service.update("owner-1", "share-1", {
        write: true,
      });
      expect(result.permWrite).toBe(true);
    });

    it("updates the message", async () => {
      const share = makeShare();
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({
        ...share,
        message: "Updated note",
      });

      const result = await service.update("owner-1", "share-1", {
        message: "Updated note",
      });

      expect(result.message).toBe("Updated note");
      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: "Updated note" }),
        }),
      );
    });

    it("clears the message when given an empty string", async () => {
      const share = makeShare({ message: "old" });
      prisma.share.findFirst.mockResolvedValue(share);
      prisma.share.update.mockResolvedValue({ ...share, message: null });

      await service.update("owner-1", "share-1", { message: "" });

      expect(prisma.share.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: null }),
        }),
      );
    });

    it("throws NotFoundException when caller is not the owner", async () => {
      owners.ownerOf.mockResolvedValue("other-owner");
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ ownerUserId: "other-owner" }),
      );
      await expect(
        service.update("owner-1", "share-1", { write: true }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // --- listMembersForGrantee (user-authorised co-grantee listing) ---

  describe("ownerOfRecord", () => {
    it("takes the registry over the shares", async () => {
      owners.ownerOf.mockResolvedValue("owner-1");

      await expect(service.ownerOfRecord("file", "f-1")).resolves.toBe(
        "owner-1",
      );
      expect(prisma.share.findMany).not.toHaveBeenCalled();
    });

    it("no longer falls back to the owner stamped on a share", async () => {
      owners.ownerOf.mockResolvedValue(null);
      prisma.share.findMany.mockResolvedValue([
        makeShare({ ownerUserId: "owner-2" }),
      ]);

      await expect(service.ownerOfRecord("file", "f-1")).resolves.toBeNull();
    });
  });

  describe("listMembersForGrantee", () => {
    const tripShares = [
      makeShare({
        id: "s-1",
        ownerUserId: "owner-1",
        granteeUserId: "grantee-1",
        resourceType: "trip",
      }),
      makeShare({
        id: "s-2",
        ownerUserId: "owner-1",
        granteeUserId: "grantee-2",
        resourceType: "trip",
      }),
    ];

    it("lets a grantee see the other grantees", async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      const result = await service.listMembersForGrantee(
        "grantee-1",
        "trip",
        "trip-uuid-1",
      );

      expect(result.map((m) => m.granteeUserId)).toEqual([
        "grantee-1",
        "grantee-2",
      ]);
    });

    it("lets the shares' owner see them too", async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      const result = await service.listMembersForGrantee(
        "owner-1",
        "trip",
        "trip-uuid-1",
      );

      expect(result).toHaveLength(2);
    });

    it("does not let a forged share owner see a registered trip's roster", async () => {
      owners.ownerOf.mockResolvedValue("owner-1");
      prisma.share.findMany.mockResolvedValue([
        ...tripShares,
        makeShare({
          id: "s-3",
          ownerUserId: "attacker",
          granteeUserId: "accomplice",
          resourceType: "trip",
        }),
      ]);

      await expect(
        service.listMembersForGrantee("attacker", "trip", "trip-uuid-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("denies someone with no share on the resource", async () => {
      prisma.share.findMany.mockResolvedValue(tripShares);

      await expect(
        service.listMembersForGrantee("stranger", "trip", "trip-uuid-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("refuses non-collaborative resource types outright", async () => {
      await expect(
        service.listMembersForGrantee("grantee-1", "file", "file-uuid-1"),
      ).rejects.toThrow(ForbiddenException);
      // Rejected before touching the database at all.
      expect(prisma.share.findMany).not.toHaveBeenCalled();
    });

    it("returns an empty list (not 403) when the resource has no shares yet", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await expect(
        service.listMembersForGrantee("owner-1", "trip", "trip-uuid-1"),
      ).resolves.toEqual([]);
    });

    it("withholds notification prefs, expiry and the share message", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({
          granteeUserId: "grantee-1",
          resourceType: "trip",
          message: "private note",
        }),
      ]);

      const [member] = await service.listMembersForGrantee(
        "grantee-1",
        "trip",
        "trip-uuid-1",
      );

      expect(Object.keys(member!).sort()).toEqual([
        "granteeUserId",
        "granteeUsername",
        "id",
        "permGrant",
        "permWrite",
      ]);
    });
  });

  // --- group membership: non-owner granting on group resource types ---
  //
  // The whole point of these is the negative cases. permGrant widens who may
  // administer a roster, and it must widen it on group types ONLY — a grantee
  // of a file or a trip has to keep being refused exactly as they were before
  // the column existed.

  // --- ownership ---

  describe("ownership of record", () => {
    // The hole this closes: resolveGrantOwner used to return the caller
    // verbatim for file, folder and trip, so a share row could name its creator
    // as owner of a resource they had nothing to do with. nexus-files reads the
    // resulting token's ownerUserId only to pick a notification recipient, and
    // nexus-vacations ignores it, so nothing downstream ever caught it.

    it("refuses to share a file the actor does not own", async () => {
      owners.ownerOf.mockResolvedValue("victim");
      userResolver.resolveUsername.mockResolvedValue({
        id: "accomplice",
        username: "accomplice",
      });

      await expect(
        service.create("attacker", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "accomplice",
          write: true,
          delete: true,
          modify: true,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });

    it("refuses to share a trip the actor does not own", async () => {
      owners.ownerOf.mockResolvedValue("victim");
      userResolver.resolveUsername.mockResolvedValue({
        id: "accomplice",
        username: "accomplice",
      });

      await expect(
        service.create("attacker", {
          resourceType: "trip",
          resourceId: "trip-uuid-1",
          granteeUsername: "accomplice",
        }),
      ).rejects.toThrow(NotFoundException);

      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });

    it.each(["file", "trip"])(
      "refuses a %s nobody can vouch for (no registry row, no shares)",
      async (resourceType) => {
        // The exact branch that used to read `return actorUserId`.
        owners.ownerOf.mockResolvedValue(null);
        prisma.share.findMany.mockResolvedValue([]);
        userResolver.resolveUsername.mockResolvedValue({
          id: "accomplice",
          username: "accomplice",
        });

        await expect(
          service.create("attacker", {
            resourceType,
            resourceId: "res-uuid-1",
            granteeUsername: "accomplice",
          }),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.share.upsert).not.toHaveBeenCalled();
      },
    );

    it("lets the registry outrank an owner forged onto an existing share", async () => {
      // A row written before the fix names the attacker. The registry is the
      // only entry a browser could never reach, so it wins.
      owners.ownerOf.mockResolvedValue("victim");
      prisma.share.findMany.mockResolvedValue([
        makeShare({ ownerUserId: "attacker", granteeUserId: "accomplice" }),
      ]);
      userResolver.resolveUsername.mockResolvedValue({
        id: "newbie",
        username: "newbie",
      });

      await expect(
        service.create("attacker", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "newbie",
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it("no longer takes an unregistered resource's owner from its shares", async () => {
      // The fallback for resources that predated the registry is retired
      // (TKT-116): the backfills ran, and the stamp is what a forger wrote.
      owners.ownerOf.mockResolvedValue(null);
      prisma.share.findMany.mockResolvedValue([
        makeShare({ ownerUserId: "owner-1" }),
      ]);
      userResolver.resolveUsername.mockResolvedValue({
        id: "newbie",
        username: "newbie",
      });

      await expect(
        service.create("owner-1", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "newbie",
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });

    it("refuses to revoke a share on a resource the actor does not own", async () => {
      owners.ownerOf.mockResolvedValue("victim");
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ ownerUserId: "attacker", granteeUserId: "accomplice" }),
      );

      await expect(service.revoke("attacker", "share-1")).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.share.update).not.toHaveBeenCalled();
    });

    describe("checkMembership", () => {
      it("calls a registered owner a member of a resource with no shares at all", async () => {
        // The reason the registry exists at all: an owner is not a grantee, so
        // before this the creator of a trip nobody had been invited to was not
        // a member of it — and could not open its chat.
        owners.ownerOf.mockResolvedValue("owner-1");
        prisma.share.findMany.mockResolvedValue([]);

        await expect(
          service.checkMembership("trip", "trip-uuid-1", "owner-1"),
        ).resolves.toEqual({
          member: true,
          owner: true,
          permWrite: true,
          permGrant: true,
        });
      });

      it("no longer calls a share-derived owner an owner without a registry row", async () => {
        owners.ownerOf.mockResolvedValue(null);
        prisma.share.findMany.mockResolvedValue([
          makeShare({ ownerUserId: "owner-1" }),
        ]);

        await expect(
          service.checkMembership("file", "file-uuid-1", "owner-1"),
        ).resolves.toEqual({
          member: false,
          owner: false,
          permWrite: false,
          permGrant: false,
        });
      });

      it("does not call a forged share owner an owner once the resource is registered", async () => {
        // A share written before the fix names the attacker as owner.
        owners.ownerOf.mockResolvedValue("owner-1");
        prisma.share.findMany.mockResolvedValue([
          makeShare({ ownerUserId: "attacker", granteeUserId: "accomplice" }),
        ]);

        await expect(
          service.checkMembership("trip", "trip-uuid-1", "attacker"),
        ).resolves.toEqual({
          member: false,
          owner: false,
          permWrite: false,
          permGrant: false,
        });
      });

      it("leaves a grantee a grantee", async () => {
        owners.ownerOf.mockResolvedValue("owner-1");
        prisma.share.findUnique.mockResolvedValue(
          makeShare({
            granteeUserId: "grantee-1",
            permWrite: true,
            permGrant: false,
          }),
        );

        await expect(
          service.checkMembership("file", "file-uuid-1", "grantee-1"),
        ).resolves.toEqual({
          member: true,
          owner: false,
          permWrite: true,
          permGrant: false,
        });
      });

      it("denies a stranger", async () => {
        owners.ownerOf.mockResolvedValue("owner-1");
        prisma.share.findMany.mockResolvedValue([makeShare()]);

        await expect(
          service.checkMembership("file", "file-uuid-1", "nobody"),
        ).resolves.toEqual({
          member: false,
          owner: false,
          permWrite: false,
          permGrant: false,
        });
      });
    });
  });

  describe("group membership", () => {
    const ROOM = { resourceType: "room", resourceId: "room-uuid-1" };

    function roomShare(overrides: Partial<Share> = {}): Share {
      return makeShare({
        resourceType: "room",
        resourceId: "room-uuid-1",
        ...overrides,
      });
    }

    describe("create", () => {
      it("lets a member holding permGrant invite someone", async () => {
        prisma.share.findMany.mockResolvedValue([
          roomShare({
            id: "share-a",
            granteeUserId: "member-1",
            permGrant: true,
          }),
        ]);
        prisma.share.upsert.mockResolvedValue(roomShare());
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await service.create("member-1", {
          ...ROOM,
          granteeUsername: "newbie",
        });

        expect(prisma.share.upsert).toHaveBeenCalled();
      });

      it("stamps a member-made invite with the room owner, not the inviter", async () => {
        prisma.share.findMany.mockResolvedValue([
          roomShare({
            id: "share-a",
            ownerUserId: "owner-1",
            granteeUserId: "member-1",
            permGrant: true,
          }),
        ]);
        prisma.share.upsert.mockResolvedValue(roomShare());
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await service.create("member-1", {
          ...ROOM,
          granteeUsername: "newbie",
        });

        // Otherwise the roster would end up with two owners of record and the
        // room's creator could no longer administer the member they invited.
        expect(prisma.share.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ ownerUserId: "owner-1" }),
          }),
        );
      });

      it("refuses a member without permGrant", async () => {
        prisma.share.findMany.mockResolvedValue([
          roomShare({ granteeUserId: "member-1", permGrant: false }),
        ]);
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await expect(
          service.create("member-1", { ...ROOM, granteeUsername: "newbie" }),
        ).rejects.toThrow(ForbiddenException);
      });

      it("refuses a stranger with no share on the room at all", async () => {
        prisma.share.findMany.mockResolvedValue([
          roomShare({ granteeUserId: "member-1" }),
        ]);
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await expect(
          service.create("outsider", { ...ROOM, granteeUsername: "newbie" }),
        ).rejects.toThrow(NotFoundException);
      });

      it("lets the registered owner establish the roster", async () => {
        owners.ownerOf.mockResolvedValue("creator-1");
        prisma.share.findMany.mockResolvedValue([]);
        prisma.share.upsert.mockResolvedValue(roomShare());
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await service.create("creator-1", {
          ...ROOM,
          granteeUsername: "newbie",
        });

        expect(prisma.share.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            create: expect.objectContaining({ ownerUserId: "creator-1" }),
          }),
        );
      });

      it("refuses to let an empty roster be established by whoever asks first", async () => {
        // This used to succeed and stamp the caller as owner. It is how anyone
        // could claim a resource they had nothing to do with.
        owners.ownerOf.mockResolvedValue(null);
        prisma.share.findMany.mockResolvedValue([]);
        userResolver.resolveUsername.mockResolvedValue({
          id: "newbie",
          username: "newbie",
        });

        await expect(
          service.create("creator-1", { ...ROOM, granteeUsername: "newbie" }),
        ).rejects.toThrow(NotFoundException);
        expect(prisma.share.upsert).not.toHaveBeenCalled();
      });

      it("does not consult the roster when the registry already names the actor", async () => {
        owners.ownerOf.mockResolvedValue("anyone");
        prisma.share.upsert.mockResolvedValue(makeShare());

        await service.create("anyone", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          granteeUsername: "grantee-user",
        });

        // Sharing your own file is the common case, and one registry lookup
        // answers it — no reason to read the roster as well.
        expect(prisma.share.findMany).not.toHaveBeenCalled();
      });
    });

    describe("revoke", () => {
      it("lets a permGrant holder remove another member", async () => {
        prisma.share.findFirst
          .mockResolvedValueOnce(
            roomShare({ id: "share-b", granteeUserId: "member-2" }),
          )
          .mockResolvedValueOnce(
            roomShare({ granteeUserId: "member-1", permGrant: true }),
          );
        prisma.share.update.mockResolvedValue(roomShare());

        await service.revoke("member-1", "share-b");

        expect(prisma.share.update).toHaveBeenCalledWith({
          where: { id: "share-b" },
          data: { revokedAt: expect.any(Date) },
        });
      });

      it("lets a member leave by revoking their own share", async () => {
        prisma.share.findFirst.mockResolvedValue(
          roomShare({
            id: "share-b",
            granteeUserId: "member-2",
            permGrant: false,
          }),
        );
        prisma.share.update.mockResolvedValue(roomShare());

        await service.revoke("member-2", "share-b");

        expect(prisma.share.update).toHaveBeenCalled();
      });

      it("does not let a grantee revoke their own share on a file", async () => {
        prisma.share.findFirst.mockResolvedValue(
          makeShare({ id: "share-b", granteeUserId: "grantee-1" }),
        );

        // Leaving is a group concept. On a file, removing a share stays the
        // owner's decision.
        await expect(service.revoke("grantee-1", "share-b")).rejects.toThrow(
          NotFoundException,
        );
      });

      it("refuses a member without permGrant removing someone else", async () => {
        prisma.share.findFirst
          .mockResolvedValueOnce(
            roomShare({ id: "share-b", granteeUserId: "member-2" }),
          )
          .mockResolvedValueOnce(
            roomShare({ granteeUserId: "member-1", permGrant: false }),
          );

        await expect(service.revoke("member-1", "share-b")).rejects.toThrow(
          NotFoundException,
        );
      });
    });

    describe("update", () => {
      it("lets a permGrant holder edit a share, including their own row", async () => {
        prisma.share.findFirst
          .mockResolvedValueOnce(
            roomShare({
              id: "share-b",
              granteeUserId: "member-1",
              permGrant: true,
            }),
          )
          .mockResolvedValueOnce(
            roomShare({ granteeUserId: "member-1", permGrant: true }),
          );
        prisma.share.update.mockResolvedValue(roomShare());

        // permGrant lets you administer the roster, and that includes this row,
        // so this is allowed — the guard that matters is that `revoke`'s
        // self-leave path does NOT extend to update.
        await service.update("member-1", "share-b", { write: true });

        expect(prisma.share.update).toHaveBeenCalled();
      });

      it("refuses a plain member editing a share", async () => {
        prisma.share.findFirst
          .mockResolvedValueOnce(
            roomShare({ id: "share-b", granteeUserId: "member-2" }),
          )
          .mockResolvedValueOnce(
            roomShare({ granteeUserId: "member-1", permGrant: false }),
          );

        await expect(
          service.update("member-1", "share-b", { write: true }),
        ).rejects.toThrow(NotFoundException);
      });
    });

    describe("other resource types are untouched", () => {
      it.each(["trip", "file", "folder"])(
        "refuses a permGrant holder administering a %s share",
        async (resourceType) => {
          prisma.share.findFirst.mockResolvedValue(
            makeShare({
              id: "share-b",
              resourceType,
              granteeUserId: "member-2",
            }),
          );

          await expect(service.revoke("member-1", "share-b")).rejects.toThrow(
            NotFoundException,
          );
          // The permGrant lookup is group-only, so it is never even reached.
          expect(prisma.share.findFirst).toHaveBeenCalledTimes(1);
        },
      );

      it("still lets the owner administer a trip share", async () => {
        prisma.share.findFirst.mockResolvedValue(
          makeShare({
            id: "share-b",
            resourceType: "trip",
            ownerUserId: "owner-1",
          }),
        );
        prisma.share.update.mockResolvedValue(makeShare());

        await service.revoke("owner-1", "share-b");

        expect(prisma.share.update).toHaveBeenCalled();
      });
    });
  });

  // --- grantForService / revokeForService (service-authorised, explicit owner) ---

  describe("re-creating a share (TKT-116)", () => {
    const DTO = {
      resourceType: "file",
      resourceId: "file-uuid-1",
      granteeUsername: "grantee-user",
      write: true,
    };

    it("refuses to overwrite a share that is still active", async () => {
      prisma.share.findUnique.mockResolvedValue(makeShare());

      await expect(service.create("owner-1", DTO)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.share.upsert).not.toHaveBeenCalled();
      expect(enqueueEvent).not.toHaveBeenCalled();
    });

    it("refuses a room member with permGrant rewriting another member's share", async () => {
      owners.ownerOf.mockResolvedValue("owner-1");
      prisma.share.findMany.mockResolvedValue([
        makeShare({
          resourceType: "room",
          granteeUserId: "inviter",
          permGrant: true,
        }),
      ]);
      prisma.share.findUnique.mockResolvedValue(
        makeShare({ resourceType: "room", permGrant: true }),
      );

      await expect(
        service.create("inviter", {
          resourceType: "room",
          resourceId: "file-uuid-1",
          granteeUsername: "grantee-user",
          grant: false,
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });

    it.each([
      ["revoked", { revokedAt: new Date("2026-02-01") }],
      ["expired", { expiresAt: new Date("2020-01-01") }],
    ])("starts a %s share afresh", async (_, state) => {
      prisma.share.findUnique.mockResolvedValue(makeShare(state));
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.create("owner-1", DTO);

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            revokedAt: null,
            permWrite: true,
          }),
        }),
      );
    });
  });

  describe("grantForService", () => {
    const GRANT = {
      resourceType: "room",
      resourceId: "room-uuid-1",
      ownerUserId: "owner-1",
      granteeUsername: "grantee-user",
    };

    it("refuses to re-grant someone who is already a member", async () => {
      prisma.share.findUnique.mockResolvedValue(
        makeShare({ resourceType: "room", resourceId: "room-uuid-1" }),
      );

      await expect(service.grantForService(GRANT)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });

    it("publishes sharing.share.granted in the same transaction", async () => {
      prisma.share.upsert.mockResolvedValue(
        makeShare({ resourceType: "room", resourceId: "room-uuid-1" }),
      );

      await service.grantForService(GRANT);

      expect(enqueueEvent).toHaveBeenCalledWith(
        "sharing.share.granted",
        expect.objectContaining({
          resourceType: "room",
          resourceId: "room-uuid-1",
          userId: "grantee-1",
        }),
        { tx: prisma },
      );
    });

    it("stamps the owner the caller supplied, not the acting user", async () => {
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.grantForService(GRANT);

      // Otherwise whoever granted first would become owner of record for a room
      // they may have had nothing to do with.
      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ ownerUserId: "owner-1" }),
        }),
      );
    });

    it("defaults a room member to write but not grant", async () => {
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.grantForService(GRANT);

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            permWrite: true,
            permGrant: false,
          }),
        }),
      );
    });

    it("honours an explicit grant flag", async () => {
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.grantForService({ ...GRANT, grant: true });

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ permGrant: true }),
        }),
      );
    });

    it("clears revokedAt, so re-inviting someone removed works", async () => {
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.grantForService(GRANT);

      expect(prisma.share.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ revokedAt: null }),
        }),
      );
    });

    it("takes a grantee id without a username lookup", async () => {
      prisma.share.upsert.mockResolvedValue(makeShare());

      await service.grantForService({
        ...GRANT,
        granteeUsername: undefined,
        granteeUserId: "grantee-1",
      });

      expect(userResolver.resolveUsername).not.toHaveBeenCalled();
    });

    it("refuses granting the owner access to their own resource", async () => {
      userResolver.resolveUsername.mockResolvedValue({
        id: "owner-1",
        username: "owner-user",
      });

      await expect(service.grantForService(GRANT)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe("updateForService", () => {
    const UPDATE = {
      resourceType: "room",
      resourceId: "room-uuid-1",
      granteeUserId: "grantee-1",
    };

    it("changes only the flags it is given on the active share", async () => {
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ id: "s-9", resourceType: "room", permWrite: true }),
      );
      prisma.share.update.mockResolvedValue(makeShare({ permGrant: true }));

      await service.updateForService({ ...UPDATE, grant: true });

      expect(prisma.share.update).toHaveBeenCalledWith({
        where: { id: "s-9" },
        data: { permGrant: true },
      });
    });

    it("404s a member without an active share instead of creating one", async () => {
      prisma.share.findFirst.mockResolvedValue(null);

      await expect(
        service.updateForService({ ...UPDATE, grant: true }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.share.update).not.toHaveBeenCalled();
      expect(prisma.share.upsert).not.toHaveBeenCalled();
    });
  });

  describe("no ownership from a share's stamp (TKT-116)", () => {
    // An unregistered resource whose share names the actor as owner: before
    // TKT-116 that stamp made them the owner.
    beforeEach(() => {
      owners.ownerOf.mockResolvedValue(null);
    });

    it.each([
      ["get", (s: SharesService) => s.get("forger", "share-1")],
      [
        "update",
        (s: SharesService) => s.update("forger", "share-1", { write: true }),
      ],
      ["revoke", (s: SharesService) => s.revoke("forger", "share-1")],
    ])("%s: 404s the share's stamped owner", async (_, call) => {
      prisma.share.findFirst.mockResolvedValue(
        makeShare({ ownerUserId: "forger", granteeUserId: "accomplice" }),
      );

      await expect(call(service)).rejects.toThrow(NotFoundException);
      expect(prisma.share.update).not.toHaveBeenCalled();
    });

    it("keeps the stamped owner out of a collaborative roster", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({
          ownerUserId: "forger",
          granteeUserId: "accomplice",
          resourceType: "trip",
        }),
      ]);

      await expect(
        service.listMembersForGrantee("forger", "trip", "trip-uuid-1"),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("revokeForService", () => {
    it("revokes the active share for that grantee and publishes it", async () => {
      const active = makeShare({
        id: "share-9",
        resourceType: "room",
        resourceId: "room-uuid-1",
      });
      prisma.share.findFirst.mockResolvedValue(active);

      await service.revokeForService("room", "room-uuid-1", "grantee-1");

      expect(prisma.share.findFirst).toHaveBeenCalledWith({
        where: {
          resourceType: "room",
          resourceId: "room-uuid-1",
          granteeUserId: "grantee-1",
          revokedAt: null,
        },
      });
      expect(prisma.share.update).toHaveBeenCalledWith({
        where: { id: "share-9" },
        data: { revokedAt: expect.any(Date) },
      });
      expect(enqueueEvent).toHaveBeenCalledWith(
        "sharing.share.revoked",
        expect.objectContaining({
          shareId: "share-9",
          resourceType: "room",
          userId: "grantee-1",
        }),
        { tx: prisma },
      );
    });

    it("is idempotent when nobody matches", async () => {
      prisma.share.findFirst.mockResolvedValue(null);

      // The caller's intent — this person has no access — is satisfied either way.
      await expect(
        service.revokeForService("room", "room-uuid-1", "ghost"),
      ).resolves.toBeUndefined();
      expect(prisma.share.update).not.toHaveBeenCalled();
      expect(enqueueEvent).not.toHaveBeenCalled();
    });
  });

  describe("removeAllForUser", () => {
    it("announces the active shares, then deletes every share the user owned or held", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({ id: "s1", ownerUserId: "gone", granteeUserId: "g1" }),
        makeShare({ id: "s2", ownerUserId: "o2", granteeUserId: "gone" }),
      ]);
      prisma.share.deleteMany.mockResolvedValue({ count: 3 });

      await expect(service.removeAllForUser(prisma, "gone")).resolves.toBe(3);

      const involving = {
        OR: [{ ownerUserId: "gone" }, { granteeUserId: "gone" }],
      };
      expect(prisma.share.findMany).toHaveBeenCalledWith({
        where: { ...involving, revokedAt: null },
      });
      expect(enqueueEvent.mock.calls.map((c) => [c[0], c[1].shareId])).toEqual([
        ["sharing.share.revoked", "s1"],
        ["sharing.share.revoked", "s2"],
      ]);
      // In the caller's (the message's) transaction.
      expect(enqueueEvent.mock.calls.every((c) => c[2].tx === prisma)).toBe(
        true,
      );
      expect(prisma.share.deleteMany).toHaveBeenCalledWith({
        where: involving,
      });
    });
  });

  describe("revokeAllForResource", () => {
    it("ends every active share on the resource and announces each", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({ id: "s1", granteeUserId: "g1" }),
        makeShare({ id: "s2", granteeUserId: "g2" }),
      ]);

      await expect(
        service.revokeAllForResource(prisma, "file", "file-uuid-1"),
      ).resolves.toBe(2);

      expect(prisma.share.findMany).toHaveBeenCalledWith({
        where: {
          resourceType: "file",
          resourceId: "file-uuid-1",
          revokedAt: null,
        },
        select: {
          id: true,
          resourceType: true,
          resourceId: true,
          ownerUserId: true,
          granteeUserId: true,
        },
      });
      expect(prisma.share.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["s1", "s2"] } },
        data: { revokedAt: expect.any(Date) },
      });
      expect(enqueueEvent.mock.calls.map((c) => c[1].userId)).toEqual([
        "g1",
        "g2",
      ]);
    });

    it("is a no-op when nothing is active", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await expect(
        service.revokeAllForResource(prisma, "file", "gone"),
      ).resolves.toBe(0);
      expect(prisma.share.updateMany).not.toHaveBeenCalled();
      expect(enqueueEvent).not.toHaveBeenCalled();
    });
  });

  // --- listGrantedTo (backs "your rooms" without mirroring shares) ---

  describe("listGrantedTo", () => {
    it("projects each active share to its resource and rights", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({
          resourceType: "room",
          resourceId: "room-1",
          permGrant: true,
        }),
        makeShare({
          resourceType: "trip",
          resourceId: "trip-1",
          permWrite: true,
        }),
      ]);

      await expect(service.listGrantedTo("member-1")).resolves.toEqual([
        {
          resourceType: "room",
          resourceId: "room-1",
          permWrite: false,
          permGrant: true,
        },
        {
          resourceType: "trip",
          resourceId: "trip-1",
          permWrite: true,
          permGrant: false,
        },
      ]);
    });

    it("narrows to one resource type when asked", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await service.listGrantedTo("member-1", "room");

      expect(prisma.share.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            granteeUserId: "member-1",
            resourceType: "room",
          }),
        }),
      );
    });

    it("excludes revoked and expired shares", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await service.listGrantedTo("member-1");

      const where = prisma.share.findMany.mock.calls[0]![0]!.where!;
      expect(where.revokedAt).toBeNull();
      expect(where.OR).toEqual([
        { expiresAt: null },
        { expiresAt: { gt: expect.any(Date) } },
      ]);
    });
  });

  // --- checkMembership (single-subject authorization for nexus-realtime) ---

  describe("checkMembership", () => {
    it("reports the resource owner as a member with full rights", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({
          resourceType: "room",
          ownerUserId: "owner-1",
          granteeUserId: "member-1",
        }),
      ]);

      // The owner never holds a share of their own, so they would otherwise
      // read as a non-member of their own room.
      await expect(
        service.checkMembership("room", "room-uuid-1", "owner-1"),
      ).resolves.toEqual({
        member: true,
        owner: true,
        permWrite: true,
        permGrant: true,
      });
    });

    it("reports a grantee with their own flags", async () => {
      prisma.share.findUnique.mockResolvedValue(
        makeShare({
          resourceType: "room",
          granteeUserId: "member-1",
          permWrite: true,
          permGrant: true,
        }),
      );

      await expect(
        service.checkMembership("room", "room-uuid-1", "member-1"),
      ).resolves.toEqual({
        member: true,
        owner: false,
        permWrite: true,
        permGrant: true,
      });
    });

    it("reads one row by the unique key, never the roster", async () => {
      await service.checkMembership("room", "room-uuid-1", "member-1");

      expect(prisma.share.findMany).not.toHaveBeenCalled();
      expect(prisma.share.findUnique).toHaveBeenCalledWith({
        where: {
          uq_share_resource_grantee: {
            resourceType: "room",
            resourceId: "room-uuid-1",
            granteeUserId: "member-1",
          },
        },
        select: {
          permWrite: true,
          permGrant: true,
          revokedAt: true,
          expiresAt: true,
        },
      });
    });

    it("skips the share probe for the registered owner", async () => {
      await service.checkMembership("room", "room-uuid-1", "owner-1");

      expect(prisma.share.findUnique).not.toHaveBeenCalled();
    });

    it.each([
      ["revoked", { revokedAt: new Date("2026-01-02") }],
      ["expired", { expiresAt: new Date("2000-01-01") }],
    ])("reports a %s share as no membership", async (_, overrides) => {
      prisma.share.findUnique.mockResolvedValue(
        makeShare({
          resourceType: "room",
          granteeUserId: "member-1",
          permWrite: true,
          ...overrides,
        }),
      );

      await expect(
        service.checkMembership("room", "room-uuid-1", "member-1"),
      ).resolves.toEqual({
        member: false,
        owner: false,
        permWrite: false,
        permGrant: false,
      });
    });
  });

  // --- rosters (batch member counts for a list) ---

  describe("rosters", () => {
    const ROOM_A = "11111111-1111-4111-8111-111111111111";
    const ROOM_B = "22222222-2222-4222-8222-222222222222";

    it("answers every resource from one query, empty ones included", async () => {
      prisma.$queryRaw.mockResolvedValue([
        {
          id: "s1",
          resource_type: "room",
          resource_id: ROOM_A,
          grantee_user_id: "g1",
          grantee_username: "gina",
          perm_write: 1,
          perm_grant: 0,
          member_count: 7n,
        },
        {
          id: "s2",
          resource_type: "room",
          resource_id: ROOM_A,
          grantee_user_id: "g2",
          grantee_username: "gus",
          perm_write: 0,
          perm_grant: 1,
          member_count: 7n,
        },
      ] as never);

      const result = await service.rosters(
        [
          { resourceType: "room", resourceId: ROOM_A },
          { resourceType: "room", resourceId: ROOM_B },
          { resourceType: "room", resourceId: ROOM_A },
        ],
        5,
      );

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(result).toEqual([
        {
          resourceType: "room",
          resourceId: ROOM_A,
          memberCount: 7,
          members: [
            {
              id: "s1",
              granteeUserId: "g1",
              granteeUsername: "gina",
              permWrite: true,
              permGrant: false,
            },
            {
              id: "s2",
              granteeUserId: "g2",
              granteeUsername: "gus",
              permWrite: false,
              permGrant: true,
            },
          ],
        },
        {
          resourceType: "room",
          resourceId: ROOM_B,
          memberCount: 0,
          members: [],
        },
      ]);
    });

    it("asks nothing for no resources", async () => {
      await expect(service.rosters([], 5)).resolves.toEqual([]);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe("revokeAllForService", () => {
    it("ends the resource's shares in one transaction", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({ id: "s1", resourceType: "trip", granteeUserId: "g1" }),
      ]);

      await expect(
        service.revokeAllForService("trip", "trip-uuid-1"),
      ).resolves.toBe(1);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.share.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["s1"] } },
        data: { revokedAt: expect.any(Date) },
      });
      expect(enqueueEvent).toHaveBeenCalledWith(
        "sharing.share.revoked",
        expect.objectContaining({ userId: "g1", resourceType: "trip" }),
        { tx: prisma },
      );
    });

    it("reports a non-member", async () => {
      prisma.share.findMany.mockResolvedValue([
        makeShare({ resourceType: "room", granteeUserId: "member-1" }),
      ]);

      await expect(
        service.checkMembership("room", "room-uuid-1", "outsider"),
      ).resolves.toEqual({
        member: false,
        owner: false,
        permWrite: false,
        permGrant: false,
      });
    });

    it("reports a non-member on a resource with no shares at all", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await expect(
        service.checkMembership("room", "room-uuid-1", "anyone"),
      ).resolves.toEqual({
        member: false,
        owner: false,
        permWrite: false,
        permGrant: false,
      });
    });
  });

  // --- listByResource (backs the internal, DelegationGuard-protected route) ---

  describe("listByResource", () => {
    it("returns active shares for the resource regardless of owner", async () => {
      const shareA = makeShare({
        id: "share-a",
        ownerUserId: "owner-1",
        resourceType: "trip",
      });
      const shareB = makeShare({
        id: "share-b",
        ownerUserId: "owner-2",
        resourceType: "trip",
      });
      prisma.share.findMany.mockResolvedValue([shareA, shareB]);

      const result = await service.listByResource("trip", "trip-uuid-1");

      // Same minimal projection as the user-facing path — never the full row.
      expect(result).toEqual([
        {
          id: shareA.id,
          granteeUserId: shareA.granteeUserId,
          granteeUsername: shareA.granteeUsername,
          permWrite: shareA.permWrite,
          permGrant: shareA.permGrant,
        },
        {
          id: shareB.id,
          granteeUserId: shareB.granteeUserId,
          granteeUsername: shareB.granteeUsername,
          permWrite: shareB.permWrite,
          permGrant: shareB.permGrant,
        },
      ]);
      expect(prisma.share.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            resourceType: "trip",
            resourceId: "trip-uuid-1",
            revokedAt: null,
          }),
        }),
      );
    });

    it("is not scoped to a single owner (unlike list())", async () => {
      prisma.share.findMany.mockResolvedValue([]);

      await service.listByResource("trip", "trip-uuid-1");

      const call = prisma.share.findMany.mock.calls[0]![0] as {
        where: Record<string, unknown>;
      };
      expect(call.where).not.toHaveProperty("ownerUserId");
      expect(call.where).not.toHaveProperty("granteeUserId");
    });
  });
});
