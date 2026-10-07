import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Put,
  UseGuards,
} from "@nestjs/common";
import { DelegationGuard } from "@janikgeist/nexus-authz";
import { ResourceOwnerService } from "./resource-owner.service";
import { SetResourceOwnerDto } from "./dto/set-resource-owner.dto";
import { ClearResourceOwnerDto } from "./dto/clear-resource-owner.dto";

/**
 * Where ownership gets pushed in.
 *
 * Service-to-service only — never routed through Traefik (nexus-infra's
 * routers.yml has no rule for /internal/*), so a browser cannot reach it and
 * the ownership claims this service stores are only ever made by a service
 * holding a delegation token whose `caller` is in ALLOWED_CALLERS.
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
  async setOwner(@Body() dto: SetResourceOwnerDto): Promise<void> {
    await this.owners.set(dto.resourceType, dto.resourceId, dto.ownerUserId);
  }

  @Delete("owner")
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearOwner(@Body() dto: ClearResourceOwnerDto): Promise<void> {
    await this.owners.clear(dto.resourceType, dto.resourceId);
  }
}
