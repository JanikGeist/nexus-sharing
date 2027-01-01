# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Updated NestJS to 11.2.16, class-validator to 0.15, Prettier and the test tools

## [1.8.2] - 2027-01-01

### Security

- `semver` 7.8.6, which closes a denial-of-service advisory (the service never parses version ranges from a request); patched versions of the development tools behind open advisories

## [1.8.1] - 2027-01-01

### Changed

- The shared libraries come from npmjs.com as `@nexusofconstructs/*` 1.0.1 (authz, http, messaging, config, testing) instead of `@janikgeist/nexus-*` on GitHub Packages: `npm ci` and the Docker build need no token, so `.npmrc`, the `npm_token` build secret and the Dependabot registry token are gone (TKT-138)
- The shared workflows are pinned to nexus-packages v1.0.1

## [1.8.0] - 2026-12-03

### Added

- `POST /internal/shares/rosters`: member count and first members of up to 200 resources in one call, for lists
- `POST /shares/access-tokens`: access tokens for up to 200 shared files and folders in one call, for the "Shared with me" list (a resource not shared with the caller is left out)
- `DELETE /internal/resources/shares`: the service that owns a resource type ends every share on one of its resources in one call

### Changed

- The membership check reads at most two rows (the owner of record, then the one share by its unique key) instead of the resource's whole roster
- Roster and granted-resource queries read only the columns they return
- The username lookup in nexus-user gives up after 5 seconds instead of hanging a share create
- Shares and public links that were revoked or expired more than 90 days ago are deleted (daily at 04:00)
- Share and public link lists are read newest first from an index instead of being sorted
- Container memory limit lowered from 256 to 192 MiB, with the V8 heap capped at 144 MiB (`NODE_OPTIONS`), and the connection pool set explicitly (`connection_limit=3`, `pool_timeout=10` in the `DATABASE_URL` of `.env.example`) so it no longer depends on the host's CPU count

## [1.7.0] - 2026-12-02

### Fixed

- `schema.prisma` matches the database again (the name of the share uniqueness index and the default of `grantee_username`), so a newly generated migration no longer renames that index or drops the default

### Changed

- Broker messages are handled once: a consumer's database changes and the record that it handled the message commit in one transaction, and at most two are handled at a time
- The outbox no longer stalls on a message the broker refuses (e.g. a command no service consumes): it is retried with a growing delay and parked after 5 attempts while later messages keep flowing; two instances never publish the same message
- Releases are built once in CI and deployed by image digest: the VPS no longer builds, the migration runs before the swap, and a failed smoke test rolls back to the previous release (also by hand with the Rollback workflow)

## [1.6.1] - 2026-12-01

### Security

- Updated body-parser, multer and @nestjs/platform-express to fix denial-of-service advisories

## [1.6.0] - 2026-10-18

### Added

- Published under the Apache License 2.0, with NOTICE, SECURITY.md, CONTRIBUTING.md, a README and this changelog

### Changed

- Calls to other services use Keycloak service-account tokens with one audience per target, instead of a shared HMAC secret; a service names the resource owner in the request body
- The user routes for other services accept a token exchanged for the user (RFC 8693)
- NestJS 11 on Express 5
- The container runs as a non-root user with tini, a healthcheck and no capabilities; migrations run once as a one-off container, not on start
- Joins `nexus-edge` and its own backend network instead of the flat `nexus-net`
- CI runs the shared workflows from nexus-packages, with a blocking dependency audit

### Security

- Every user request is authenticated by verifying the Keycloak access token Traefik passes on (`X-Auth-Request-Access-Token`) against the realm's keys, instead of trusting the forwarded headers

## [1.5.1] - 2026-10-09

### Fixed

- No share overwrite, ownership only from the registry, 404 for strangers

## [1.5.0] - 2026-10-08

### Fixed

- Require a verified owner of record before granting a share

## [1.4.0] - 2026-10-08

### Added

- RFC 9457 Problem Details for every error

### Changed

- Lint, format and tsconfig from the shared preset

## [1.3.0] - 2026-10-01

### Added

- Publish share grants and revocations through the outbox
- Revoke shares and links on deleted files and folders
- Clean up a deleted user's data on user.user.deleted

## [1.2.2] - 2026-09-29

### Changed

- Use @janikgeist/nexus-authz

## [1.2.1] - 2026-08-24

### Added

- Group membership: non-owner granting and service-authorised grants

## [1.2.0] - 2026-08-22

### Added

- Allow 'trip' as a share resourceType
- Add internal, resource-scoped share listing endpoint
- Recover the internal share listing endpoint onto main

## [1.1.4] - 2026-06-24

### Added

- Widen share message column to TEXT for rich text

## [1.1.3] - 2026-06-24

### Added

- Optional sharing message on shares and public links

## [1.1.2] - 2026-06-14

### Added

- Expose OpenAPI spec via @nestjs/swagger

## [1.1.1] - 2026-06-12

### Fixed

- Format forwarded-identity.guard.ts

## [1.1.0] - 2026-06-12

### Added

- Read OAuth2 Proxy forward-auth identity headers

### Changed

- Run lint, typecheck and format checks on PRs

## [1.0.1] - 2026-04-26

### Added

- Feature/public link notification prefs

## [1.0.0] - 2026-04-11

### Added

- Initial release

[Unreleased]: https://github.com/JanikGeist/nexus-sharing/compare/v1.8.2...HEAD
[1.8.2]: https://github.com/JanikGeist/nexus-sharing/compare/v1.8.1...v1.8.2
[1.8.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.2.2...v1.3.0
[1.2.2]: https://github.com/JanikGeist/nexus-sharing/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.1.4...v1.2.0
[1.1.4]: https://github.com/JanikGeist/nexus-sharing/compare/v1.1.3...v1.1.4
[1.1.3]: https://github.com/JanikGeist/nexus-sharing/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/JanikGeist/nexus-sharing/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/JanikGeist/nexus-sharing/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/JanikGeist/nexus-sharing/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/JanikGeist/nexus-sharing/releases/tag/v1.0.0
