// Integration tests run against a disposable Neon branch with Managed Auth
// enabled and migrations applied. They use localhost as the API origin
// because Neon Auth pre-trusts localhost.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
const authBaseUrl = process.env.INTEGRATION_NEON_AUTH_BASE_URL;

if (databaseUrl && authBaseUrl) {
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    NEON_AUTH_BASE_URL: authBaseUrl,
    API_PUBLIC_ORIGIN: "http://localhost:3000",
    MOBILE_AUTH_REDIRECT: "com.sculpted.app://auth/callback",
    AUTH_HANDOFF_KEY: Buffer.alloc(32, 9).toString("base64"),
    DEV_AUTH_BYPASS: "false",
  });
  delete process.env.NEON_AUTH_JWKS_URL;
}
