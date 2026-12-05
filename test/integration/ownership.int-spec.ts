import { randomUUID } from "node:crypto";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import request = require("supertest");
import { openApiOperations } from "@nexusofconstructs/testing";
import { ALICE, BOB, CAROL, startApp, type IntegrationApp } from "./harness";

/**
 * Who may do what with Alice's file and room, on a real database. Alice owns
 * both (registered by nexus-files and nexus-realtime), shares the file and the
 * room with Carol (no permGrant) and has a public link to the file; all of it
 * is rebuilt before every case. Each case is one caller doing one thing they
 * must not: Bob (an outsider), Carol (a grantee overstepping), a browser
 * session on an /internal route, or a service declaring or reading what isn't
 * its business. The registry, shares and links must be unchanged afterwards,
 * and no response may reveal Alice's ids to someone who didn't send them.
 * Every route of the API appears here: a new one without an entry fails.
 */
interface World {
  file: string;
  room: string;
  fileShare: string;
  roomShare: string;
  link: string;
  token: string;
}

type Method = "get" | "post" | "put" | "patch" | "delete";
type Auth = (it: IntegrationApp) => Promise<Record<string, string>>;

const user =
  (userId: string): Auth =>
  (it) =>
    Promise.resolve(it.as(userId));
const service =
  (caller: string, options?: { userId?: string; aud?: string }): Auth =>
  (it) =>
    it.service(caller, options);

interface Case {
  name: string;
  /** As in the OpenAPI document, e.g. `PATCH /shares/{id}`. */
  operation: string;
  auth: Auth;
  call: (w: World) => { path: string; body?: object };
  status: number | number[];
}

const fileOwner = (w: World) => ({
  resourceType: "file",
  resourceId: w.file,
});
const roomOwner = (w: World) => ({
  resourceType: "room",
  resourceId: w.room,
});

