import { randomUUID } from "node:crypto";
import request = require("supertest");
import { createEnvelope, EVENTS_EXCHANGE } from "@nexusofconstructs/messaging";
import { USER_DELETED } from "../../src/cleanup/user-cleanup.consumer";
import {
  FILE_DELETED,
  FOLDER_DELETED,
} from "../../src/cleanup/file-cleanup.consumer";
import { SHARE_REVOKED } from "../../src/shares/shares.service";
import {
  ALICE,
  BOB,
  eventually,
  startApp,
  type IntegrationApp,
} from "./harness";

describe("messaging (real RabbitMQ)", () => {
  let it_: IntegrationApp;
  const http = () => request(it_.app.getHttpServer());

  /** A file of `owner`'s, registered by nexus-files, shared with `grantee` and linked. */
  async function sharedFile(
    owner: string,
    grantee: string,
    resourceType: "file" | "folder" = "file",
  ): Promise<string> {
    const resourceId = randomUUID();
    await http()
      .put("/internal/resources/owner")
      .set(await it_.service("nexus-files"))
      .send({ resourceType, resourceId, ownerUserId: owner })
      .expect(204);
    await http()
      .post("/shares")
      .set(it_.as(owner))
      .send({
        resourceType,
        resourceId,
        granteeUsername: grantee === ALICE ? "alice" : "bob",
      })
      .expect(201);
    await http()
      .post("/links")
      .set(it_.as(owner))
      .send({ resourceType, resourceId })
      .expect(201);
    return resourceId;
  }

  const activeShares = (resourceId: string) =>
    it_.prisma.share.count({ where: { resourceId, revokedAt: null } });
  const activeLinks = (resourceId: string) =>
    it_.prisma.publicLink.count({ where: { resourceId, revokedAt: null } });

  beforeAll(async () => {
    it_ = await startApp();
    // The consumers declare their queues once the broker connection is up.
    await eventually(() => it_.broker.messageCount("sharing.user-cleanup"));
    await eventually(() => it_.broker.messageCount("sharing.file-cleanup"));
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it("revokes a deleted file's shares and links, announces each, and leaves other files alone", async () => {
    const deleted = await sharedFile(ALICE, BOB);
    const kept = await sharedFile(ALICE, BOB);
    const revoked = await it_.broker.probe(EVENTS_EXCHANGE, SHARE_REVOKED);

    await it_.broker.publishAs(
      "files",
      EVENTS_EXCHANGE,
      FILE_DELETED,
      createEnvelope(FILE_DELETED, { fileId: deleted }, "nexus-files"),
    );

    await eventually(async () => {
      expect([await activeShares(deleted), await activeLinks(deleted)]).toEqual(
        [0, 0],
      );
    });
    expect([await activeShares(kept), await activeLinks(kept)]).toEqual([1, 1]);
    const event = await revoked.next(10_000);
    expect(event).toMatchObject({
      routingKey: SHARE_REVOKED,
      userId: "sharing",
      body: {
        type: SHARE_REVOKED,
        source: "nexus-sharing",
        data: { resourceType: "file", resourceId: deleted, userId: BOB },
      },
    });
    expect(event.messageId).toBe((event.body as { id: string }).id);
  });

  it("does the same for a deleted folder", async () => {
    const folder = await sharedFile(ALICE, BOB, "folder");
    await it_.broker.publishAs(
      "files",
      EVENTS_EXCHANGE,
      FOLDER_DELETED,
      createEnvelope(FOLDER_DELETED, { folderId: folder }, "nexus-files"),
    );
    await eventually(async () => {
      expect(await activeShares(folder)).toBe(0);
    });
  });

  it("removes a deleted user's shares (either side), links and owner records, and nobody else's", async () => {
    const hers = await sharedFile(ALICE, BOB);
    const toHer = await sharedFile(BOB, ALICE);
    const bobsOwn = await sharedFile(BOB, ALICE);
    // Bob's link and registry row on a file shared with nobody.
    const unrelated = randomUUID();
    await http()
      .put("/internal/resources/owner")
      .set(await it_.service("nexus-files"))
      .send({ resourceType: "file", resourceId: unrelated, ownerUserId: BOB })
      .expect(204);

    await it_.broker.publishAs(
      "user",
      EVENTS_EXCHANGE,
      USER_DELETED,
      createEnvelope(USER_DELETED, { userId: ALICE }, "nexus-user"),
    );

    const involving = (userId: string) =>
      it_.prisma.share.count({
        where: { OR: [{ ownerUserId: userId }, { granteeUserId: userId }] },
      });
    await eventually(async () => {
      expect(await involving(ALICE)).toBe(0);
    });
    expect(
      await it_.prisma.publicLink.count({ where: { ownerUserId: ALICE } }),
    ).toBe(0);
    expect(
      await it_.prisma.resourceOwner.count({ where: { ownerUserId: ALICE } }),
    ).toBe(0);
    // Bob keeps his files, their links and his registry rows.
    expect(await activeLinks(toHer)).toBe(1);
    expect(await activeLinks(bobsOwn)).toBe(1);
    expect(
      await it_.prisma.resourceOwner.count({ where: { ownerUserId: BOB } }),
    ).toBe(3);
    expect(await activeShares(hers)).toBe(0);
  });

  it.each([
    [USER_DELETED, "user", "sharing.user-cleanup.dlq"],
    [FILE_DELETED, "files", "sharing.file-cleanup.dlq"],
  ])(
    "parks a malformed %s in its dead-letter queue",
    async (routingKey, publisher, dlq) => {
      await it_.broker.publishAs(
        publisher,
        EVENTS_EXCHANGE,
        routingKey,
        createEnvelope(routingKey, {}, `nexus-${publisher}`),
      );
      await eventually(async () => {
        expect(await it_.broker.messageCount(dlq)).toBe(1);
      });
    },
  );
});
