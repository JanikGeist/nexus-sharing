import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

interface UserLookupResult {
  id: string;
  username: string;
}

@Injectable()
export class UserResolverService {
  /**
   * Resolves a username to a user ID by calling nexus-user's internal lookup
   * endpoint, authenticated with a short-lived HMAC delegation JWT.
   */
  async resolveUsername(username: string): Promise<UserLookupResult> {
    const token = this.mintDelegationJwt();
    const baseUrl = process.env['NEXUS_USER_INTERNAL_URL'] ?? 'http://nexus-user';

    const res = await fetch(
      `${baseUrl}/internal/users/lookup?username=${encodeURIComponent(username)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );

    if (res.status === 404) {
      throw new NotFoundException(`User "${username}" not found`);
    }

    if (!res.ok) {
      throw new InternalServerErrorException('Failed to resolve username from nexus-user');
    }

    return res.json() as Promise<UserLookupResult>;
  }

  private mintDelegationJwt(): string {
    const secret = process.env['INTERNAL_JWT_SECRET'];
    const issuer = process.env['INTERNAL_JWT_ISSUER'] ?? 'http://auth.localhost';

    if (!secret) {
      throw new InternalServerErrorException('INTERNAL_JWT_SECRET not configured');
    }

    return jwt.sign({ caller: 'nexus-sharing' }, secret, {
      algorithm: 'HS256',
      issuer,
      expiresIn: 60,
    });
  }
}
