import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../prisma/prisma.service";

/** Revoked or expired shares and public links are kept this long. */
export const RETENTION_DAYS = 90;
/** Rows removed per `DELETE`, to keep each statement short. */
const BATCH_SIZE = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Model = "share" | "publicLink";
type Ended = "revokedAt" | "expiresAt";

/**
 * Deletes shares and public links that stopped working (revoked or expired)
 * more than `RETENTION_DAYS` ago. Runs daily.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purge(): Promise<{ shares: number; links: number }> {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * DAY_MS);
    const shares =
      (await this.purgeEnded("share", "revokedAt", cutoff)) +
      (await this.purgeEnded("share", "expiresAt", cutoff));
    const links =
      (await this.purgeEnded("publicLink", "revokedAt", cutoff)) +
      (await this.purgeEnded("publicLink", "expiresAt", cutoff));
    this.logger.log(
      `Purged ${shares} share(s) and ${links} public link(s) revoked or expired more than ${RETENTION_DAYS} days ago`,
    );
    return { shares, links };
  }

  /**
   * Finds the ids first (a plain read takes no locks), then deletes them by
   * primary key in batches, re-checking the condition so a row renewed in
   * between stays.
   */
  private async purgeEnded(
    model: Model,
    ended: Ended,
    cutoff: Date,
  ): Promise<number> {
    // Both models have the same columns; Prisma's delegates don't share a type.
    const delegate = this.prisma[model] as unknown as {
      findMany(args: object): Promise<{ id: string }[]>;
      deleteMany(args: object): Promise<{ count: number }>;
    };
    const where = { [ended]: { lt: cutoff } };
    let total = 0;
    for (;;) {
      const batch = await delegate.findMany({
        where,
        select: { id: true },
        take: BATCH_SIZE,
      });
      if (batch.length === 0) break;
      const { count } = await delegate.deleteMany({
        where: { ...where, id: { in: batch.map((row) => row.id) } },
      });
      total += count;
      if (batch.length < BATCH_SIZE) break;
    }
    return total;
  }
}
