import { NotFoundException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { OIDC_CONFIG } from "@nexusofconstructs/authz";
import { createTestOidc } from "@nexusofconstructs/authz/testing";
import { AmqpConnection } from "@nexusofconstructs/messaging";
import {
  createTestBroker,
  createTestDatabase,
  type TestBroker,
} from "@nexusofconstructs/testing";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";
import { PrismaService } from "../../src/prisma/prisma.service";
import { UserResolverService } from "../../src/user/user-resolver.service";

/** Owns the resources. */
export const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
/** Has nothing to do with them. */
export const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
/** Alice's grantee: on her file, and a room member without permGrant. */
export const CAROL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
/** Someone to invite. */
export const DAVE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const USERNAMES: Record<string, string> = {
  alice: ALICE,
  bob: BOB,
  carol: CAROL,
  dave: DAVE,
};

export interface IntegrationApp {
  app: INestApplication;
  prisma: PrismaService;
  broker: TestBroker;
  /** Signed identity headers of a browser session, verified for real. */
  as(userId: string): Record<string, string>;
  /**
   * A service's Keycloak token for this service: its own authority, or with
   * `userId` the user's token exchanged for it (delegation).
   */
  service(
    caller: string,
    options?: { userId?: string; aud?: string },
  ): Promise<Record<string, string>>;
  close(): Promise<void>;
}

/**
 * The real app on its own migrated MySQL database and broker vhost. Only the
 * OIDC issuer (a local test issuer the guards verify against) and nexus-user's
 * username lookup (another service, over HTTP) are stand-ins.
 */
export async function startApp(): Promise<IntegrationApp> {
  process.env["DATABASE_URL"] = await createTestDatabase();
  const broker = await createTestBroker();
  process.env["AMQP_URL"] = await broker.urlFor("sharing");
  // Signs the access tokens; set here so a local .env (which Prisma loads)
  // can't make the suite pass where CI would fail.
  process.env["SHARING_JWT_SECRET"] = "integration-test-secret";

  const oidc = await createTestOidc();
  const headers = new Map<string, Record<string, string>>();
  for (const [username, userId] of Object.entries(USERNAMES)) {
    headers.set(
      userId,
      await oidc.headers({
        userId,
        email: `${username}@example.com`,
        username,
        roles: ["ROLE_USER"],
      }),
    );
  }

  const resolver: Pick<UserResolverService, "resolveUsername"> = {
    resolveUsername: (username) => {
      const id = USERNAMES[username];
      if (!id) throw new NotFoundException(`User "${username}" not found`);
      return Promise.resolve({ id, username });
    },
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OIDC_CONFIG)
    .useValue(oidc.config)
    .overrideProvider(UserResolverService)
    .useValue(resolver)
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  // Consumers declare their queues once the broker connection is up. Waiting
  // here keeps a short test file from closing the app mid-setup, which
  // amqp-connection-manager reports as an unhandled "Channel ended" error.
  const amqp = app.get(AmqpConnection);
  await Promise.all([
    amqp.consumeChannel.waitForConnect(),
    amqp.publishChannel.waitForConnect(),
  ]);

  return {
    app,
    prisma: app.get(PrismaService),
    broker,
    as(userId) {
      const set = headers.get(userId);
      if (!set) throw new Error(`no identity for ${userId}`);
      return set;
    },
    async service(caller, { userId, aud = "nexus-sharing" } = {}) {
      const token = await oidc.serviceToken(caller, aud, { userId });
      return { Authorization: `Bearer ${token}` };
    },
    async close() {
      await app.close();
      await broker.close();
    },
  };
}

/** Polls `check` until it stops throwing (consumers attach asynchronously). */
export async function eventually<T>(
  check: () => Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
