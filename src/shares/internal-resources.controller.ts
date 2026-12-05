import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ServiceTokenGuard,
  type DelegatedRequest,
} from "@nexusofconstructs/authz";
import { mayDeclareOwner } from "./resource-types";
import { ResourceOwnerService } from "./resource-owner.service";
import { SharesService } from "./shares.service";
import { SetResourceOwnerDto } from "./dto/set-resource-owner.dto";
import { ClearResourceOwnerDto } from "./dto/clear-resource-owner.dto";

/**
 * Where ownership gets pushed in.
 *
 * Service-to-service only — never routed through Traefik (nexus-infra's
 * routers.yml has no rule for /internal/*), so a browser cannot reach it and
 * the ownership claims this service stores are only ever made by a service
 * holding its own Keycloak token (azp in ALLOWED_CALLERS), and only for the
 * resource types it owns (mayDeclareOwner). The owner is a body field: the
 * owning service states a fact about its own resource with its own authority,
 * as a Zanzibar-style relation write (TKT-125), not as the user.
 *
 * That is the entire reason the registry can be trusted where
 * `shares.owner_user_id` could not: the browser-facing POST /shares infers
 * nothing about ownership any more, it looks it up here.
 */
@Controller("internal/resources")
@UseGuards(ServiceTokenGuard)
export class InternalResourcesController {
  constructor(
    private readonly owners: ResourceOwnerService,
    private readonly shares: SharesService,
  ) {}

  @Put("owner")
  @HttpCode(HttpStatus.NO_CONTENT)
  async setOwner(
    @Req() req: DelegatedRequest,
    @Body() dto: SetResourceOwnerDto,
  ): Promise<void> {
    assertMayDeclare(req, dto.resourceType);
    await this.owners.set(dto.resourceType, dto.resourceId, dto.ownerUserId);
  }

  @Delete("owner")
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearOwner(
    @Req() req: DelegatedRequest,
    @Body() dto: ClearResourceOwnerDto,
  ): Promise<void> {
    assertMayDeclare(req, dto.resourceType);
    await this.owners.clear(dto.resourceType, dto.resourceId);
  }

  /**
   * Ends every share on a resource its owning service is deleting (a trip), in
   * one call rather than one per member. Only the service that may declare the
   * type's owner may do it: the same authority that says the resource exists
   * says it is gone.
   */
  @Delete("shares")
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeShares(
    @Req() req: DelegatedRequest,
    @Body() dto: ClearResourceOwnerDto,
  ): Promise<void> {
    assertMayDeclare(req, dto.resourceType);
    await this.shares.revokeAllForService(dto.resourceType, dto.resourceId);
  }
}

function assertMayDeclare(req: DelegatedRequest, resourceType: string): void {
  if (!mayDeclareOwner(req.delegation.caller, resourceType)) {
    throw new ForbiddenException(
      `${req.delegation.caller} may not declare the owner of a ${resourceType}`,
    );
  }
}
