import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { Identity } from './identity';
import { parseRolesHeader } from './identity';

/**
 * Reads X-Auth-Request-* headers injected by Traefik forwardAuth (oauth2-proxy) and attaches
 * the parsed identity to the request. Must be used on all JWT-protected routes.
 * External spoofing is prevented by Traefik's strip-user-headers middleware.
 */
@Injectable()
export class ForwardedIdentityGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request & { identity: Identity }>();

    const userId = req.headers['x-auth-request-user'];
    if (!userId || typeof userId !== 'string' || userId === '') {
      throw new UnauthorizedException('Missing identity headers');
    }

    const email =
      typeof req.headers['x-auth-request-email'] === 'string'
        ? req.headers['x-auth-request-email']
        : '';
    const username =
      typeof req.headers['x-auth-request-preferred-username'] === 'string'
        ? req.headers['x-auth-request-preferred-username']
        : '';
    const rolesHeader =
      typeof req.headers['x-auth-request-groups'] === 'string'
        ? req.headers['x-auth-request-groups']
        : '';

    req.identity = {
      userId,
      email,
      username,
      roles: parseRolesHeader(rolesHeader),
    };

    return true;
  }
}
