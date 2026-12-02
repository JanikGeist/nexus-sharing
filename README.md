# nexus-sharing

Sharing for [Nexus of Constructs](https://nexusofconstructs.de): user-to-user
shares and public links for files and folders, and the membership authority for
collaborative resources such as trips and chat rooms.
NestJS + Prisma (MySQL), served behind Traefik at `/api/sharing`.

## How it fits the platform

Nexus of Constructs is a set of independent services behind one sign-in.
Traefik routes `/api/sharing/*` here only after oauth2-proxy has checked the
browser session, and passes the user's Keycloak access token on as
`X-Auth-Request-Access-Token`. This service verifies that token against the
realm's JWKS (`ForwardedIdentityGuard` from `@janikgeist/nexus-authz`); public
links are the only routes without a session.

This service holds no resources itself. It stores who may do what with a
resource that another service owns:

- **Owner registry:** a service that creates a shareable resource declares its
  owner (`PUT /internal/resources/owner`, with a Keycloak service token). Only
  that owner may share it; nexus-sharing never asks the owning service.
- **Access tokens:** for a share or a public link it issues a short-lived
  (5 min) access token, signed with `SHARING_JWT_SECRET`, which
  [nexus-files](https://github.com/JanikGeist/nexus-files) accepts on its shared
  routes.
- **Membership:** for trips ([nexus-vacations](https://github.com/JanikGeist/nexus-vacations))
  and chat rooms ([nexus-realtime](https://github.com/JanikGeist/nexus-realtime))
  the shares are the member list. Members of these types may list each other,
  and in a room a member with `permGrant` may invite others. nexus-vacations
  acts on the user's behalf here through a Keycloak token exchange.
- **Events:** `sharing.share.granted` and `sharing.share.revoked` go out on
  RabbitMQ (written to an outbox in the same transaction). `files.file.deleted`
  and `files.folder.deleted` (queue `sharing.file-cleanup`) revoke the shares of
  deleted files; `user.user.deleted` (queue `sharing.user-cleanup`) removes a
  deleted user's shares.
- **Usernames** are resolved to Keycloak user ids through
  [nexus-user](https://github.com/JanikGeist/nexus-user-service)'s internal
  lookup.

Infrastructure (Traefik, Keycloak, MySQL, RabbitMQ, networks) comes from
[nexus-infra](https://github.com/JanikGeist/nexus-infra), the shared libraries
from [nexus-packages](https://github.com/JanikGeist/nexus-packages).

## Features

- **Shares** (`/api/sharing/shares`): grant a user read, write, delete, modify
  (and, for rooms, grant) on a resource, optionally with an expiry, a message
  and notification preferences; list what you shared and what was shared with
  you (`/shares/granted`), and the members of a collaborative resource
  (`/shares/members`).
- **Public links** (`/api/sharing/links`): a random token per link, with the
  same permissions and an optional expiry; opened at `/api/sharing/public/:token`
  without signing in.
- **Revocation** is a soft delete (`revokedAt`), so it shows in the history.

Errors are RFC 9457 Problem Details (`application/problem+json`).

## Run locally

Start [nexus-infra](https://github.com/JanikGeist/nexus-infra) first (see its
README): it creates the Docker networks, MySQL with this service's database,
RabbitMQ and Keycloak. Then:

```bash
cp .env.example .env    # passwords from the nexus-infra .env
make -C ../nexus-infra keycloak-service-secret SERVICE=nexus-sharing   # → OIDC_CLIENT_SECRET in .env
docker compose build    # needs ~/.npm-token, see below
docker compose run --rm --no-deps nexus-sharing npx prisma migrate deploy   # the container doesn't migrate on start
docker compose up -d
curl http://nexus.localhost/api/sharing/health
```

The `@janikgeist/*` packages are installed from GitHub Packages, which needs a
token even for reading: a classic personal access token with only
`read:packages`, in `~/.npm-token` for the Docker build and in
`NODE_AUTH_TOKEN` for `npm ci`.

`npm run audit:share-owners` reports active shares whose owner disagrees with
the owner registry. It only reports; it changes nothing.

## Tests

```bash
npm ci
npm run lint:check && npm run typecheck && npm run format:check && npm test
```

The same checks run in CI on every pull request. These tests need no database or
broker.

```bash
npm run test:integration
```

The integration suites in `test/integration` need Docker: they start MySQL and
RabbitMQ (the production images) with
[`@janikgeist/nexus-testing`](https://github.com/JanikGeist/nexus-packages/tree/main/packages/testing)
and run the real app against them, with nexus-user's username lookup replaced
by a stand-in. They check who may do what with a shared resource on every
route: an outsider, a grantee overstepping, a browser session on `/internal`,
and a service declaring owners of types it doesn't create are all refused and
change nothing (a new route without an entry in `ownership.int-spec.ts` fails).
They also check that the migrations apply as a production service user and
match `schema.prisma`, and the user and file cleanup consumers with the
`sharing.share.revoked` events they publish. CI runs them in their own job.

## Configuration

Environment variables (see `.env.example`):

| Variable                  | Purpose                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `PORT`                    | HTTP port (default `3000`)                                                                       |
| `DATABASE_URL`            | MySQL connection string for the `nexus_sharing` schema                                           |
| `OIDC_ISSUER`             | Keycloak realm issuer the access tokens carry                                                    |
| `OIDC_JWKS_URL`           | Where the realm's signing keys are fetched (in-network)                                          |
| `OIDC_CLIENT_SECRET`      | This service's Keycloak client secret, for its calls to nexus-user                               |
| `SHARING_JWT_SECRET`      | Signs the share access tokens; must match nexus-files                                            |
| `ALLOWED_CALLERS`         | Services allowed on `/internal/*`: every service that owns shareable resources; empty denies all |
| `AMQP_URL`                | RabbitMQ connection as broker user `sharing`                                                     |
| `NEXUS_USER_INTERNAL_URL` | nexus-user's address in the Docker network (default `http://nexus-user`)                         |

## License

[Apache License 2.0](LICENSE), see also [NOTICE](NOTICE). Provided as is,
without support. Contributions are not accepted
([CONTRIBUTING.md](CONTRIBUTING.md)); security issues go through
[SECURITY.md](SECURITY.md).
