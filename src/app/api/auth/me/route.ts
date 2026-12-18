import type { AuthMe } from "@/contract";
import { withAuth } from "@/lib/with-auth";

// GET /api/auth/me -> the caller from their access token. Stateless: no
// database or Neon call. Use GET /api/me for the profile.
export const GET = withAuth(async (_req, user) => {
  const body: AuthMe = { user };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
});
