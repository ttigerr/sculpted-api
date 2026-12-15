import { MePatch } from "@/contract";
import { readJson } from "@/lib/errors";
import { deleteMe, getMe, updateMe } from "@/lib/me";
import { withAuth } from "@/lib/with-auth";

export const GET = withAuth(async (_req, user) => {
  return Response.json(await getMe(user.id));
});

export const PATCH = withAuth(async (req, user) => {
  const patch = MePatch.parse(await readJson(req));
  return Response.json(await updateMe(user.id, patch));
});

// Deletes the account and everything in it: the Neon Auth user, its sessions,
// and (by ON DELETE CASCADE) profile, virtues, compass entries and tasks.
export const DELETE = withAuth(async (_req, user) => {
  await deleteMe(user.id);
  return new Response(null, { status: 204 });
});
