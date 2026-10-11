import { Body, Controller, Param, Post, UseGuards } from "@nestjs/common";
import {
  CurrentIdentity,
  DelegatedIdentityGuard,
  type Identity,
} from "@janikgeist/nexus-authz";
import { AccessService } from "./access.service";
import { AccessTokenRequestDto } from "./dto/access-token-request.dto";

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
   * POST /public/:token/access-token
   * Unauthenticated — issues a resource access JWT for a public link.
   */
  @Post("public/:token/access-token")
  issuePublicLinkToken(@Param("token") token: string) {
    return this.access.issuePublicLinkAccessToken(token);
  }
}
