import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema/tasks";
import type { Task, TaskCreate, TaskListQuery, TaskPatch } from "@/contract";
import { HttpError } from "./http-error";

type TaskRow = typeof tasks.$inferSelect;
type TaskUpdate = Partial<typeof tasks.$inferInsert>;

export function toTaskDto(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    isCompleted: row.isCompleted,
    scheduledDate: row.scheduledAt?.toISOString() ?? null,
    creationDate: row.createdAt.toISOString(),
  };
}

/** `scheduledDate` wins over the legacy `scheduledAt` alias. */
function scheduledFrom(body: TaskPatch): Date | null | undefined {
  const value =
    body.scheduledDate !== undefined ? body.scheduledDate : body.scheduledAt;
  if (value === undefined) return undefined;
  return value === null ? null : new Date(value);
}

/** Maps a create/patch body onto columns, leaving absent fields untouched. */
export function toTaskColumns(body: TaskPatch, now = new Date()): TaskUpdate {
  const columns: TaskUpdate = {};
  if (body.title !== undefined) columns.title = body.title;
  if (body.description !== undefined) {
    columns.description = body.description ?? "";
  }
  if (body.isCompleted !== undefined) {
    columns.isCompleted = body.isCompleted;
    columns.completedAt = body.isCompleted ? now : null;
  }
  const scheduledAt = scheduledFrom(body);
  if (scheduledAt !== undefined) columns.scheduledAt = scheduledAt;
  return columns;
}

const taskDay = sql`coalesce(${tasks.scheduledAt}, ${tasks.createdAt})`;

export async function listTasks(
  userId: string,
  query: TaskListQuery,
): Promise<Task[]> {
  const rows = await db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.userId, userId),
        query.from ? gte(taskDay, new Date(query.from)) : undefined,
        query.to ? lt(taskDay, new Date(query.to)) : undefined,
        query.completed
          ? eq(tasks.isCompleted, query.completed === "true")
          : undefined,
      ),
    )
    .orderBy(desc(tasks.createdAt));
  return rows.map(toTaskDto);
}

export async function createTask(
  userId: string,
  body: TaskCreate,
): Promise<Task> {
  const [row] = await db
    .insert(tasks)
    .values({ ...toTaskColumns(body), userId, title: body.title })
    .returning();
  return toTaskDto(row);
}

export async function updateTask(
  userId: string,
  taskId: string,
  body: TaskPatch,
): Promise<Task> {
  const [row] = await db
    .update(tasks)
    .set(toTaskColumns(body))
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .returning();
  if (!row) throw new HttpError(404, "Task not found", "not_found");
  return toTaskDto(row);
}

export async function deleteTask(userId: string, taskId: string): Promise<void> {
  const deleted = await db
    .delete(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .returning({ id: tasks.id });
  if (deleted.length === 0) {
    throw new HttpError(404, "Task not found", "not_found");
  }
}
