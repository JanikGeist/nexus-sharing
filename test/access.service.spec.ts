import { GoneException, NotFoundException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import { AccessService } from "../src/access/access.service";
import type { SharesService } from "../src/shares/shares.service";
import type { LinksService } from "../src/links/links.service";
import type { Share, PublicLink } from "@prisma/client";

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
    createdAt: new Date(),
    updatedAt: new Date(),
    revokedAt: null,
    ...overrides,
  };
}

function makeLink(overrides: Partial<PublicLink> = {}): PublicLink {
  return {
    id: "link-1",
    token: "tok_abc",
    resourceType: "file",
    resourceId: "file-uuid-1",
    ownerUserId: "owner-1",
    permRead: true,
    permWrite: true,
    permDelete: false,
    permModify: false,
    notifyOnUpload: false,
    notifyOnDelete: true,
    notifyOnModify: false,
    notifyChannels: "[]",
    notifyRateLimits: "{}",
    message: null,
    expiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    revokedAt: null,
    ...overrides,
  };
}

const SHARING_SECRET = "test-sharing-secret-32-bytes-long!!";

describe("AccessService", () => {
  let service: AccessService;
  let sharesService: jest.Mocked<SharesService>;
  let linksService: jest.Mocked<LinksService>;

  beforeEach(() => {
    process.env["SHARING_JWT_SECRET"] = SHARING_SECRET;

    sharesService = {
      findActiveShareForGrantee: jest.fn(),
      findActiveSharesForGrantee: jest.fn(),
      ownersOfRecord: jest.fn(),
      // owner-1 registered the resource, as on makeShare() and makeLink().
      ownerOfRecord: jest.fn().mockResolvedValue("owner-1"),
    } as unknown as jest.Mocked<SharesService>;

    linksService = {
      resolve: jest.fn(),
    } as unknown as jest.Mocked<LinksService>;

    service = new AccessService(sharesService, linksService);
  });

  afterEach(() => {
    delete process.env["SHARING_JWT_SECRET"];
  });

  // --- issueShareAccessTokens ---

  describe("issueShareAccessTokens", () => {
    it("issues one token per held share and leaves out the rest", async () => {
      sharesService.findActiveSharesForGrantee.mockResolvedValue([
        makeShare({ resourceId: "a", permWrite: true }),
        makeShare({ resourceId: "b", resourceType: "folder" }),
        makeShare({ resourceId: "no-owner" }),
      ]);
      sharesService.ownersOfRecord.mockResolvedValue(
        new Map([
          ["file:a", "owner-1"],
          ["folder:b", "owner-1"],
        ]),
      );

      const result = await service.issueShareAccessTokens("grantee-1", [
        { resourceType: "file", resourceId: "a" },
        { resourceType: "folder", resourceId: "b" },
        { resourceType: "file", resourceId: "not-shared" },
      ]);

      expect(result.map((r) => r.resourceId)).toEqual(["a", "b"]);
      expect(result[0]!.permissions.write).toBe(true);
      const decoded = jwt.verify(result[1]!.accessToken, SHARING_SECRET, {
        issuer: "nexus-sharing",
      }) as jwt.JwtPayload;
      expect(decoded["sub"]).toBe("b");
      expect(decoded["resourceType"]).toBe("folder");
      expect(decoded["ownerUserId"]).toBe("owner-1");
      expect(decoded["actorId"]).toBe("grantee-1");
    });

    it("asks once, with duplicates folded", async () => {
      sharesService.findActiveSharesForGrantee.mockResolvedValue([]);
      sharesService.ownersOfRecord.mockResolvedValue(new Map());
      const ref = { resourceType: "file", resourceId: "a" };

      expect(
        await service.issueShareAccessTokens("grantee-1", [ref, ref]),
      ).toEqual([]);
      expect(sharesService.findActiveSharesForGrantee).toHaveBeenCalledWith(
        "grantee-1",
        [ref],
      );
    });
  });

  // --- issueShareAccessToken ---

  describe("issueShareAccessToken", () => {
    it("returns a valid access JWT for an active share", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(makeShare());

      const result = await service.issueShareAccessToken(
        "grantee-1",
        "file",
        "file-uuid-1",
      );

      expect(result.resourceType).toBe("file");
      expect(result.resourceId).toBe("file-uuid-1");
      expect(result.expiresIn).toBe(300);
      expect(result.permissions).toEqual({
        read: true,
        write: false,
        delete: false,
        modify: false,
      });

      const decoded = jwt.verify(result.accessToken, SHARING_SECRET, {
        issuer: "nexus-sharing",
      }) as jwt.JwtPayload;
      expect(decoded["sub"]).toBe("file-uuid-1");
      expect(decoded["resourceType"]).toBe("file");
      expect(decoded["permissions"]).toEqual({
        read: true,
        write: false,
        delete: false,
        modify: false,
      });
    });

    it("reflects write/delete/modify permissions from the share", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(
        makeShare({ permWrite: true, permDelete: true, permModify: true }),
      );

      const result = await service.issueShareAccessToken(
        "grantee-1",
        "file",
        "file-uuid-1",
      );
      expect(result.permissions).toEqual({
        read: true,
        write: true,
        delete: true,
        modify: true,
      });
    });

    it("throws NotFoundException when no active share exists", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(null);

      await expect(
        service.issueShareAccessToken("grantee-1", "file", "file-uuid-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("signs with SHARING_JWT_SECRET, not INTERNAL_JWT_SECRET", async () => {
      process.env["INTERNAL_JWT_SECRET"] = "internal-secret-different";
      sharesService.findActiveShareForGrantee.mockResolvedValue(makeShare());

      const result = await service.issueShareAccessToken(
        "grantee-1",
        "file",
        "file-uuid-1",
      );

      // Should verify with SHARING_SECRET
      expect(() =>
        jwt.verify(result.accessToken, SHARING_SECRET, {
          issuer: "nexus-sharing",
        }),
      ).not.toThrow();

      // Should NOT verify with INTERNAL_JWT_SECRET
      expect(() =>
        jwt.verify(result.accessToken, "internal-secret-different", {
          issuer: "nexus-sharing",
        }),
      ).toThrow();

      delete process.env["INTERNAL_JWT_SECRET"];
    });

    it("issues JWT with issuer nexus-sharing", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(makeShare());

      const result = await service.issueShareAccessToken(
        "grantee-1",
        "file",
        "file-uuid-1",
      );
      const decoded = jwt.decode(result.accessToken) as jwt.JwtPayload;
      expect(decoded["iss"]).toBe("nexus-sharing");
    });
  });

  // --- issuePublicLinkAccessToken ---

  describe("owner of record (TKT-116)", () => {
    function claims(token: string): { ownerUserId?: string } {
      return jwt.verify(token, SHARING_SECRET) as { ownerUserId?: string };
    }

    it("puts the owner of record in a share token, not the share's stamp", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(
        makeShare({ ownerUserId: "forger" }),
      );

      const result = await service.issueShareAccessToken(
        "grantee-1",
        "file",
        "file-uuid-1",
      );

      expect(claims(result.accessToken).ownerUserId).toBe("owner-1");
    });

    it("refuses a share token for a resource nobody registered", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(makeShare());
      sharesService.ownerOfRecord.mockResolvedValue(null);

      await expect(
        service.issueShareAccessToken("grantee-1", "file", "file-uuid-1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("stops honouring a link made by someone who isn't the owner", async () => {
      linksService.resolve.mockResolvedValue(
        makeLink({ ownerUserId: "forger" }),
      );

      await expect(
        service.issuePublicLinkAccessToken("tok_abc"),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("issuePublicLinkAccessToken", () => {
    it("returns a valid access JWT for a public link", async () => {
      linksService.resolve.mockResolvedValue(makeLink());

      const result = await service.issuePublicLinkAccessToken("tok_abc");

      expect(result.resourceType).toBe("file");
      expect(result.resourceId).toBe("file-uuid-1");
      expect(result.permissions).toEqual({
        read: true,
        write: true,
        delete: false,
        modify: false,
      });

      const decoded = jwt.verify(result.accessToken, SHARING_SECRET, {
        issuer: "nexus-sharing",
      }) as jwt.JwtPayload;
      expect(decoded["sub"]).toBe("file-uuid-1");
    });

    it("propagates NotFoundException from LinksService when token not found", async () => {
      linksService.resolve.mockRejectedValue(
        new NotFoundException("Public link not found"),
      );

      await expect(
        service.issuePublicLinkAccessToken("bad_token"),
      ).rejects.toThrow(NotFoundException);
    });

    it("propagates GoneException from LinksService when link expired", async () => {
      linksService.resolve.mockRejectedValue(
        new GoneException("Public link has expired"),
      );

      await expect(
        service.issuePublicLinkAccessToken("expired_token"),
      ).rejects.toThrow(GoneException);
    });
  });
});
