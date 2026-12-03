import { randomUUID } from "node:crypto";
import request = require("supertest");
import {
  ALICE,
  BOB,
  CAROL,
  DAVE,
  startApp,
  type IntegrationApp,
} from "./harness";

/**
 * The membership reads other services make per request, on a real database:
 * the single-row check and the batch roster's window query, which a mocked
 * Prisma cannot check at all.
 */
describe("membership reads (real MySQL)", () => {
  let it_: IntegrationApp;
  let roomA: string;
  let roomB: string;
  let empty: string;

  const realtime = () => it_.service("nexus-realtime");

  async function share(
    resourceId: string,
    granteeUserId: string,
    overrides: { revokedAt?: Date; expiresAt?: Date; createdAt?: Date } = {},
  ) {
    await it_.prisma.share.create({
      data: {
        resourceType: "room",
        resourceId,
        ownerUserId: ALICE,
        granteeUserId,
        granteeUsername: granteeUserId.slice(0, 4),
        permWrite: true,
        ...overrides,
      },
    });
  }

  beforeAll(async () => {
    it_ = await startApp();
    roomA = randomUUID();
    roomB = randomUUID();
    empty = randomUUID();
    await it_.prisma.resourceOwner.createMany({
      data: [roomA, roomB, empty].map((resourceId) => ({
        resourceType: "room",
        resourceId,
        ownerUserId: ALICE,
      })),
    });
    await share(roomA, BOB, { createdAt: new Date("2026-01-01") });
    await share(roomA, CAROL, { createdAt: new Date("2026-01-02") });
    await share(roomA, DAVE, { revokedAt: new Date() });
    await share(roomB, CAROL, { expiresAt: new Date("2000-01-01") });
    await share(roomB, DAVE);
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  it("counts active members and returns the newest first, per resource", async () => {
    const res = await request(it_.app.getHttpServer())
      .post("/internal/shares/rosters")
      .set(await realtime())
      .send({
        resources: [roomA, roomB, empty].map((resourceId) => ({
          resourceType: "room",
          resourceId,
        })),
        firstMembers: 1,
      })
      .expect(200);

    const byId = new Map(
      (
        res.body.items as {
          resourceId: string;
          memberCount: number;
          members: { granteeUserId: string; permWrite: boolean }[];
        }[]
      ).map((r) => [r.resourceId, r]),
    );
    expect(byId.get(roomA)).toMatchObject({
      memberCount: 2,
      members: [{ granteeUserId: CAROL, permWrite: true }],
    });
    expect(byId.get(roomB)).toMatchObject({
      memberCount: 1,
      members: [{ granteeUserId: DAVE }],
    });
    expect(byId.get(empty)).toMatchObject({ memberCount: 0, members: [] });
  });

  it.each([
    ["the owner", () => ALICE, true],
    ["an active grantee", () => BOB, true],
    ["a revoked grantee", () => DAVE, false],
  ])("checks %s with at most two rows", async (_, who, member) => {
    const res = await request(it_.app.getHttpServer())
      .get(
        `/internal/shares/check?resourceType=room&resourceId=${roomA}&userId=${who()}`,
      )
      .set(await realtime())
      .expect(200);
    expect(res.body.member).toBe(member);
  });

  it("checks an expired grantee as no member", async () => {
    const res = await request(it_.app.getHttpServer())
      .get(
        `/internal/shares/check?resourceType=room&resourceId=${roomB}&userId=${CAROL}`,
      )
      .set(await realtime())
      .expect(200);
    expect(res.body.member).toBe(false);
  });
});
