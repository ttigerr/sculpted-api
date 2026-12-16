import { TaskCreate, TaskListQuery } from "@/contract";
import { readJson } from "@/lib/errors";
import { createTask, listTasks } from "@/lib/tasks";
import { withAuth } from "@/lib/with-auth";

// GET /api/tasks[?from=<ISO>&to=<ISO>&completed=true|false], newest first.
// With no parameters it returns every task, as the current app expects.
export const GET = withAuth(async (req, user) => {
  const params = new URL(req.url).searchParams;
  const query = TaskListQuery.parse({
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    completed: params.get("completed") ?? undefined,
  });
  return Response.json(await listTasks(user.id, query));
});

export const POST = withAuth(async (req, user) => {
  const body = TaskCreate.parse(await readJson(req));
  return Response.json(await createTask(user.id, body), { status: 201 });
});
