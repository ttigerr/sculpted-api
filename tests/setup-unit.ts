// Deterministic stub configuration for unit tests, applied even when a
// developer's .env.local (loaded by next/jest) or integration variables are set.
Object.assign(process.env, {
  NEON_AUTH_BASE_URL: "https://auth.test.example/neondb/auth",
  API_PUBLIC_ORIGIN: "https://api.test.example",
  MOBILE_AUTH_REDIRECT: "com.sculpted.app://auth/callback",
  AUTH_HANDOFF_KEY: Buffer.alloc(32, 7).toString("base64"),
  DATABASE_URL: "postgres://user:pass@db.test.example/neondb",
  DEV_AUTH_BYPASS: "false",
});
delete process.env.NEON_AUTH_JWKS_URL;
