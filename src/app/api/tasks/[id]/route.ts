import { z } from "zod";
import { TaskPatch } from "@/contract";
import { HttpError } from "@/lib/http-error";
import { readJson } from "@/lib/errors";
import { deleteTask, updateTask } from "@/lib/tasks";
import { withAuth } from "@/lib/with-auth";

type Ctx = RouteContext<"/api/tasks/[id]">;

// A malformed id cannot name one of the caller's tasks: answer 404, as for
// tasks owned by someone else, rather than leaking a validation error.
async function taskId(ctx: Ctx): Promise<string> {
  const { id } = await ctx.params;
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) throw new HttpError(404, "Task not found", "not_found");
  return parsed.data;
}

export const PATCH = withAuth<Ctx>(async (req, user, ctx) => {
  const id = await taskId(ctx);
  const body = TaskPatch.parse(await readJson(req));
  return Response.json(await updateTask(user.id, id, body));
});

export const DELETE = withAuth<Ctx>(async (_req, user, ctx) => {
  await deleteTask(user.id, await taskId(ctx));
  return new Response(null, { status: 204 });
});
