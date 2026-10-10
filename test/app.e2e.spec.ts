import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { type DeepMockProxy, mockDeep } from "jest-mock-extended";
import {
  DelegationTokenService,
  resolveAuthzOptions,
} from "@janikgeist/nexus-authz";
import request = require("supertest");
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/prisma/prisma.service";
import { OIDC_CONFIG } from "@janikgeist/nexus-authz";
import { createTestOidc, type TestOidc } from "@janikgeist/nexus-authz/testing";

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
    const bearer = (serviceName: string, userId?: string) =>
      new DelegationTokenService(resolveAuthzOptions({ serviceName })).sign(
        "nexus-sharing",
        { userId },
      );

    beforeEach(() => prisma.resourceOwner.upsert.mockClear());

    it("401s without a delegation token", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .send({ resourceType: "file", resourceId: FILE })
        .expect(401)
        .expect("Content-Type", /^application\/problem\+json/);
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it("refuses a caller that is not in ALLOWED_CALLERS", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${bearer("nexus-todos", OWNER)}`)
        .send({ resourceType: "file", resourceId: FILE })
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
          .set("Authorization", `Bearer ${bearer(caller, OWNER)}`)
          .send({ resourceType, resourceId: FILE })
          .expect(403);
        await request(app.getHttpServer())
          .delete("/internal/resources/owner")
          .set("Authorization", `Bearer ${bearer(caller)}`)
          .send({ resourceType, resourceId: FILE })
          .expect(403);
        expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
      },
    );

    it("400s an unknown type or a non-uuid id", async () => {
      const res = await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${bearer("nexus-files", OWNER)}`)
        .send({ resourceType: "recipe", resourceId: "x" })
        .expect(400);
      expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual(
        expect.arrayContaining(["resourceType", "resourceId"]),
      );
    });

    it("401s a registration whose token names no owner", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${bearer("nexus-files")}`)
        .send({ resourceType: "folder", resourceId: FILE })
        .expect(401);
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it("400s an owner in the body: it only comes from the token", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${bearer("nexus-files", OWNER)}`)
        .send({ resourceType: "folder", resourceId: FILE, ownerUserId: OWNER })
        .expect(400);
      expect(prisma.resourceOwner.upsert).not.toHaveBeenCalled();
    });

    it("401s a token addressed to another service", async () => {
      const token = new DelegationTokenService(
        resolveAuthzOptions({ serviceName: "nexus-files" }),
      ).sign("nexus-user", { userId: OWNER });
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${token}`)
        .send({ resourceType: "folder", resourceId: FILE })
        .expect(401);
    });

    it("registers and clears the owner for the service that owns the type", async () => {
      await request(app.getHttpServer())
        .put("/internal/resources/owner")
        .set("Authorization", `Bearer ${bearer("nexus-files", OWNER)}`)
        .send({ resourceType: "folder", resourceId: FILE })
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
        .set("Authorization", `Bearer ${bearer("nexus-vacations")}`)
        .send({ resourceType: "trip", resourceId: FILE })
        .expect(204);
      expect(prisma.resourceOwner.deleteMany).toHaveBeenCalledWith({
        where: { resourceType: "trip", resourceId: FILE },
      });
    });
  });
});
