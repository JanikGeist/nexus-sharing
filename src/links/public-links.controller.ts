import { Controller, Get, Param } from '@nestjs/common';
import { LinksService } from './links.service';

export interface PublicLinkMetadata {
  resourceType: string;
  resourceId: string;
  message: string | null;
  expiresAt: string | null;
  permissions: {
    read: boolean;
    write: boolean;
    delete: boolean;
    modify: boolean;
  };
}

/**
 * Unauthenticated endpoints — no ForwardedIdentityGuard.
 * These routes are exempted from Traefik JWT validation via the sharing-public router rule.
 */
@Controller('public')
export class PublicLinksController {
  constructor(private readonly links: LinksService) {}

  @Get(':token')
  async resolve(@Param('token') token: string): Promise<PublicLinkMetadata> {
    const link = await this.links.resolve(token);
    return {
      resourceType: link.resourceType,
      resourceId: link.resourceId,
      message: link.message ?? null,
      expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
      permissions: {
        read: link.permRead,
        write: link.permWrite,
        delete: link.permDelete,
        modify: link.permModify,
      },
    };
  }
}
