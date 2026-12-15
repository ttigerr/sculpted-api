// Runtime configuration, read lazily so `next build` and unit tests can load
// route modules without production secrets.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

/** Managed Neon Auth URL for this branch (includes its path), no trailing slash. */
export function neonAuthBaseUrl(): string {
  return required("NEON_AUTH_BASE_URL").replace(/\/+$/, "");
}

/** JWKS for Neon Auth JWTs. Defaults to `${NEON_AUTH_BASE_URL}/.well-known/jwks.json`. */
export function neonAuthJwksUrl(): string {
  return (
    process.env.NEON_AUTH_JWKS_URL || `${neonAuthBaseUrl()}/.well-known/jwks.json`
  );
}

/** Neon Auth JWTs carry iss === aud === the auth origin. */
export function neonAuthIssuer(): string {
  return new URL(neonAuthBaseUrl()).origin;
}

/**
 * Public origin of this API (e.g. https://api.sculpted.site). Neon Auth must
 * list it as a trusted domain: it is sent as `Origin` and used for callbacks.
 */
export function apiPublicOrigin(): string {
  return new URL(required("API_PUBLIC_ORIGIN")).origin;
}

/** Where the browser leg of mobile sign-in hands control back to the app. */
export function mobileAuthRedirect(): string {
  return process.env.MOBILE_AUTH_REDIRECT || "com.sculpted.app://auth/callback";
}

/** 32-byte key (base64 or hex) for encrypting handoff and refresh tokens. */
export function authHandoffKey(): Buffer {
  const raw = required("AUTH_HANDOFF_KEY");
  const key = /^[0-9a-f]{64}$/i.test(raw)
    ? Buffer.from(raw, "hex")
    : Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("AUTH_HANDOFF_KEY must decode to exactly 32 bytes");
  }
  return key;
}