const CASES: Case[] = [
  // An outsider gets a 404 for everything of Alice's, as if it didn't exist.
  {
    name: "Bob shares Alice's file",
    operation: "POST /shares",
    auth: user(BOB),
    call: (w) => ({
      path: "/shares",
      body: { ...fileOwner(w), granteeUsername: "dave" },
    }),
    status: 404,
  },
  {
    name: "Bob reads Alice's share",
    operation: "GET /shares/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/shares/${w.fileShare}` }),
    status: 404,
  },
  {
    name: "Bob edits Alice's share",
    operation: "PATCH /shares/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/shares/${w.fileShare}`, body: { write: true } }),
    status: 404,
  },
  {
    name: "Bob revokes Alice's share",
    operation: "DELETE /shares/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/shares/${w.roomShare}` }),
    status: 404,
  },
  {
    name: "Bob lists the room's members",
    operation: "GET /shares/members",
    auth: user(BOB),
    call: (w) => ({
      path: `/shares/members?resourceType=room&resourceId=${w.room}`,
    }),
    status: 404,
  },
  {
    name: "Bob asks for an access token to Alice's file",
    operation: "POST /shares/access-token",
    auth: user(BOB),
    call: (w) => ({ path: "/shares/access-token", body: fileOwner(w) }),
    status: 404,
  },
  {
    // A batch never fails on one resource: Alice's file is just not in the
    // answer, so Bob learns nothing about it.
    name: "Bob asks for an access token to Alice's file",
    operation: "POST /shares/access-tokens",
    auth: user(BOB),
    call: (w) => ({
      path: "/shares/access-tokens",
      body: { resources: [fileOwner(w)] },
    }),
    status: 200,
  },
  {
    name: "Bob makes a public link to Alice's file",
    operation: "POST /links",
    auth: user(BOB),
    call: (w) => ({ path: "/links", body: fileOwner(w) }),
    status: 404,
  },
  {
    name: "Bob reads Alice's link",
    operation: "GET /links/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/links/${w.link}` }),
    status: 404,
  },
  {
    name: "Bob edits Alice's link",
    operation: "PATCH /links/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/links/${w.link}`, body: { write: true } }),
    status: 404,
  },
  {
    name: "Bob revokes Alice's link",
    operation: "DELETE /links/{id}",
    auth: user(BOB),
    call: (w) => ({ path: `/links/${w.link}` }),
    status: 404,
  },
  {
    name: "anyone opens an unknown public link",
    operation: "GET /public/{token}",
    auth: user(BOB),
    call: () => ({ path: `/public/${randomUUID().replace(/-/g, "")}` }),
    status: 404,
  },
  {
    name: "anyone redeems an unknown public link",
    operation: "POST /public/{token}/access-token",
    auth: user(BOB),
    call: () => ({
      path: `/public/${randomUUID().replace(/-/g, "")}/access-token`,
    }),
    status: 404,
  },
  // A grantee may use what was shared, never administer it.
  {
    name: "Carol re-shares Alice's file",
    operation: "POST /shares",
    auth: user(CAROL),
    call: (w) => ({
      path: "/shares",
      body: { ...fileOwner(w), granteeUsername: "dave" },
    }),
    status: 403,
  },
  {
    name: "Carol invites to the room without permGrant",
    operation: "POST /shares",
    auth: user(CAROL),
    call: (w) => ({
      path: "/shares",
      body: { ...roomOwner(w), granteeUsername: "dave" },
    }),
    status: 403,
  },
  {
    name: "Carol grants herself permGrant on the room",
    operation: "PATCH /shares/{id}",
    auth: user(CAROL),
    call: (w) => ({ path: `/shares/${w.roomShare}`, body: { grant: true } }),
    status: 404,
  },
  {
    name: "Carol gives herself write on the file",
    operation: "PATCH /shares/{id}",
    auth: user(CAROL),
    call: (w) => ({ path: `/shares/${w.fileShare}`, body: { write: true } }),
    status: 404,
  },
  {
    name: "Carol reads her file share's admin view",
    operation: "GET /shares/{id}",
    auth: user(CAROL),
    call: (w) => ({ path: `/shares/${w.fileShare}` }),
    status: 404,
  },
  {
    name: "Carol lists who else got the file",
    operation: "GET /shares/members",
    auth: user(CAROL),
    call: (w) => ({
      path: `/shares/members?resourceType=file&resourceId=${w.file}`,
    }),
    // 400: the query only takes collaborative types.
    status: [400, 403],
  },
  {
    name: "Carol makes a public link to the file",
    operation: "POST /links",
    auth: user(CAROL),
    call: (w) => ({ path: "/links", body: fileOwner(w) }),
    status: 404,
  },
  // /internal is for services: a browser session gets a 401.
  ...(
    [
      ["PUT /internal/resources/owner", "put"],
      ["DELETE /internal/resources/owner", "delete"],
      ["DELETE /internal/resources/shares", "delete"],
      ["GET /internal/shares", "get"],
      ["POST /internal/shares/rosters", "post"],
      ["GET /internal/shares/check", "get"],
      ["GET /internal/shares/granted", "get"],
      ["POST /internal/shares", "post"],
      ["PATCH /internal/shares", "patch"],
      ["DELETE /internal/shares", "delete"],
    ] as const
  ).map(
    ([operation]): Case => ({
      name: `Bob's browser session calls ${operation}`,
      operation,
      auth: user(BOB),
      call: (w) => ({
        path: `${operation.split(" ")[1]}?resourceType=file&resourceId=${w.file}&userId=${BOB}`,
        body: {
          ...fileOwner(w),
          ownerUserId: BOB,
          granteeUserId: BOB,
          write: true,
        },
      }),
      status: 401,
    }),
  ),
  // A service may only declare owners of the types it creates.
  {
    name: "nexus-vacations declares itself owner of Alice's file",
    operation: "PUT /internal/resources/owner",
    auth: service("nexus-vacations"),
    call: (w) => ({
      path: "/internal/resources/owner",
      body: { ...fileOwner(w), ownerUserId: BOB },
    }),
    status: 403,
  },
  {
    name: "nexus-vacations clears the owner of Alice's room",
    operation: "DELETE /internal/resources/owner",
    auth: service("nexus-vacations"),
    call: (w) => ({ path: "/internal/resources/owner", body: roomOwner(w) }),
    status: 403,
  },
  {
    name: "nexus-vacations revokes every share on Alice's room",
    operation: "DELETE /internal/resources/shares",
    auth: service("nexus-vacations"),
    call: (w) => ({ path: "/internal/resources/shares", body: roomOwner(w) }),
    status: 403,
  },
  {
    name: "a service outside ALLOWED_CALLERS reads the room's roster",
    operation: "POST /internal/shares/rosters",
    auth: service("nexus-todos"),
    call: (w) => ({
      path: "/internal/shares/rosters",
      body: { resources: [roomOwner(w)] },
    }),
    status: [401, 403],
  },
  {
    name: "a service outside ALLOWED_CALLERS grants Bob the file",
    operation: "POST /internal/shares",
    auth: service("nexus-todos"),
    call: (w) => ({
      path: "/internal/shares",
      body: { ...fileOwner(w), ownerUserId: ALICE, granteeUserId: BOB },
    }),
    status: [401, 403],
  },
  {
    name: "a token meant for nexus-user, replayed here",
    operation: "GET /internal/shares/check",
    auth: service("nexus-files", { aud: "nexus-user" }),
    call: (w) => ({
      path: `/internal/shares/check?resourceType=file&resourceId=${w.file}&userId=${CAROL}`,
    }),
    status: 401,
  },
  {
    name: "a service's own token (no user) on a delegated route",
    operation: "GET /shares/granted",
    auth: service("nexus-vacations"),
    call: () => ({ path: "/shares/granted" }),
    status: 401,
  },
];

