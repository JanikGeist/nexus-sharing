import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import type { PrismaService } from "../../src/prisma/prisma.service";
import {
  RETENTION_DAYS,
  RetentionService,
} from "../../src/cleanup/retention.service";

describe("RetentionService", () => {
  let prisma: DeepMockProxy<PrismaService>;
  let service: RetentionService;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.share.findMany.mockResolvedValue([]);
    prisma.publicLink.findMany.mockResolvedValue([]);
    service = new RetentionService(prisma as unknown as PrismaService);
  });

  it("deletes revoked and expired rows past 90 days by id, re-checking the condition", async () => {
    prisma.share.findMany.mockResolvedValueOnce([{ id: "s1" }] as never);
    prisma.share.deleteMany.mockResolvedValue({ count: 1 });

    await expect(service.purge()).resolves.toEqual({ shares: 1, links: 0 });
    // After the call: the cutoff is computed during it, so a clock read before
    // could be a millisecond behind it.
    const after = Date.now();

    const where = prisma.share.findMany.mock.calls[0]![0]!.where as {
      revokedAt: { lt: Date };
    };
    const age = after - where.revokedAt.lt.getTime();
    expect(age).toBeGreaterThanOrEqual(RETENTION_DAYS * 24 * 3600 * 1000);
    expect(age).toBeLessThan(RETENTION_DAYS * 24 * 3600 * 1000 + 5000);
    expect(prisma.share.deleteMany).toHaveBeenCalledWith({
      where: { revokedAt: where.revokedAt, id: { in: ["s1"] } },
    });
    expect(prisma.share.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { expiresAt: where.revokedAt } }),
    );
    expect(prisma.publicLink.findMany).toHaveBeenCalledTimes(2);
  });

  it("keeps deleting in batches while full batches come back", async () => {
    const full = Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}` }));
    prisma.share.findMany
      .mockResolvedValueOnce(full as never)
      .mockResolvedValueOnce([{ id: "last" }] as never);
    prisma.share.deleteMany
      .mockResolvedValueOnce({ count: 1000 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(service.purge()).resolves.toEqual({
      shares: 1001,
      links: 0,
    });
  });
});
