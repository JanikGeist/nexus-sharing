import {
  DelegationTokenService,
  resolveAuthzOptions,
} from "@janikgeist/nexus-authz";
import { UserResolverService } from "../src/user/user-resolver.service";

/** The claims of the delegation token a request was sent with. */
function claimsOf(init: RequestInit | undefined): Record<string, unknown> {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  const auth = headers["authorization"] ?? headers["Authorization"] ?? "";
  const payload = auth.slice(7).split(".")[1] ?? "";
  return JSON.parse(Buffer.from(payload, "base64url").toString()) as Record<
    string,
    unknown
  >;
}

function tokensFor(serviceName: string): DelegationTokenService {
  return new DelegationTokenService(
    resolveAuthzOptions({
      serviceName,
      secret: "test-secret-at-least-32-bytes-long!!",
      issuer: "http://auth.test",
    }),
  );
}

describe("UserResolverService", () => {
  afterEach(() => jest.restoreAllMocks());

  it("looks a username up in nexus-user with a token addressed to it", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "u-1", username: "alice" }), {
        status: 200,
      }),
    );

    await new UserResolverService(tokensFor("nexus-sharing")).resolveUsername(
      "alice",
    );

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/internal\/users\/lookup\?username=alice$/);
    expect(claimsOf(init)["aud"]).toBe("nexus-user");
  });
});