/** Bob's own collections: allowed, but they never show Alice's data. */
const OWN = [
  { operation: "GET /health", path: "/health" },
  { operation: "GET /shares", path: "/shares" },
  { operation: "GET /shares/granted", path: "/shares/granted" },
  { operation: "GET /links", path: "/links" },
];

describe("ownership and authorization (real MySQL)", () => {
  let it_: IntegrationApp;
  let w: World;

  async function send(
    auth: Auth,
    method: Method,
    { path, body }: { path: string; body?: object },
  ) {
    const req = request(it_.app.getHttpServer())
      [method](path)
      .set(await auth(it_));
    return body ? req.send(body) : req;
  }

  /** The whole registry and every share and link, as stored. */
  const rows = () =>
    Promise.all([
      it_.prisma.resourceOwner.findMany({ orderBy: { resourceId: "asc" } }),
      it_.prisma.share.findMany({ orderBy: { id: "asc" } }),
      it_.prisma.publicLink.findMany({ orderBy: { id: "asc" } }),
    ]);

  /** Alice's ids must not appear in a response unless the caller sent them. */
  function expectNoLeak(text: string, sent: string): void {
    for (const value of Object.values(w)) {
      if (!sent.includes(value)) expect(text).not.toContain(value);
    }
  }

  beforeAll(async () => {
    it_ = await startApp();
  });

  afterAll(async () => {
    await it_.close();
  }, 30_000);

  beforeEach(async () => {
    await it_.prisma.$transaction([
      it_.prisma.share.deleteMany(),
      it_.prisma.publicLink.deleteMany(),
      it_.prisma.resourceOwner.deleteMany(),
    ]);
    const file = randomUUID();
    const room = randomUUID();
    await send(service("nexus-files"), "put", {
      path: "/internal/resources/owner",
      body: { resourceType: "file", resourceId: file, ownerUserId: ALICE },
    }).then((r) => expect(r.status).toBe(204));
    await send(service("nexus-realtime"), "put", {
      path: "/internal/resources/owner",
      body: { resourceType: "room", resourceId: room, ownerUserId: ALICE },
    }).then((r) => expect(r.status).toBe(204));
    const fileShare = await send(user(ALICE), "post", {
      path: "/shares",
      body: {
        resourceType: "file",
        resourceId: file,
        granteeUsername: "carol",
      },
    });
    const roomShare = await send(user(ALICE), "post", {
      path: "/shares",
      body: {
        resourceType: "room",
        resourceId: room,
        granteeUsername: "carol",
      },
    });
    const link = await send(user(ALICE), "post", {
      path: "/links",
      body: { resourceType: "file", resourceId: file },
    });
    expect([fileShare.status, roomShare.status, link.status]).toEqual([
      201, 201, 201,
    ]);
    w = {
      file,
      room,
      fileShare: fileShare.body.id,
      roomShare: roomShare.body.id,
      link: link.body.id,
      token: link.body.token,
    };
  });

  it("covers every route of the API", () => {
    const document = SwaggerModule.createDocument(
      it_.app,
      new DocumentBuilder().build(),
    );
    const listed = new Set([
      ...CASES.map((c) => c.operation),
      ...OWN.map((c) => c.operation),
    ]);
    expect(openApiOperations(document)).toEqual([...listed].sort());
  });

  it.each(CASES)(
    "$name: $status, nothing changes",
    async ({ operation, auth, call, status }) => {
      const before = await rows();
      const sent = call(w);
      const method = operation.split(" ")[0]!.toLowerCase() as Method;
      const res = await send(auth, method, sent);
      expect([status].flat()).toContain(res.status);
      expectNoLeak(res.text, sent.path + JSON.stringify(sent.body ?? {}));
      expect(await rows()).toEqual(before);
    },
  );

  it.each(OWN)(
    "$operation for Bob shows none of Alice's data",
    async ({ path }) => {
      const res = await send(user(BOB), "get", { path });
      expect(res.status).toBe(200);
      expectNoLeak(res.text, "");
    },
  );

  it("still lets everyone do what they are meant to", async () => {
    // Carol uses what she was given, and sees the room's roster.
    const granted = await send(user(CAROL), "get", { path: "/shares/granted" });
    expect(granted.text).toContain(w.file);
    await send(user(CAROL), "get", {
      path: `/shares/members?resourceType=room&resourceId=${w.room}`,
    }).then((r) => expect(r.status).toBe(200));
    await send(user(CAROL), "post", {
      path: "/shares/access-token",
      body: { resourceType: "file", resourceId: w.file },
    }).then((r) => expect(r.status).toBe(201));
    // The batch form hands Carol the one token she is entitled to and leaves
    // out what she holds no share on.
    const batch = await send(user(CAROL), "post", {
      path: "/shares/access-tokens",
      body: {
        resources: [
          { resourceType: "file", resourceId: w.file },
          { resourceType: "file", resourceId: randomUUID() },
        ],
      },
    });
    expect(batch.status).toBe(200);
    expect(batch.body.items).toHaveLength(1);
    expect(batch.body.items[0]).toMatchObject({ resourceId: w.file });
    // The owning service sees her membership; Bob has none.
    const check = (userId: string) =>
      send(service("nexus-files"), "get", {
        path: `/internal/shares/check?resourceType=file&resourceId=${w.file}&userId=${userId}`,
      });
    expect((await check(CAROL)).body).toMatchObject({ member: true });
    expect((await check(BOB)).body).toMatchObject({ member: false });
    // The public link works with its token until Alice revokes it.
    await send(user(BOB), "get", { path: `/public/${w.token}` }).then((r) =>
      expect(r.status).toBe(200),
    );
    await send(user(ALICE), "delete", { path: `/links/${w.link}` }).then((r) =>
      expect(r.status).toBe(204),
    );
    await send(user(BOB), "get", { path: `/public/${w.token}` }).then((r) =>
      expect(r.status).toBe(404),
    );
    // Carol may leave the room on her own.
    await send(user(CAROL), "delete", { path: `/shares/${w.roomShare}` }).then(
      (r) => expect(r.status).toBe(204),
    );
  });
});
