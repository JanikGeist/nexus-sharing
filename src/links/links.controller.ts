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
} from '@nestjs/common';
import { ForwardedIdentityGuard } from '../authz/forwarded-identity.guard';
import { CurrentIdentity } from '../authz/identity.decorator';
import type { Identity } from '../authz/identity';
import { LinksService } from './links.service';
import { CreateLinkDto } from './dto/create-link.dto';
import { UpdateLinkDto } from './dto/update-link.dto';
import { ListLinksQueryDto } from './dto/list-links-query.dto';

@Controller('links')
@UseGuards(ForwardedIdentityGuard)
export class LinksController {
  constructor(private readonly links: LinksService) {}

  @Post()
  create(@CurrentIdentity() identity: Identity, @Body() dto: CreateLinkDto) {
    return this.links.create(identity.userId, dto);
  }

  @Get()
  list(@CurrentIdentity() identity: Identity, @Query() query: ListLinksQueryDto) {
    return this.links.list(identity.userId, query);
  }

  @Get(':id')
  get(@CurrentIdentity() identity: Identity, @Param('id') id: string) {
    return this.links.get(identity.userId, id);
  }

  @Patch(':id')
  update(
    @CurrentIdentity() identity: Identity,
    @Param('id') id: string,
    @Body() dto: UpdateLinkDto,
  ) {
    return this.links.update(identity.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@CurrentIdentity() identity: Identity, @Param('id') id: string) {
    return this.links.revoke(identity.userId, id);
  }
}
