import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import type { PublicLink, Share } from "@prisma/client";
import { SharesService } from "../shares/shares.service";
import { LinksService } from "../links/links.service";

export interface Permissions {
  read: boolean;
  write: boolean;
  delete: boolean;
  modify: boolean;
}

export interface AccessTokenResponse {
  accessToken: string;
  expiresIn: number;
  resourceType: string;
  resourceId: string;
  permissions: Permissions;
}

const ACCESS_JWT_TTL_SECONDS = 300;

@Injectable()
export class AccessService {
  constructor(
    private readonly shares: SharesService,
    private readonly links: LinksService,
  ) {}

  /**
   * Issues a short-lived access JWT for a user-to-user share.
   * The JWT is signed with SHARING_JWT_SECRET — a secret dedicated to resource
   * access tokens, separate from INTERNAL_JWT_SECRET (used for delegation JWTs).
   */
  async issueShareAccessToken(
    requestingUserId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<AccessTokenResponse> {
    const share = await this.shares.findActiveShareForGrantee(
      requestingUserId,
      resourceType,
      resourceId,
    );

    if (!share) {
      throw new ForbiddenException("No active share for this resource");
    }

    const permissions = this.permissionsFromShare(share);
    const notifyChannels = this.parseChannels(share.notifyChannels);
    const notifyRateLimits = this.parseRateLimits(share.notifyRateLimits);
    const accessToken = this.mintAccessToken(
      resourceType,
      resourceId,
      permissions,
      {
        shareId: share.id,
        actorId: requestingUserId,
        actorUsername: share.granteeUsername,
        ownerUserId: share.ownerUserId,
        notifyOnUpload: share.notifyOnUpload,
        notifyOnDelete: share.notifyOnDelete,
        notifyOnModify: share.notifyOnModify,
        notifyChannels,
        notifyRateLimits,
      },
    );

    return {
      accessToken,
      expiresIn: ACCESS_JWT_TTL_SECONDS,
      resourceType,
      resourceId,
      permissions,
    };
  }

  /**
   * Issues a short-lived access JWT for a public link.
   * The JWT is signed with SHARING_JWT_SECRET.
   */
  async issuePublicLinkAccessToken(
    token: string,
  ): Promise<AccessTokenResponse> {
    const link = await this.links.resolve(token);
    const permissions = this.permissionsFromLink(link);
    const notifyChannels = this.parseChannels(link.notifyChannels);
    const notifyRateLimits = this.parseRateLimits(link.notifyRateLimits);
    const accessToken = this.mintAccessToken(
      link.resourceType,
      link.resourceId,
      permissions,
      {
        shareId: link.id,
        ownerUserId: link.ownerUserId,
        notifyOnUpload: link.notifyOnUpload,
        notifyOnDelete: link.notifyOnDelete,
        notifyOnModify: link.notifyOnModify,
        notifyChannels,
        notifyRateLimits,
      },
    );

    return {
      accessToken,
      expiresIn: ACCESS_JWT_TTL_SECONDS,
      resourceType: link.resourceType,
      resourceId: link.resourceId,
      permissions,
    };
  }

  private mintAccessToken(
    resourceType: string,
    resourceId: string,
    permissions: Permissions,
    extra: {
      shareId?: string;
      actorId?: string;
      actorUsername?: string;
      ownerUserId: string;
      notifyOnUpload?: boolean;
      notifyOnDelete?: boolean;
      notifyOnModify?: boolean;
      notifyChannels?: string[];
      notifyRateLimits?: Record<string, number | null>;
    } = { ownerUserId: "" },
  ): string {
    const secret = process.env["SHARING_JWT_SECRET"];
    if (!secret)
      throw new InternalServerErrorException(
        "Sharing JWT secret not configured",
      );

    return jwt.sign({ resourceType, permissions, ...extra }, secret, {
      algorithm: "HS256",
      subject: resourceId,
      issuer: "nexus-sharing",
      expiresIn: ACCESS_JWT_TTL_SECONDS,
    });
  }

  private parseRateLimits(raw: string): Record<string, number | null> {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }

  private parseChannels(raw: string): string[] {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private permissionsFromShare(share: Share): Permissions {
    return {
      read: share.permRead,
      write: share.permWrite,
      delete: share.permDelete,
      modify: share.permModify,
    };
  }

  private permissionsFromLink(link: PublicLink): Permissions {
    return {
      read: link.permRead,
      write: link.permWrite,
      delete: link.permDelete,
      modify: link.permModify,
    };
  }
}
