import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { ServiceTokenClient } from "@janikgeist/nexus-authz";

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

    const res = await fetch(
      `${baseUrl}/internal/users/lookup?username=${encodeURIComponent(username)}`,
      {
        headers: await this.tokens.authHeader("nexus-user"),
      },
    );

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
