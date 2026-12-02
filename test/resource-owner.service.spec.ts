import type { DeepMockProxy } from "jest-mock-extended";
import { mockDeep } from "jest-mock-extended";
import { ResourceOwnerService } from "../src/shares/resource-owner.service";
import type { PrismaService } from "../src/prisma/prisma.service";

describe("ResourceOwnerService", () => {
  let service: ResourceOwnerService;
  let prisma: DeepMockProxy<PrismaService>;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    service = new ResourceOwnerService(prisma as unknown as PrismaService);
  });

  describe("set", () => {
    it("upserts on the compound id so a re-assertion is not an error", async () => {
      await service.set("trip", "trip-1", "owner-1");

      expect(prisma.resourceOwner.upsert).toHaveBeenCalledWith({
        where: {
          resourceType_resourceId: {
            resourceType: "trip",
            resourceId: "trip-1",
          },
        },
        create: {
          resourceType: "trip",
          resourceId: "trip-1",
          ownerUserId: "owner-1",
        },
        update: { ownerUserId: "owner-1" },
      });
    });
  });

  describe("clear", () => {
    it("deletes by filter, so clearing an absent row is success", async () => {
      // Every caller deletes best-effort and may retry, so this has to be safe
      // to call twice rather than raising P2025 the second time.
      prisma.resourceOwner.deleteMany.mockResolvedValue({ count: 0 });

      await expect(service.clear("trip", "gone")).resolves.toBeUndefined();
      expect(prisma.resourceOwner.deleteMany).toHaveBeenCalledWith({
        where: { resourceType: "trip", resourceId: "gone" },
      });
    });
  });

  describe("removeAllForUser", () => {
    it("forgets every resource the user owned", async () => {
      prisma.resourceOwner.deleteMany.mockResolvedValue({ count: 2 });

      await expect(service.removeAllForUser(prisma, "sub-1")).resolves.toBe(2);
      expect(prisma.resourceOwner.deleteMany).toHaveBeenCalledWith({
        where: { ownerUserId: "sub-1" },
      });
    });
  });

  describe("ownerOf", () => {
    it("returns the registered owner", async () => {
      prisma.resourceOwner.findUnique.mockResolvedValue({
        ownerUserId: "owner-1",
      } as never);

      await expect(service.ownerOf("trip", "trip-1")).resolves.toBe("owner-1");
    });

    it("returns null for a resource nobody has registered", async () => {
      prisma.resourceOwner.findUnique.mockResolvedValue(null);

      await expect(service.ownerOf("trip", "trip-1")).resolves.toBeNull();
    });
  });
});
