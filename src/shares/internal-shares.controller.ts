import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ServiceTokenGuard } from "@nexusofconstructs/authz";
import { SharesService } from "./shares.service";
import { InternalListSharesQueryDto } from "./dto/internal-list-shares-query.dto";
import { InternalMembershipQueryDto } from "./dto/internal-membership-query.dto";
import { InternalGrantedQueryDto } from "./dto/internal-granted-query.dto";
import { InternalGrantDto } from "./dto/internal-grant.dto";
import { InternalUpdateGrantDto } from "./dto/internal-update-grant.dto";
import { InternalRevokeDto } from "./dto/internal-revoke.dto";
import { InternalRostersDto } from "./dto/internal-rosters.dto";

/** Members returned per resource by the batch roster unless asked otherwise. */
const DEFAULT_FIRST_MEMBERS = 5;

/**
 * Service-to-service only — never routed through Traefik (see nexus-infra's
 * routers.yml; there is no rule for /internal/*, same as nexus-notifications'
 * /internal/notifications). Guarded by ServiceTokenGuard's Keycloak-issued,
 * ALLOWED_CALLERS-checked token instead of ForwardedIdentityGuard, since the
 * caller here is a trusted internal service, not a browser session.
 */
@Controller("internal/shares")
@UseGuards(ServiceTokenGuard)
export class InternalSharesController {
  constructor(private readonly shares: SharesService) {}

  @Get()
  list(@Query() query: InternalListSharesQueryDto) {
    return this.shares.listByResource(query.resourceType, query.resourceId);
  }

  /**
   * Declared before nothing in particular, but kept distinct from the listing
   * above because callers use it per request: nexus-realtime authorizes a topic
   * subscription and every message send through here.
   */
  @Get("check")
  check(@Query() query: InternalMembershipQueryDto) {
    return this.shares.checkMembership(
      query.resourceType,
      query.resourceId,
      query.userId,
    );
  }

  /**
   * Member count and first few members of many resources in one call, for a
   * caller rendering a list (nexus-realtime's room list). A POST because the
   * resources go in the body; it reads only, and changes nothing.
   */
  @Post("rosters")
  @HttpCode(HttpStatus.OK)
  async rosters(@Body() dto: InternalRostersDto) {
    const items = await this.shares.rosters(
      dto.resources,
      dto.firstMembers ?? DEFAULT_FIRST_MEMBERS,
    );
    return { items, nextCursor: null };
  }

  /** What one user holds, rather than who holds one resource. */
  @Get("granted")
  granted(@Query() query: InternalGrantedQueryDto) {
    return this.shares.listGrantedTo(query.userId, query.resourceType);
  }

  /**
   * Grant on behalf of a service that has already authorised the acting user.
   * Restricted to group resource types (see the DTO): a service must not be
   * able to mint itself access to somebody's files this way.
   */
  @Post()
  grant(@Body() dto: InternalGrantDto) {
    return this.shares.grantForService(dto);
  }

  /** Changes an existing member's flags; the grant above refuses an active share. */
  @Patch()
  update(@Body() dto: InternalUpdateGrantDto) {
    return this.shares.updateForService(dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@Body() dto: InternalRevokeDto) {
    return this.shares.revokeForService(
      dto.resourceType,
      dto.resourceId,
      dto.granteeUserId,
    );
  }
}
