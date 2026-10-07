import { PublicLinksController } from "../src/links/public-links.controller";
import type { LinksService } from "../src/links/links.service";
import type { PublicLink } from "@prisma/client";

function makeLink(overrides: Partial<PublicLink> = {}): PublicLink {
  return {
    id: "link-1",
    token: "tok_abc123",
    resourceType: "folder",
    resourceId: "folder-uuid-1",
    ownerUserId: "owner-1",
    permRead: true,
    permWrite: false,
    permDelete: false,
    permModify: false,
    notifyOnUpload: false,
    notifyOnDelete: true,
    notifyOnModify: false,
    notifyChannels: "[]",
    notifyRateLimits: "{}",
    message: null,
    expiresAt: null,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    revokedAt: null,
    ...overrides,
  };
}

describe("PublicLinksController", () => {
  let controller: PublicLinksController;
  let links: jest.Mocked<Pick<LinksService, "resolve">>;

  beforeEach(() => {
    links = { resolve: jest.fn() } as unknown as jest.Mocked<
      Pick<LinksService, "resolve">
    >;
    controller = new PublicLinksController(links as unknown as LinksService);
  });

  it("includes the message in the resolved metadata", async () => {
    links.resolve.mockResolvedValue(
      makeLink({ message: "Here are the photos" }),
    );

    const result = await controller.resolve("tok_abc123");

    expect(result.message).toBe("Here are the photos");
  });

  it("returns null message when the link has none", async () => {
    links.resolve.mockResolvedValue(makeLink({ message: null }));

    const result = await controller.resolve("tok_abc123");

    expect(result.message).toBeNull();
  });
});
