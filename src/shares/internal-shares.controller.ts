import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DelegationGuard } from '../authz/delegation.guard';
import { SharesService } from './shares.service';
import { InternalListSharesQueryDto } from './dto/internal-list-shares-query.dto';

/**
 * Service-to-service only — never routed through Traefik (see nexus-infra's
 * routers.yml; there is no rule for /internal/*, same as nexus-notifications'
 * /internal/notifications). Guarded by DelegationGuard's HMAC-signed,
 * ALLOWED_CALLERS-checked token instead of ForwardedIdentityGuard, since the
 * caller here is a trusted internal service, not a browser session.
 */
@Controller('internal/shares')
@UseGuards(DelegationGuard)
export class InternalSharesController {
  constructor(private readonly shares: SharesService) {}

  @Get()
  list(@Query() query: InternalListSharesQueryDto) {
    return this.shares.listByResource(query.resourceType, query.resourceId);
  }
}
