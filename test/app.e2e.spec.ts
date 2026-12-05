import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { type DeepMockProxy, mockDeep } from "jest-mock-extended";
import request = require("supertest");
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";
import { OIDC_CONFIG } from "@nexusofconstructs/authz";
import {
  createTestOidc,
  type TestOidc,
} from "@nexusofconstructs/authz/testing";

let IDENTITY: Record<string, string>;
let oidc: TestOidc;

// Signed by a local test issuer, verified for real by the guard (TKT-126).
beforeAll(async () => {
  oidc = await createTestOidc();
  IDENTITY = await oidc.headers({
    userId: "11111111-1111-4111-8111-111111111111",
    email: "u@example.com",
    username: "u",
    roles: ["ROLE_USER"],
  });
});

// Boots the real app through configureApp(), so the error filter and the
// validation pipe are the ones production runs.
describe("HTTP pipeline (e2e)", () => {
  let app: INestApplication;
  const prisma: DeepMockProxy<PrismaService> = mockDeep<PrismaService>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(OIDC_CONFIG)
      .useValue(oidc.config)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("serves /health without auth", async () => {
    await request(app.getHttpServer()).get("/health").expect(200);
  });

  it("401s without identity headers, as a Problem Details body", async () => {
    const res = await request(app.getHttpServer())
      .get("/shares")
      .set("X-Forwarded-Prefix", "/api/sharing")
      .expect(401)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body).toEqual({
      type: "about:blank",
      title: "Unauthorized",
      status: 401,
      detail: "Missing access token",
      instance: "/api/sharing/shares",
    });
  });

  it("400s an unknown body field, naming it in errors", async () => {
    const res = await request(app.getHttpServer())
      .post("/shares")
      .set(IDENTITY)
      .send({ bogus: 1 })
      .expect(400)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 400, title: "Bad Request" });
    expect(res.body.errors).toContainEqual({
      field: "bogus",
      message: "property bogus should not exist",
    });
  });

  it("404s an unknown route as a Problem Details body", async () => {
    const res = await request(app.getHttpServer())
      .get("/no/such/route")
      .set(IDENTITY)
      .expect(404)
      .expect("Content-Type", /^application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 404, title: "Not Found" });
  });

  describe("/internal/resources/owner", () => {
    const FILE = "22222222-2222-4222-8222-222222222222";
    const OWNER = "33333333-3333-4333-8333-333333333333";
    /** The caller's own Keycloak token (client credentials) for nexus-sharing. */
    const bearer = (caller: string) =>
      oidc.serviceToken(caller, "nexus-sharing");

    beforeEach(() => prisma.resourceOwner.upsert.mockClear());

    it("401s without a service token", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .send({ resourceType: "file", resourceId: FILE, ownerUserId: OWNER })
        .expect(401)
        .expect("Content-Type", /^application\/problem\+json/);
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it("refuses a caller that is not in ALLOWED_CALLERS", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${await bearer("nexus-todos")}`)
        .send({ resourceType: "file", resourceId: FILE, ownerUserId: OWNER })
        .expect(403);
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it.each([
      ["nexus-vacations", "file"],
      ["nexus-meals", "trip"],
      ["nexus-files", "room"],
    ])(
      "403s %s declaring the owner of a %s it does not own",
      async (caller, resourceType) => {
        await request(app.getHttpServer())
          .put("/internal/resources/owner")
          .set("Authorization", `Bearer ${await bearer(caller)}`)
          .send({ resourceType, resourceId: FILE, ownerUserId: OWNER })
          .expect(403);
        await request(app.getHttpServer())
          .delete("/internal/resources/owner")
          .set("Authorization", `Bearer ${await bearer(caller)}`)
          .send({ resourceType, resourceId: FILE })
          .expect(403);
        expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
      },
    );

    it("400s an unknown type, a non-uuid id or a missing owner", async () => {
      const res = await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${await bearer("nexus-files")}`)
        .send({ resourceType: "recipe", resourceId: "x" })
        .expect(400);
      expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual(
        expect.arrayContaining(["resourceType", "resourceId", "ownerUserId"]),
      );
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it("401s a token addressed to another service", async () => {
      const token = await oidc.serviceToken("nexus-files", "nexus-user");
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${token}`)
        .send({ resourceType: "folder", resourceId: FILE, ownerUserId: OWNER })
        .expect(401);
    });

    it("401s a user's browser token", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set(
          "Authorization",
          `Bearer ${IDENTITY["x-auth-request-access-token"]}`,
        )
        .send({ resourceType: "folder", resourceId: FILE, ownerUserId: OWNER })
        .expect(401);
    });

    it("registers and clears the owner for the service that owns the type", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${await bearer("nexus-files")}`)
        .send({ resourceType: "folder", resourceId: FILE, ownerUserId: OWNER })
        .expect(204);
      expect(prisma.resourceOwner.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: {
            resourceType: "folder",
            resourceId: FILE,
            ownerUserId: OWNER,
          },
        }),
      );

      prisma.resourceOwner.deleteMany.mockResolvedValue({ count: 1 });
      await request(app.getHttpServer())
        .delete("/internal/resources/owner")
        .set("Authorization", `Bearer ${await bearer("nexus-vacations")}`)
        .send({ resourceType: "trip", resourceId: FILE })
        .expect(204);
      expect(prisma.resourceOwner.deleteMany).toHaveBeenCalledWith({
        where: { resourceType: "trip", resourceId: FILE },
      });
    });
  });

  describe("DELETE /internal/resources/shares", () => {
    const TRIP = "44444444-4444-4444-8444-444444444444";
    const bearer = (caller: string) =>
      oidc.serviceToken(caller, "nexus-sharing");

    beforeEach(() => {
      prisma.share.updateMany.mockClear();
      prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
        fn(prisma)) as never);
      prisma.share.findMany.mockResolvedValue([]);
    });

    it("403s a service revoking another service's resource type", async () => {
      await request(app.getHttpServer())
        .delete("/internal/resources/shares")
        .set("Authorization", `Bearer ${await bearer("nexus-realtime")}`)
        .send({ resourceType: "trip", resourceId: TRIP })
        .expect(403);
      expect(prisma.share.updateMany).not.toHaveBeenCalled();
    });

    it("ends a trip's shares for nexus-vacations", async () => {
      prisma.share.findMany.mockResolvedValue([
        {
          id: "s1",
          resourceType: "trip",
          resourceId: TRIP,
          ownerUserId: "o",
          granteeUserId: "g",
        },
      ] as never);
      await request(app.getHttpServer())
        .delete("/internal/resources/shares")
        .set("Authorization", `Bearer ${await bearer("nexus-vacations")}`)
        .send({ resourceType: "trip", resourceId: TRIP })
        .expect(204);
      expect(prisma.share.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["s1"] } },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe("POST /internal/shares/rosters", () => {
    const ROOM = "55555555-5555-4555-8555-555555555555";
    const bearer = () => oidc.serviceToken("nexus-realtime", "nexus-sharing");

    it("answers a batch as { items, nextCursor }", async () => {
      prisma.$queryRaw.mockResolvedValue([] as never);
      const res = await request(app.getHttpServer())
        .post("/internal/shares/rosters")
        .set("Authorization", `Bearer ${await bearer()}`)
        .send({ resources: [{ resourceType: "room", resourceId: ROOM }] })
        .expect(200);
      expect(res.body).toEqual({
        items: [
          {
            resourceType: "room",
            resourceId: ROOM,
            memberCount: 0,
            members: [],
          },
        ],
        nextCursor: null,
      });
    });

    it("400s more than 200 resources or a malformed one", async () => {
      const many = Array.from({ length: 201 }, () => ({
        resourceType: "room",
        resourceId: ROOM,
      }));
      await request(app.getHttpServer())
        .post("/internal/shares/rosters")
        .set("Authorization", `Bearer ${await bearer()}`)
        .send({ resources: many })
        .expect(400);
      await request(app.getHttpServer())
        .post("/internal/shares/rosters")
        .set("Authorization", `Bearer ${await bearer()}`)
        .send({ resources: [{ resourceType: "recipe", resourceId: "x" }] })
        .expect(400);
    });

    it("400s firstMembers 0, which would report every count as 0", async () => {
      await request(app.getHttpServer())
        .post("/internal/shares/rosters")
        .set("Authorization", `Bearer ${await bearer()}`)
        .send({
          resources: [{ resourceType: "room", resourceId: ROOM }],
          firstMembers: 0,
        })
        .expect(400);
    });

    it("401s a browser session", async () => {
      await request(app.getHttpServer())
        .post("/internal/shares/rosters")
        .set(IDENTITY)
        .send({ resources: [] })
        .expect(401);
    });
  });

  describe("POST /shares/access-tokens", () => {
    const FILE = "66666666-6666-4666-8666-666666666666";

    beforeEach(() => {
      prisma.share.findMany.mockResolvedValue([]);
    });

    it("answers a batch as { items, nextCursor }, leaving out what is not shared", async () => {
      const res = await request(app.getHttpServer())
        .post("/shares/access-tokens")
        .set(IDENTITY)
        .send({ resources: [{ resourceType: "file", resourceId: FILE }] })
        .expect(200);
      expect(res.body).toEqual({ items: [], nextCursor: null });
    });

    it("400s more than 200 resources or a malformed one", async () => {
      const many = Array.from({ length: 201 }, () => ({
        resourceType: "file",
        resourceId: FILE,
      }));
      await request(app.getHttpServer())
        .post("/shares/access-tokens")
        .set(IDENTITY)
        .send({ resources: many })
        .expect(400);
      await request(app.getHttpServer())
        .post("/shares/access-tokens")
        .set(IDENTITY)
        .send({ resources: [{ resourceType: "file", resourceId: "x" }] })
        .expect(400);
    });

    it("401s a service token: the batch is for the browser session", async () => {
      await request(app.getHttpServer())
        .post("/shares/access-tokens")
        .set(
          "Authorization",
          `Bearer ${await oidc.serviceToken("nexus-vacations", "nexus-sharing")}`,
        )
        .send({ resources: [] })
        .expect(401);
    });
  });

  describe("user routes called as the user by another service (TKT-125)", () => {
    const USER = "11111111-1111-4111-8111-111111111111";

    beforeEach(() => {
      prisma.share.findMany.mockReset();
      prisma.share.findMany.mockResolvedValue([]);
    });

    it("serves /shares/granted on a token nexus-vacations exchanged for the user", async () => {
      const token = await oidc.serviceToken(
        "nexus-vacations",
        "nexus-sharing",
        {
          userId: USER,
        },
      );
      await request(app.getHttpServer())
        .get("/shares/granted?resourceType=trip")
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(prisma.share.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ granteeUserId: USER }),
        }),
      );
    });

    it("401s the caller's own token there: it names no user", async () => {
      const token = await oidc.serviceToken("nexus-vacations", "nexus-sharing");
      await request(app.getHttpServer())
        .get("/shares/granted")
        .set("Authorization", `Bearer ${token}`)
        .expect(401);
    });

    const SHARE = "44444444-4444-4444-8444-444444444444";
    const TRIP = "55555555-5555-4555-8555-555555555555";
    type Call = [string, string, object?];
    /** The routes nexus-vacations calls as the user. */
    const DELEGATED: Call[] = [
      ["get", "/shares/granted?resourceType=trip"],
      ["get", `/shares/members?resourceType=trip&resourceId=${TRIP}`],
      ["get", `/shares/${SHARE}`],
      ["delete", `/shares/${SHARE}`],
      [
        "post",
        "/shares/access-token",
        { resourceType: "trip", resourceId: TRIP },
      ],
    ];
    /** Changing shares and listing one's own stay browser-only. */
    const BROWSER_ONLY: Call[] = [
      [
        "post",
        "/shares",
        { resourceType: "trip", resourceId: TRIP, granteeUsername: "x" },
      ],
      ["get", "/shares"],
      ["patch", `/shares/${SHARE}`, { write: true }],
    ];
    const send = (
      [method, path, body]: Call,
      token: string,
    ): Promise<request.Response> => {
      const req = request(app.getHttpServer())
        [method as "get"](path)
        .set("Authorization", `Bearer ${token}`);
      return body ? req.send(body) : req;
    };
    const exchanged = () =>
      oidc.serviceToken("nexus-vacations", "nexus-sharing", { userId: USER });

    it.each(DELEGATED)(
      "%s %s gets past the guard on an exchanged token",
      async (...call) => {
        // The mocked database finds nothing, so the answer is the route's own
        // (200/404), never the guard's 401/403.
        const res = await send(call, await exchanged());
        expect([401, 403]).not.toContain(res.status);
      },
    );

    it.each(DELEGATED)(
      "%s %s refuses the caller's own token, which names no user",
      async (...call) => {
        const token = await oidc.serviceToken(
          "nexus-vacations",
          "nexus-sharing",
        );
        expect((await send(call, token)).status).toBe(401);
      },
    );

    it.each(BROWSER_ONLY)(
      "%s %s refuses an exchanged token",
      async (...call) => {
        expect((await send(call, await exchanged())).status).toBe(401);
      },
    );
  });
});
