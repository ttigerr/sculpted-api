import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";
import { z } from "zod";
import { HttpError } from "../http-error";
import { neonAuthIssuer, neonAuthJwksUrl } from "../env";

export type AuthenticatedUser = {
  id: string; // neon_auth.user.id (JWT `sub`)
  email: string | null;
  name: string | null;
};

type VerifierOptions = {
  jwks: JWTVerifyGetKey;
  issuer: string;
};

const Sub = z.uuid();

/**
 * Verifies a Neon Auth access token: EdDSA signature against the branch JWKS,
 * `iss` === `aud` === the Neon Auth origin, unexpired. Stateless: no database
 * or Neon call per request (jose caches the JWKS and refetches on unknown kid).
 */
export function createAccessTokenVerifier({ jwks, issuer }: VerifierOptions) {
  return async function verifyAccessToken(
    token: string,
  ): Promise<AuthenticatedUser> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, jwks, {
        algorithms: ["EdDSA"],
        issuer,
        audience: issuer,
        clockTolerance: 5,
      }));
    } catch {
      throw new HttpError(401, "Invalid or expired token", "invalid_token");
    }
    const sub = Sub.safeParse(payload.sub);
    if (!sub.success) {
      throw new HttpError(401, "Invalid or expired token", "invalid_token");
    }
    if (payload.banned === true) {
      throw new HttpError(403, "Account suspended", "account_banned");
    }
    return {
      id: sub.data,
      email: typeof payload.email === "string" ? payload.email : null,
      name: typeof payload.name === "string" ? payload.name : null,
    };
  };
}

let defaultVerifier: ReturnType<typeof createAccessTokenVerifier> | undefined;

function getDefaultVerifier() {
  defaultVerifier ??= createAccessTokenVerifier({
    jwks: createRemoteJWKSet(new URL(neonAuthJwksUrl())),
    issuer: neonAuthIssuer(),
  });
  return defaultVerifier;
}

// Local-only login shortcut so the app can be exercised without a real
// sign-in. `next dev` sets NODE_ENV=development and deployed builds run as
// production, so this cannot be switched on in the cloud, even by mistake.
// DEV_USER_ID must be a real neon_auth.user id on the dev branch (FKs).
const DEV_TOKEN = "dev-token";

function devBypassUser(token: string): AuthenticatedUser | null {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.DEV_AUTH_BYPASS !== "true" ||
    token !== DEV_TOKEN
  ) {
    return null;
  }
  const id = Sub.safeParse(process.env.DEV_USER_ID);
  if (!id.success) {
    throw new HttpError(
      500,
      "DEV_AUTH_BYPASS needs DEV_USER_ID set to a neon_auth user id",
    );
  }
  return { id: id.data, email: null, name: null };
}

export function bearerToken(req: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(
    req.headers.get("authorization") ?? "",
  );
  return match ? match[1] : null;
}

/** Resolves the caller from `Authorization: Bearer <Neon JWT>` or throws 401. */
export async function requireUser(req: Request): Promise<AuthenticatedUser> {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, "Missing bearer token", "missing_token");
  return devBypassUser(token) ?? getDefaultVerifier()(token);
}
