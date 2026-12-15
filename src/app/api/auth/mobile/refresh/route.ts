import { RefreshRequest } from "@/contract";
import { readJson } from "@/lib/errors";
import { refresh } from "@/lib/auth/mobile-bridge";
import { withErrors } from "@/lib/with-auth";

// POST /api/auth/mobile/refresh { refreshToken } -> fresh access token.
// 401 when the Neon session is gone (signed out, expired or deleted).
export const POST = withErrors(async (req) => {
  const { refreshToken } = RefreshRequest.parse(await readJson(req));
  return Response.json(await refresh(refreshToken), {
    headers: { "Cache-Control": "no-store" },
  });
});
