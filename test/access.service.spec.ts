import {
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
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
    } as unknown as jest.Mocked<SharesService>;

    linksService = {
      resolve: jest.fn(),
    } as unknown as jest.Mocked<LinksService>;

    service = new AccessService(sharesService, linksService);
  });

  afterEach(() => {
    delete process.env["SHARING_JWT_SECRET"];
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

    it("throws ForbiddenException when no active share exists", async () => {
      sharesService.findActiveShareForGrantee.mockResolvedValue(null);

      await expect(
        service.issueShareAccessToken("grantee-1", "file", "file-uuid-1"),
      ).rejects.toThrow(ForbiddenException);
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
