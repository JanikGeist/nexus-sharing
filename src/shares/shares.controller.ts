import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  CurrentIdentity,
  DelegatedIdentityGuard,
  ForwardedIdentityGuard,
  type Identity,
} from "@nexusofconstructs/authz";
import { SharesService } from "./shares.service";
import { CreateShareDto } from "./dto/create-share.dto";
import { UpdateShareDto } from "./dto/update-share.dto";
import { ListSharesQueryDto } from "./dto/list-shares-query.dto";
import { ListMembersQueryDto } from "./dto/list-members-query.dto";

/**
 * The caller's own shares. Routes nexus-vacations also calls as the user, with a
 * token it exchanged for them (TKT-125), take `DelegatedIdentityGuard`; the rest
 * only the browser's token.
 */
@Controller("shares")
export class SharesController {
  constructor(private readonly shares: SharesService) {}

  @Post()
  @UseGuards(ForwardedIdentityGuard)
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateShareDto) {
    return this.shares.create(identity.userId, dto);
  }

  @Get()
  @UseGuards(ForwardedIdentityGuard)
  list(
    @CurrentIdentity() identity: Identity,
    @Query() query: ListSharesQueryDto,
  ) {
    return this.shares.list(identity.userId, query);
  }

  @Get("granted")
  @UseGuards(DelegatedIdentityGuard)
  listGranted(
    @CurrentIdentity() identity: Identity,
    @Query() query: ListSharesQueryDto,
  ) {
    return this.shares.listGranted(identity.userId, query);
  }

  /**
   * Who else a collaborative resource is shared with, authorised by the
   * caller's own session rather than a service token. Declared before the
   * `:id` route so "members" is not captured as a share id.
   */
  @Get("members")
  @UseGuards(DelegatedIdentityGuard)
  listMembers(
    @CurrentIdentity() identity: Identity,
    @Query() query: ListMembersQueryDto,
  ) {
    return this.shares.listMembersForGrantee(
      identity.userId,
      query.resourceType,
      query.resourceId,
    );
  }

  @Get(":id")
  @UseGuards(DelegatedIdentityGuard)
  get(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.shares.get(identity.userId, id);
  }

  @Patch(":id")
  @UseGuards(ForwardedIdentityGuard)
  update(
    @CurrentIdentity() identity: Identity,
    @Param("id") id: string,
    @Body() dto: UpdateShareDto,
  ) {
    return this.shares.update(identity.userId, id, dto);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(DelegatedIdentityGuard)
  revoke(@CurrentIdentity() identity: Identity, @Param("id") id: string) {
    return this.shares.revoke(identity.userId, id);
  }
}
