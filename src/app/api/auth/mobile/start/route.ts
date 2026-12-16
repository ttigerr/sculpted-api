import { unstable_rethrow } from "next/navigation";
import { MobileStartQuery } from "@/contract";
import { apiPublicOrigin, mobileAuthRedirect } from "@/lib/env";
import { appRedirectUrl, redirect, serializeCookie } from "@/lib/auth/http";
import {
  sealStartState,
  START_COOKIE,
  START_COOKIE_PATH,
  START_TTL_SECONDS,
} from "@/lib/auth/mobile-bridge";
import { startSocialSignIn } from "@/lib/auth/neon-auth-client";
import { withErrors } from "@/lib/with-auth";

// Opened by the app in ASWebAuthenticationSession / Custom Tabs:
// GET /api/auth/mobile/start?provider=google&code_challenge=<S256>&state=<nonce>
// Starts Neon's social sign-in and sends the browser to the provider.
export const GET = withErrors(async (req) => {
  const params = new URL(req.url).searchParams;
  const query = MobileStartQuery.parse(Object.fromEntries(params));

  const origin = apiPublicOrigin();
  const finishUrl = `${origin}/api/auth/mobile/finish`;
  try {
    const { url, cookies } = await startSocialSignIn({
      provider: query.provider,
      callbackURL: finishUrl,
      errorCallbackURL: finishUrl,
    });
    const sealed = sealStartState({
      state: query.state,
      codeChallenge: query.code_challenge,
      neonCookies: cookies,
      expiresAt: Date.now() + START_TTL_SECONDS * 1000,
    });
    return redirect(
      url,
      serializeCookie(START_COOKIE, sealed, {
        path: START_COOKIE_PATH,
        maxAge: START_TTL_SECONDS,
        secure: origin.startsWith("https://"),
      }),
    );
  } catch (err) {
    unstable_rethrow(err);
    console.error("Mobile sign-in start failed:", err);
    return redirect(
      appRedirectUrl(mobileAuthRedirect(), {
        error: "server_error",
        state: query.state,
      }),
    );
  }
});
