import { RefreshRequest } from "@/contract";
import { readJson } from "@/lib/errors";
import { revoke } from "@/lib/auth/mobile-bridge";
import { withErrors } from "@/lib/with-auth";

// POST /api/auth/mobile/sign-out { refreshToken } -> 204. Revokes the Neon
// session; an already-issued access token stays valid until it expires.
export const POST = withErrors(async (req) => {
  const { refreshToken } = RefreshRequest.parse(await readJson(req));
  await revoke(refreshToken);
  return new Response(null, { status: 204 });
});
