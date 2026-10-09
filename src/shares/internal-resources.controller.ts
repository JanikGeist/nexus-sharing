import {
  BadRequestException,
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
import { isUUID } from "class-validator";
import {
  DelegatedUserId,
  DelegationGuard,
  type DelegatedRequest,
} from "@janikgeist/nexus-authz";
import { mayDeclareOwner } from "./resource-types";
import { ResourceOwnerService } from "./resource-owner.service";
import { SetResourceOwnerDto } from "./dto/set-resource-owner.dto";
import { ClearResourceOwnerDto } from "./dto/clear-resource-owner.dto";

/**
 * Where ownership gets pushed in.
 *
 * Service-to-service only — never routed through Traefik (nexus-infra's
 * routers.yml has no rule for /internal/*), so a browser cannot reach it and
 * the ownership claims this service stores are only ever made by a service
 * holding a delegation token whose `caller` is in ALLOWED_CALLERS. The owner is
 * that token's `sub`, so it is signed together with the caller.
 *
 * That is the entire reason the registry can be trusted where
 * `shares.owner_user_id` could not: the browser-facing POST /shares infers
 * nothing about ownership any more, it looks it up here.
 */
@Controller("internal/resources")
@UseGuards(DelegationGuard)
export class InternalResourcesController {
  constructor(private readonly owners: ResourceOwnerService) {}

  @Put("owner")
  @HttpCode(HttpStatus.NO_CONTENT)
  async setOwner(
    @Req() req: DelegatedRequest,
    @DelegatedUserId() ownerUserId: string,
    @Body() dto: SetResourceOwnerDto,
  ): Promise<void> {
    assertMayDeclare(req, dto.resourceType);
    if (!isUUID(ownerUserId)) {
      throw new BadRequestException("The token's sub is not a user id");
    }
    await this.owners.set(dto.resourceType, dto.resourceId, ownerUserId);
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
}

function assertMayDeclare(req: DelegatedRequest, resourceType: string): void {
  if (!mayDeclareOwner(req.delegation.caller, resourceType)) {
    throw new ForbiddenException(
      `${req.delegation.caller} may not declare the owner of a ${resourceType}`,
    );
  }
}
