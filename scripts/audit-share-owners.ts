/**
 * Reports active shares whose ownerUserId disagrees with the resource owner
 * registry.
 *
 * Run after every owning service has backfilled. Before the registry existed,
 * `shares.owner_user_id` was written from an unverified claim made by whoever
 * created the share, so a disagreement is either harmless drift (ownership
 * changed hands, a resource was recreated) or a share somebody minted for a
 * resource that was never theirs.
 *
 * Reports only. Deciding which rows to revoke needs eyes on the output — an
 * automatic sweep would delete legitimate shares on the strength of a guess.
 *
 *   npx ts-node scripts/audit-share-owners.ts
 */
import { PrismaClient } from "@prisma/client";

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const now = new Date();

  try {
    const shares = await prisma.share.findMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: [{ resourceType: "asc" }, { resourceId: "asc" }],
    });

    const owners = await prisma.resourceOwner.findMany();
    const registry = new Map(
      owners.map((o) => [`${o.resourceType}:${o.resourceId}`, o.ownerUserId]),
    );

    const disagreements: string[] = [];
    let unregistered = 0;

    for (const share of shares) {
      const key = `${share.resourceType}:${share.resourceId}`;
      const registered = registry.get(key);

      // Not backfilled, or the owning service never adopted the registry.
      // Not a finding on its own, but it means this resource is still relying
      // on the share-derived fallback.
      if (!registered) {
        unregistered += 1;
        continue;
      }

      if (registered !== share.ownerUserId) {
        disagreements.push(
          `${key}  share=${share.id}  claims_owner=${share.ownerUserId}  ` +
            `registered_owner=${registered}  grantee=${share.granteeUserId} (${share.granteeUsername})`,
        );
      }
    }

    console.log(`Active shares:              ${shares.length}`);
    console.log(`Registered resources:       ${owners.length}`);
    console.log(`Shares on unregistered res: ${unregistered}`);
    console.log(`Owner disagreements:        ${disagreements.length}`);

    if (disagreements.length > 0) {
      console.log("\nReview each of these before revoking anything:\n");
      for (const line of disagreements) console.log(`  ${line}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
