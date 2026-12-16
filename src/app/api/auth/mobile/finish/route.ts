import { unstable_rethrow } from "next/navigation";
import { apiPublicOrigin, mobileAuthRedirect } from "@/lib/env";
import {
  appRedirectUrl,
  readCookie,
  redirect,
  serializeCookie,
} from "@/lib/auth/http";
import {
  createHandoff,
  START_COOKIE,
  START_COOKIE_PATH,
  unsealStartState,
} from "@/lib/auth/mobile-bridge";
import { exchangeVerifier } from "@/lib/auth/neon-auth-client";
import { HttpError } from "@/lib/http-error";
import { needsOnboarding } from "@/lib/me";

// Neon redirects the browser here after the provider consent screen, with
// `neon_auth_session_verifier` (or `error`). We trade the verifier for the
// Neon session, park it behind a one-time code, and deep-link back to the app.
// Every outcome ends in a redirect to the app so the browser sheet closes.
export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const start = unsealStartState(readCookie(req, START_COOKIE));
  const clearCookie = serializeCookie(START_COOKIE, "", {
    path: START_COOKIE_PATH,
    maxAge: 0,
    secure: apiPublicOrigin().startsWith("https://"),
  });
  const back = (query: Record<string, string>) =>
    redirect(
      appRedirectUrl(mobileAuthRedirect(), { ...query, state: start?.state }),
      clearCookie,
    );

  if (!start) return back({ error: "invalid_request" });

  const providerError = params.get("error");
  if (providerError) {
    return back({ error: providerError === "access_denied" ? "access_denied" : "server_error" });
  }

  const verifier = params.get("neon_auth_session_verifier");
  if (!verifier) return back({ error: "invalid_request" });

  try {
    const session = await exchangeVerifier(verifier, start.neonCookies);
    const code = await createHandoff({
      codeChallenge: start.codeChallenge,
      userId: session.user.id,
      sessionCookie: session.sessionCookie,
      isNewUser: await needsOnboarding(session.user.id),
    });
    return back({ code });
  } catch (err) {
    unstable_rethrow(err);
    if (!(err instanceof HttpError)) {
      console.error("Mobile sign-in finish failed:", err);
    }
    return back({ error: "server_error" });
  }
}
