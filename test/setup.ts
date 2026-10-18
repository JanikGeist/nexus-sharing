// AuthzModule validates these when the app boots (the e2e test boots AppModule).
process.env["INTERNAL_JWT_SECRET"] ??= "test-secret-at-least-32-bytes-long!!";
process.env["INTERNAL_JWT_ISSUER"] ??= "http://auth.localhost";
// MessagingModule validates this at boot. Port 1 refuses at once, so the
// background connection fails fast instead of reaching a real broker.
process.env["AMQP_URL"] ??= "amqp://sharing:test@127.0.0.1:1/nexus";
// The services allowed to call /internal/* in the e2e test (nexus-meals is
// allowed in but owns no resource type).
process.env["ALLOWED_CALLERS"] ??=
  "nexus-files,nexus-vacations,nexus-realtime,nexus-meals";
// Lets AuthzModule boot; specs that send an identity replace OIDC_CONFIG with
// createTestOidc() from @janikgeist/nexus-authz/testing (TKT-126).
process.env["OIDC_ISSUER"] = "http://auth.test/realms/nexus";
process.env["OIDC_JWKS_URL"] =
  "http://keycloak.test/realms/nexus/protocol/openid-connect/certs";
