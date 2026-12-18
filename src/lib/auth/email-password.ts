// Email + password sign-up and sign-in for the mobile app on Managed Neon Auth.
//
// The calls go through the @neon/auth server toolkit (`createAuthServer`), with
// a per-call request context instead of browser cookies: the app has no Neon
// cookies, so the toolkit sends API_PUBLIC_ORIGIN as `Origin` and we capture
// the session cookie Neon sets. That cookie then goes through the same token
// issuance as the Google bridge, so the app gets the usual `TokenPair`.
import { createHmac } from "node:crypto";
import { createAuthServer, type NeonAuthServer } from "@neon/auth/server";
import type { EmailSignInRequest, EmailSignUpRequest, TokenPair } from "@/contract";
import { needsOnboarding } from "../me";
import { apiPublicOrigin, authHandoffKey, neonAuthBaseUrl } from "../env";
import { HttpError } from "../http-error";
import { issueAccessToken } from "./mobile-bridge";
import { findSessionCookie, type Cookie } from "./neon-auth-client";

/**
 * The toolkit insists on a secret for its signed `session_data` cookie cache.
 * We never hand that cookie to anyone, so derive one from AUTH_HANDOFF_KEY
 * rather than adding another variable.
 */
function cookieSecret(): string {
  return createHmac("sha256", authHandoffKey())
    .update("neon-auth-session-data")
    .digest("base64");
}

/** A Neon Auth server bound to one call; collects the cookies Neon sets. */
function neonAuthForCall(): { auth: NeonAuthServer; cookies: Cookie[] } {
  const cookies: Cookie[] = [];
  const auth = createAuthServer({
    baseUrl: neonAuthBaseUrl(),
    cookieSecret: cookieSecret(),
    context: () => ({
      getCookies: () => "",
      setCookie: (name, value) => {
        if (value) cookies.push({ name, value });
      },
      getHeader: () => null,
      getOrigin: () => apiPublicOrigin(),
      getFramework: () => "sculpted-api",
    }),
  });
  return { auth, cookies };
}

type NeonError = { status: number; code?: string; message?: string } | null;

function toHttpError(path: string, error: NonNullable<NeonError>): HttpError {
  switch (error.status) {
    case 401:
      return new HttpError(401, "Invalid email or password", "invalid_credentials");
    case 403:
      return new HttpError(
        403,
        "Verify your email address, then sign in",
        "email_not_verified",
      );
    case 422:
      return new HttpError(409, "An account with this email already exists", "email_taken");
    case 429:
      return new HttpError(429, "Too many attempts, try again later", "rate_limited");
  }
  if (error.status === 400) {
    // Better Auth's 400s here are input problems (password too short/long,
    // invalid email); its message is safe and useful to show.
    return new HttpError(400, error.message || "Invalid request", "invalid_request");
  }
  console.error(`Neon Auth ${path} -> ${error.status} ${error.code ?? ""}`);
  return new HttpError(502, "Sign-in service error", "auth_upstream_error");
}

async function tokenPairFor(
  path: string,
  cookies: Cookie[],
  error: NeonError,
): Promise<TokenPair> {
  if (error) throw toHttpError(path, error);
  const sessionCookie = findSessionCookie(cookies);
  if (!sessionCookie) {
    // Sign-up succeeded but "Verify email at signup" is on for this branch,
    // so Neon withheld the session until the address is verified.
    throw new HttpError(
      403,
      "Verify your email address, then sign in",
      "email_not_verified",
    );
  }
  const { tokens, session } = await issueAccessToken(sessionCookie);
  return {
    ...tokens,
    user: {
      id: session.user.id,
      name: session.user.name ?? "",
      email: session.user.email,
      image: session.user.image ?? null,
    },
    isNewUser: await needsOnboarding(session.user.id),
  };
}

/** Creates a Neon Auth user with email + password and signs it in. */
export async function signUpWithEmail(input: EmailSignUpRequest): Promise<TokenPair> {
  const { auth, cookies } = neonAuthForCall();
  const { error } = await auth.signUp.email({
    email: input.email,
    password: input.password,
    name: input.name ?? "",
  });
  return tokenPairFor("/sign-up/email", cookies, error);
}

/** Signs an existing email + password user in. */
export async function signInWithEmail(input: EmailSignInRequest): Promise<TokenPair> {
  const { auth, cookies } = neonAuthForCall();
  const { error } = await auth.signIn.email({
    email: input.email,
    password: input.password,
  });
  return tokenPairFor("/sign-in/email", cookies, error);
}
