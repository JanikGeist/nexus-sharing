import { randomUUID } from "node:crypto";
import {
  RETENTION_DAYS,
  RetentionService,
} from "../../src/cleanup/retention.service";
import { ALICE, BOB, startApp, type IntegrationApp } from "./harness";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Shares and links that ended more than 90 days ago are deleted, others stay. */
describe("share and link retention (real MySQL)", () => {
  let it_: IntegrationApp;

  const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

  async function share(ended: {
    revokedAt?: Date;
    expiresAt?: Date;
  }): Promise<string> {
    const row = await it_.prisma.share.create({
      data: {
        resourceType: "file",
        resourceId: randomUUID(),
        ownerUserId: ALICE,
        granteeUserId: BOB,
        ...ended,
      },
    });
    return row.id;
  }

  async function link(ended: {
    revokedAt?: Date;
    expiresAt?: Date;
  }): Promise<string> {
    const row = await it_.prisma.publicLink.create({
      data: {
        token: randomUUID().replace(/-/g, ""),
        resourceType: "file",
        resourceId: randomUUID(),
        ownerUserId: ALICE,
        ...ended,
      },
    });
    return row.id;
  }

  beforeAll(async () => {
    it_ = await startApp();
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it(`deletes shares and links revoked or expired more than ${RETENTION_DAYS} days ago`, async () => {
    const old = daysAgo(RETENTION_DAYS + 1);
    const recent = daysAgo(RETENTION_DAYS - 1);
    const goneShares = [
      await share({ revokedAt: old }),
      await share({ expiresAt: old }),
    ];
    const keptShares = [
      await share({}),
      await share({ revokedAt: recent }),
      await share({ expiresAt: recent }),
      await share({ expiresAt: new Date(Date.now() + DAY_MS) }),
    ];
    const goneLinks = [
      await link({ revokedAt: old }),
      await link({ expiresAt: old, revokedAt: recent }),
    ];
    const keptLinks = [
      await link({}),
      await link({ revokedAt: recent }),
      await link({ expiresAt: recent }),
    ];

    await expect(it_.app.get(RetentionService).purge()).resolves.toEqual({
      shares: 2,
      links: 2,
    });

    const shares = await it_.prisma.share.findMany({
      where: { id: { in: [...goneShares, ...keptShares] } },
      select: { id: true },
    });
    expect(shares.map((s) => s.id).sort()).toEqual([...keptShares].sort());
    const links = await it_.prisma.publicLink.findMany({
      where: { id: { in: [...goneLinks, ...keptLinks] } },
      select: { id: true },
    });
    expect(links.map((l) => l.id).sort()).toEqual([...keptLinks].sort());
  });
});
