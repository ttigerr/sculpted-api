// Mobile sign-in bridge for the React Native app on Managed Neon Auth.
//
// Managed Auth cannot redirect to a custom URL scheme and does not accept
// native ID tokens, so the app signs in through a system browser sheet:
//
//   app --GET /api/auth/mobile/start?provider&code_challenge&state--> API
//   API --POST /sign-in/social--> Neon; browser --> Google --> Neon
//   Neon --302 /api/auth/mobile/finish?neon_auth_session_verifier--> API
//   API --302 com.sculpted.app://auth/callback?code&state--> app
//   app --POST /api/auth/mobile/token {code, codeVerifier}--> TokenPair
//
// The one-time code is PKCE-bound (S256), single-use and lives 60 seconds, so
// an intercepted deep link is useless without the app's verifier.
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { authHandoffs } from "@/db/schema/auth-handoffs";
import type { AccessToken, TokenPair } from "@/contract";
import { authHandoffKey } from "../env";
import { HttpError } from "../http-error";
import { randomToken, seal, sha256Base64url, unseal, verifyPkceS256 } from "./crypto";
import {
  getJwt,
  getSession,
  jwtExpiry,
  signOut,
  type Cookie,
  type SessionResult,
} from "./neon-auth-client";

export const START_COOKIE = "sculpted_mobile_auth";
export const START_COOKIE_PATH = "/api/auth/mobile";
export const START_TTL_SECONDS = 600;
export const HANDOFF_TTL_SECONDS = 60;

const CookieSchema = z.object({ name: z.string(), value: z.string() });

// ---- start-flow cookie (browser leg state) ----

const StartState = z.object({
  state: z.string(),
  codeChallenge: z.string(),
  neonCookies: z.array(CookieSchema),
  expiresAt: z.number(),
});
export type StartState = z.infer<typeof StartState>;

export function sealStartState(state: StartState): string {
  return seal(authHandoffKey(), JSON.stringify(state), "mobile-start");
}

export function unsealStartState(
  sealed: string | undefined,
  now = Date.now(),
): StartState | null {
  if (!sealed) return null;
  const plain = unseal(authHandoffKey(), sealed, "mobile-start");
  if (!plain) return null;
  const parsed = StartState.safeParse(safeJson(plain));
  if (!parsed.success || parsed.data.expiresAt < now) return null;
  return parsed.data;
}

// ---- refresh token (opaque wrapper around the Neon session cookie) ----

export function sealRefreshToken(cookie: Cookie): string {
  return seal(authHandoffKey(), JSON.stringify(cookie), "refresh-token");
}

export function unsealRefreshToken(token: string): Cookie | null {
  const plain = unseal(authHandoffKey(), token, "refresh-token");
  if (!plain) return null;
  const parsed = CookieSchema.safeParse(safeJson(plain));
  return parsed.success ? parsed.data : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---- handoff (finish -> token) ----

export async function createHandoff(input: {
  codeChallenge: string;
  userId: string;
  sessionCookie: Cookie;
  isNewUser: boolean;
}): Promise<string> {
  const code = randomToken(32);
  const codeHash = sha256Base64url(code);
  await db.batch([
    // Opportunistic cleanup of long-expired handoffs.
    db
      .delete(authHandoffs)
      .where(lt(authHandoffs.expiresAt, sql`now() - interval '1 hour'`)),
    db.insert(authHandoffs).values({
      codeHash,
      codeChallenge: input.codeChallenge,
      userId: input.userId,
      sessionTokenEnc: seal(
        authHandoffKey(),
        JSON.stringify(input.sessionCookie),
        `handoff:${codeHash}`,
      ),
      isNewUser: input.isNewUser,
      expiresAt: sql`now() + make_interval(secs => ${HANDOFF_TTL_SECONDS})`,
    }),
  ]);
  return code;
}

const invalidGrant = () =>
  new HttpError(400, "Invalid or expired sign-in code", "invalid_grant");

/**
 * Atomically marks the handoff used (single use, unexpired), then checks the
 * PKCE verifier. A wrong verifier still burns the code.
 */
export async function redeemHandoff(
  code: string,
  codeVerifier: string,
): Promise<{ sessionCookie: Cookie; isNewUser: boolean }> {
  const codeHash = sha256Base64url(code);
  const [row] = await db
    .update(authHandoffs)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(authHandoffs.codeHash, codeHash),
        isNull(authHandoffs.usedAt),
        gt(authHandoffs.expiresAt, sql`now()`),
      ),
    )
    .returning();
  if (!row || !verifyPkceS256(codeVerifier, row.codeChallenge)) {
    throw invalidGrant();
  }
  const plain = unseal(authHandoffKey(), row.sessionTokenEnc, `handoff:${codeHash}`);
  const cookie = CookieSchema.safeParse(plain ? safeJson(plain) : null);
  if (!cookie.success) throw invalidGrant();
  return { sessionCookie: cookie.data, isNewUser: row.isNewUser };
}

// ---- token issuance ----

const sessionGone = () =>
  new HttpError(401, "Session expired, sign in again", "session_expired");

/** Builds access + refresh tokens for a live Neon session. */
export async function issueAccessToken(
  sessionCookie: Cookie,
  presentedRefreshToken?: string,
): Promise<{ tokens: AccessToken; session: SessionResult }> {
  const session = await getSession(sessionCookie);
  if (!session) throw sessionGone();
  const liveCookie = session.sessionCookie ?? sessionCookie;
  const jwt = session.jwt ?? (await getJwt(liveCookie));
  if (!jwt) throw sessionGone();
  const refreshToken =
    presentedRefreshToken && !session.sessionCookie
      ? presentedRefreshToken
      : sealRefreshToken(liveCookie);
  return {
    session,
    tokens: {
      accessToken: jwt,
      accessTokenExpiresAt: jwtExpiry(jwt).toISOString(),
      refreshToken,
      refreshTokenExpiresAt: session.session.expiresAt.toISOString(),
    },
  };
}

export async function exchangeCode(
  code: string,
  codeVerifier: string,
): Promise<TokenPair> {
  const { sessionCookie, isNewUser } = await redeemHandoff(code, codeVerifier);
  const { tokens, session } = await issueAccessToken(sessionCookie);
  return {
    ...tokens,
    user: {
      id: session.user.id,
      name: session.user.name ?? "",
      email: session.user.email,
      image: session.user.image ?? null,
    },
    isNewUser,
  };
}

export async function refresh(refreshToken: string): Promise<AccessToken> {
  const cookie = unsealRefreshToken(refreshToken);
  if (!cookie) throw sessionGone();
  return (await issueAccessToken(cookie, refreshToken)).tokens;
}

/** Revokes the Neon session behind a refresh token. Unknown tokens are a no-op. */
export async function revoke(refreshToken: string): Promise<void> {
  const cookie = unsealRefreshToken(refreshToken);
  if (cookie) await signOut(cookie);
}
