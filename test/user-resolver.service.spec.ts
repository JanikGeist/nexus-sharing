import { InternalServerErrorException } from "@nestjs/common";
import { fakeServiceTokens } from "@nexusofconstructs/authz/testing";
import { UserResolverService } from "../src/user/user-resolver.service";

describe("UserResolverService", () => {
  afterEach(() => jest.restoreAllMocks());

  it("looks a username up in nexus-user with a token addressed to it", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "u-1", username: "alice" }), {
        status: 200,
      }),
    );

    const tokens = fakeServiceTokens();
    await new UserResolverService(tokens).resolveUsername("alice");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/internal\/users\/lookup\?username=alice$/);
    expect(tokens.audienceOf(init?.headers)).toBe("nexus-user");
  });

  it("bounds the lookup and reports a stuck nexus-user as a server error", async () => {
    const fetchMock = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new DOMException("timed out", "TimeoutError"));

    await expect(
      new UserResolverService(fakeServiceTokens()).resolveUsername("alice"),
    ).rejects.toThrow(InternalServerErrorException);
    expect(fetchMock.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
