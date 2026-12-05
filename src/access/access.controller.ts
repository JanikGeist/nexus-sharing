import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  CurrentIdentity,
  DelegatedIdentityGuard,
  ForwardedIdentityGuard,
  type Identity,
} from "@nexusofconstructs/authz";
import { AccessService } from "./access.service";
import { AccessTokenRequestDto } from "./dto/access-token-request.dto";
import { AccessTokensRequestDto } from "./dto/access-tokens-request.dto";

@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  /**
   * POST /shares/access-token
   * Authenticated — issues a resource access JWT for a user-to-user share.
   * nexus-vacations also calls it as the user (exchanged token, TKT-125).
   */
  @Post("shares/access-token")
  @UseGuards(DelegatedIdentityGuard)
  issueShareToken(
    @CurrentIdentity() identity: Identity,
    @Body() dto: AccessTokenRequestDto,
  ) {
    return this.access.issueShareAccessToken(
      identity.userId,
      dto.resourceType,
      dto.resourceId,
    );
  }

  /**
   * POST /shares/access-tokens
   * Browser session only. The batch form of the route above, for the "Shared
   * with me" list: tokens for up to 200 resources in one call. A resource not
   * shared with the caller is left out of the answer rather than failing it.
   * A read: it creates nothing, so it answers 200.
   */
  @Post("shares/access-tokens")
  @HttpCode(HttpStatus.OK)
  @UseGuards(ForwardedIdentityGuard)
  async issueShareTokens(
    @CurrentIdentity() identity: Identity,
    @Body() dto: AccessTokensRequestDto,
  ) {
    const items = await this.access.issueShareAccessTokens(
      identity.userId,
      dto.resources,
    );
    return { items, nextCursor: null };
  }

  /**
   * POST /public/:token/access-token
   * Unauthenticated — issues a resource access JWT for a public link.
   */
  @Post("public/:token/access-token")
  issuePublicLinkToken(@Param("token") token: string) {
    return this.access.issuePublicLinkAccessToken(token);
  }
}
