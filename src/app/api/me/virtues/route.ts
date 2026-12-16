import { UserVirtuesPut } from "@/contract";
import { readJson } from "@/lib/errors";
import { getUserVirtues, putUserVirtues } from "@/lib/me";
import { withAuth } from "@/lib/with-auth";

// The user's three virtues, in compass slot order. POST /api/compass seeds
// each new day's entry from these.
export const GET = withAuth(async (_req, user) => {
  return Response.json(await getUserVirtues(user.id));
});

export const PUT = withAuth(async (req, user) => {
  const { virtues } = UserVirtuesPut.parse(await readJson(req));
  return Response.json(await putUserVirtues(user.id, virtues));
});
