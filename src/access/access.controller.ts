import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ForwardedIdentityGuard } from '../authz/forwarded-identity.guard';
import { CurrentIdentity } from '../authz/identity.decorator';
import type { Identity } from '../authz/identity';
import { AccessService } from './access.service';
import { AccessTokenRequestDto } from './dto/access-token-request.dto';

@Controller()
export class AccessController {
  constructor(private readonly access: AccessService) {}

  /**
   * POST /shares/access-token
   * Authenticated — issues a resource access JWT for a user-to-user share.
   */
  @Post('shares/access-token')
  @UseGuards(ForwardedIdentityGuard)
  issueShareToken(
    @CurrentIdentity() identity: Identity,
    @Body() dto: AccessTokenRequestDto,
  ) {
    return this.access.issueShareAccessToken(identity.userId, dto.resourceType, dto.resourceId);
  }

  /**
   * POST /public/:token/access-token
   * Unauthenticated — issues a resource access JWT for a public link.
   */
  @Post('public/:token/access-token')
  issuePublicLinkToken(@Param('token') token: string) {
    return this.access.issuePublicLinkAccessToken(token);
  }
}
