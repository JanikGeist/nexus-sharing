import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { Identity } from './identity';
import { parseRolesHeader } from './identity';

/**
 * Reads X-User-* headers injected by the Traefik JWT plugin and attaches
 * the parsed identity to the request. Must be used on all JWT-protected routes.
 * External spoofing is prevented by Traefik's strip-user-headers middleware.
 */
@Injectable()
export class ForwardedIdentityGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request & { identity: Identity }>();

    const userId = req.headers['x-user-id'];
    if (!userId || typeof userId !== 'string' || userId === '') {
      throw new UnauthorizedException('Missing identity headers');
    }

    const email =
      typeof req.headers['x-user-email'] === 'string' ? req.headers['x-user-email'] : '';
    const username =
      typeof req.headers['x-user-username'] === 'string' ? req.headers['x-user-username'] : '';
    const rolesHeader =
      typeof req.headers['x-user-roles'] === 'string' ? req.headers['x-user-roles'] : '';

    req.identity = {
      userId,
      email,
      username,
      roles: parseRolesHeader(rolesHeader),
    };

    return true;
  }
}
