// Server-to-server calls to Managed Neon Auth (Better Auth HTTP API).
//
// Managed Auth authenticates with its session cookie only (the bearer plugin
// is off) and requires an `Origin` header from a trusted domain on POSTs, so
// this API calls it with API_PUBLIC_ORIGIN as Origin and replays cookies
// explicitly. Cookie names are treated as opaque except for the session
// token, found by its `session_token` suffix.
import { decodeJwt } from "jose";
import { z } from "zod";
import { apiPublicOrigin, neonAuthBaseUrl } from "../env";
import { HttpError } from "../http-error";

export type Cookie = { name: string; value: string };

export const NeonSession = z.object({
  session: z.object({ expiresAt: z.coerce.date() }),
  user: z.object({
    id: z.uuid(),
    name: z.string().nullish(),
    email: z.string(),
    image: z.string().nullish(),
  }),
});
export type NeonSession = z.infer<typeof NeonSession>;

export function parseSetCookies(headers: Headers): Cookie[] {
  return headers
    .getSetCookie()
    .map((line) => {
      const pair = line.split(";", 1)[0];
      const eq = pair.indexOf("=");
      return eq <= 0
        ? null
        : { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() };
    })
    .filter((c): c is Cookie => c !== null && c.value !== "");
}

export function cookieHeader(cookies: Cookie[]): string {
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

export function findSessionCookie(cookies: Cookie[]): Cookie | undefined {
  return cookies.find(
    (c) => c.name === "session_token" || c.name.endsWith(".session_token"),
  );
}

function neonUrl(path: string): string {
  return `${neonAuthBaseUrl()}${path}`;
}

async function neonFetch(
  path: string,
  init: { method?: string; cookies?: Cookie[]; body?: unknown } = {},
): Promise<Response> {
  const headers = new Headers({
    Origin: apiPublicOrigin(),
    Accept: "application/json",
    // Sent by @neon/auth's own server proxy (including its OAuth verifier
    // exchange); this bridge mirrors that request shape.
    "x-neon-auth-middleware": "true",
  });
  if (init.cookies?.length) headers.set("Cookie", cookieHeader(init.cookies));
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  try {
    return await fetch(neonUrl(path), {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: "manual",
      cache: "no-store",
    });
  } catch (err) {
    console.error(`Neon Auth ${path} unreachable:`, err);
    throw new HttpError(502, "Sign-in service unavailable", "auth_unavailable");
  }
}

async function failure(path: string, res: Response): Promise<HttpError> {
  const text = await res.text().catch(() => "");
  console.error(`Neon Auth ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  return new HttpError(502, "Sign-in service error", "auth_upstream_error");
}

/**
 * Starts a social sign-in. Returns the provider URL the browser must visit and
 * the cookies Neon set (its PKCE challenge) to replay on {@link exchangeVerifier}.
 */
export async function startSocialSignIn(input: {
  provider: string;
  callbackURL: string;
  errorCallbackURL: string;
}): Promise<{ url: string; cookies: Cookie[] }> {
  const path = "/sign-in/social";
  const res = await neonFetch(path, {
    method: "POST",
    body: { ...input, disableRedirect: true },
  });
  if (!res.ok) throw await failure(path, res);
  const body = z.object({ url: z.url() }).safeParse(await res.json());
  if (!body.success) throw await failure(path, res);
  return { url: body.data.url, cookies: parseSetCookies(res.headers) };
}

export type SessionResult = NeonSession & {
  /** Present when Neon (re)issued the session cookie. */
  sessionCookie?: Cookie;
  /** JWT from the `set-auth-jwt` header, when Neon sent one. */
  jwt?: string;
};

async function readSession(
  path: string,
  res: Response,
): Promise<SessionResult | null> {
  if (res.status === 401) return null;
  if (!res.ok) throw await failure(path, res);
  const json: unknown = await res.json().catch(() => null);
  if (json === null) return null;
  const parsed = NeonSession.safeParse(json);
  if (!parsed.success) throw await failure(path, res);
  return {
    ...parsed.data,
    sessionCookie: findSessionCookie(parseSetCookies(res.headers)),
    jwt: res.headers.get("set-auth-jwt") ?? undefined,
  };
}

/**
 * Finishes the OAuth leg: trades Neon's `neon_auth_session_verifier` (plus the
 * challenge cookie from {@link startSocialSignIn}) for a session cookie.
 */
export async function exchangeVerifier(
  verifier: string,
  cookies: Cookie[],
): Promise<SessionResult & { sessionCookie: Cookie }> {
  const path = `/get-session?neon_auth_session_verifier=${encodeURIComponent(verifier)}`;
  const res = await neonFetch(path, { cookies });
  const session = await readSession("/get-session", res);
  if (!session?.sessionCookie) {
    throw new HttpError(400, "Sign-in could not be completed", "invalid_verifier");
  }
  return { ...session, sessionCookie: session.sessionCookie };
}

/** Looks up a session by its cookie; null when it is gone or expired. */
export async function getSession(
  sessionCookie: Cookie,
): Promise<SessionResult | null> {
  const path = "/get-session";
  return readSession(path, await neonFetch(path, { cookies: [sessionCookie] }));
}

/** Mints a fresh JWT for a session; null when the session is gone. */
export async function getJwt(sessionCookie: Cookie): Promise<string | null> {
  const path = "/token";
  const res = await neonFetch(path, { cookies: [sessionCookie] });
  if (res.status === 401) return null;
  if (!res.ok) throw await failure(path, res);
  const body = z.object({ token: z.string() }).safeParse(await res.json());
  if (!body.success) throw await failure(path, res);
  return body.data.token;
}

/** Revokes a session server-side. Already-revoked sessions count as success. */
export async function signOut(sessionCookie: Cookie): Promise<void> {
  const path = "/sign-out";
  const res = await neonFetch(path, {
    method: "POST",
    cookies: [sessionCookie],
    body: {},
  });
  if (!res.ok && res.status !== 401) throw await failure(path, res);
}

export function jwtExpiry(jwt: string): Date {
  const { exp } = decodeJwt(jwt);
  if (typeof exp !== "number") {
    throw new HttpError(502, "Sign-in service error", "auth_upstream_error");
  }
  return new Date(exp * 1000);
}
