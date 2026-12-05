import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { ServiceTokenClient } from "@nexusofconstructs/authz";

/** A share create must not hang on a stuck nexus-user. */
const LOOKUP_TIMEOUT_MS = 5000;

interface UserLookupResult {
  id: string;
  username: string;
}

@Injectable()
export class UserResolverService {
  constructor(private readonly tokens: ServiceTokenClient) {}

  /**
   * Resolves a username to a user ID by calling nexus-user's internal lookup
   * endpoint, authenticated with this service's own Keycloak token.
   */
  async resolveUsername(username: string): Promise<UserLookupResult> {
    const baseUrl =
      process.env["NEXUS_USER_INTERNAL_URL"] ?? "http://nexus-user";

    let res: Response;
    try {
      res = await fetch(
        `${baseUrl}/internal/users/lookup?username=${encodeURIComponent(username)}`,
        {
          headers: await this.tokens.authHeader("nexus-user"),
          signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
        },
      );
    } catch {
      // A timeout or a refused connection is nexus-user's fault, not the
      // caller's: the same answer as a 5xx from it.
      throw new InternalServerErrorException(
        "Failed to resolve username from nexus-user",
      );
    }

    if (res.status === 404) {
      throw new NotFoundException(`User "${username}" not found`);
    }

    if (!res.ok) {
      throw new InternalServerErrorException(
        "Failed to resolve username from nexus-user",
      );
    }

    return res.json() as Promise<UserLookupResult>;
  }
}
