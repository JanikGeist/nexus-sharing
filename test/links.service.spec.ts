import {
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import type { DeepMockProxy } from "jest-mock-extended";
import { mockDeep } from "jest-mock-extended";
import { LinksService } from "../src/links/links.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { SharesService } from "../src/shares/shares.service";
import type { PublicLink } from "@prisma/client";

function makeLink(overrides: Partial<PublicLink> = {}): PublicLink {
  return {
    id: "link-1",
    token: "tok_abc123",
    resourceType: "file",
    resourceId: "file-uuid-1",
    ownerUserId: "owner-1",
    permRead: true,
    permWrite: false,
    permDelete: false,
    permModify: false,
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

describe("LinksService", () => {
  let service: LinksService;
  let prisma: DeepMockProxy<PrismaService>;
  let shares: DeepMockProxy<SharesService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    shares = mockDeep<SharesService>();
    shares.ownerOfRecord.mockResolvedValue("owner-1");
    service = new LinksService(
      prisma as unknown as PrismaService,
      shares as unknown as SharesService,
    );
  });

  // --- create ---

  describe("create", () => {
    it("refuses a link to someone else's file", async () => {
      // A link hands read/write/delete to whoever holds it, and nexus-files
      // trusts the token minted from it.
      shares.ownerOfRecord.mockResolvedValue("victim");

      await expect(
        service.create("attacker", {
          resourceType: "file",
          resourceId: "file-uuid-1",
          write: true,
          delete: true,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.publicLink.create).not.toHaveBeenCalled();
    });

    it("refuses a link to a resource nobody can vouch for", async () => {
      shares.ownerOfRecord.mockResolvedValue(null);

      await expect(
        service.create("owner-1", {
          resourceType: "folder",
          resourceId: "folder-uuid-1",
        }),
      ).rejects.toThrow("Cannot verify who owns this resource");
      expect(prisma.publicLink.create).not.toHaveBeenCalled();
    });

    it("creates a link with read-only permissions by default", async () => {
      const link = makeLink();
      prisma.publicLink.create.mockResolvedValue(link);

      const result = await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
      });

      expect(result).toEqual(link);
      expect(prisma.publicLink.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            permRead: true,
            permWrite: false,
            permDelete: false,
            permModify: false,
          }),
        }),
      );
    });

    it("generates a base64url token", async () => {
      const link = makeLink();
      prisma.publicLink.create.mockResolvedValue(link);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
      });

      const callArg = prisma.publicLink.create.mock.calls[0]?.[0];
      const token = (callArg as { data: { token: string } }).data.token;
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(token.length).toBeGreaterThan(30);
    });

    it("persists the message when provided", async () => {
      const link = makeLink({ message: "Public note" });
      prisma.publicLink.create.mockResolvedValue(link);

      const result = await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
        message: "Public note",
      });

      expect(result.message).toBe("Public note");
      expect(prisma.publicLink.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: "Public note" }),
        }),
      );
    });

    it("defaults message to null when omitted", async () => {
      const link = makeLink();
      prisma.publicLink.create.mockResolvedValue(link);

      await service.create("owner-1", {
        resourceType: "file",
        resourceId: "file-uuid-1",
      });

      expect(prisma.publicLink.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: null }),
        }),
      );
    });
  });

  // --- update ---

  describe("update", () => {
    it("updates the message", async () => {
      const link = makeLink();
      prisma.publicLink.findFirst.mockResolvedValue(link);
      prisma.publicLink.update.mockResolvedValue({
        ...link,
        message: "New note",
      });

      const result = await service.update("owner-1", "link-1", {
        message: "New note",
      });

      expect(result.message).toBe("New note");
      expect(prisma.publicLink.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: "New note" }),
        }),
      );
    });

    it("clears the message when given an empty string", async () => {
      const link = makeLink({ message: "old" });
      prisma.publicLink.findFirst.mockResolvedValue(link);
      prisma.publicLink.update.mockResolvedValue({ ...link, message: null });

      await service.update("owner-1", "link-1", { message: "" });

      expect(prisma.publicLink.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ message: null }),
        }),
      );
    });

    it("throws ForbiddenException when caller is not the owner", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(
        makeLink({ ownerUserId: "other-owner" }),
      );
      await expect(
        service.update("owner-1", "link-1", { message: "x" }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // --- resolve ---

  describe("resolve", () => {
    it("returns link when token is valid and not expired", async () => {
      const link = makeLink();
      prisma.publicLink.findFirst.mockResolvedValue(link);

      const result = await service.resolve("tok_abc123");
      expect(result).toEqual(link);
    });

    it("throws NotFoundException when token does not exist", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(null);
      await expect(service.resolve("nonexistent")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("throws NotFoundException when link is revoked (not returned by DB filter)", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(null);
      await expect(service.resolve("tok_abc123")).rejects.toThrow(
        NotFoundException,
      );
    });

    it("throws GoneException when link has expired", async () => {
      const pastDate = new Date(Date.now() - 1000);
      prisma.publicLink.findFirst.mockResolvedValue(
        makeLink({ expiresAt: pastDate }),
      );

      await expect(service.resolve("tok_abc123")).rejects.toThrow(
        GoneException,
      );
    });

    it("returns link when expiresAt is in the future", async () => {
      const futureDate = new Date(Date.now() + 60_000);
      const link = makeLink({ expiresAt: futureDate });
      prisma.publicLink.findFirst.mockResolvedValue(link);

      await expect(service.resolve("tok_abc123")).resolves.toEqual(link);
    });

    it("queries with revokedAt: null filter", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(null);
      await service.resolve("tok_abc123").catch(() => null);

      expect(prisma.publicLink.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            token: "tok_abc123",
            revokedAt: null,
          }),
        }),
      );
    });
  });

  // --- revoke ---

  describe("revoke", () => {
    it("sets revokedAt on the link", async () => {
      const link = makeLink();
      prisma.publicLink.findFirst.mockResolvedValue(link);
      prisma.publicLink.update.mockResolvedValue({
        ...link,
        revokedAt: new Date(),
      });

      await service.revoke("owner-1", "link-1");

      expect(prisma.publicLink.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "link-1" },
          data: expect.objectContaining({ revokedAt: expect.any(Date) }),
        }),
      );
    });

    it("throws ForbiddenException when caller is not the owner", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(
        makeLink({ ownerUserId: "other-owner" }),
      );
      await expect(service.revoke("owner-1", "link-1")).rejects.toThrow(
        ForbiddenException,
      );
    });

    it("throws NotFoundException when link does not exist", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(null);
      await expect(service.revoke("owner-1", "link-1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // --- get ---

  describe("get", () => {
    it("returns link when owned by user", async () => {
      const link = makeLink();
      prisma.publicLink.findFirst.mockResolvedValue(link);
      await expect(service.get("owner-1", "link-1")).resolves.toEqual(link);
    });

    it("throws ForbiddenException when link belongs to another user", async () => {
      prisma.publicLink.findFirst.mockResolvedValue(
        makeLink({ ownerUserId: "other-owner" }),
      );
      await expect(service.get("owner-1", "link-1")).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe("removeAllForUser", () => {
    it("deletes every link the user created", async () => {
      prisma.publicLink.deleteMany.mockResolvedValue({ count: 2 });

      await expect(service.removeAllForUser("gone")).resolves.toBe(2);

      expect(prisma.publicLink.deleteMany).toHaveBeenCalledWith({
        where: { ownerUserId: "gone" },
      });
    });
  });

  describe("revokeAllForResource", () => {
    it("revokes every active link to the resource", async () => {
      prisma.publicLink.updateMany.mockResolvedValue({ count: 3 });

      await expect(
        service.revokeAllForResource("file", "file-1"),
      ).resolves.toBe(3);

      expect(prisma.publicLink.updateMany).toHaveBeenCalledWith({
        where: { resourceType: "file", resourceId: "file-1", revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });
});
