import { z } from "zod";
import { IsoInstant } from "./common";

export const Task = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  isCompleted: z.boolean(),
  scheduledDate: IsoInstant.nullable(),
  creationDate: IsoInstant,
});
export type Task = z.infer<typeof Task>;

const TaskTitle = z.string().trim().min(1).max(100);
const TaskDescription = z.string().max(1000);

// `scheduledAt` is the legacy name the current app sends; `scheduledDate`
// wins when both are present. Responses always use `scheduledDate`.
export const TaskCreate = z.object({
  title: TaskTitle,
  description: TaskDescription.nullish(),
  isCompleted: z.boolean().optional(),
  scheduledDate: IsoInstant.nullish(),
  scheduledAt: IsoInstant.nullish(),
});
export type TaskCreate = z.infer<typeof TaskCreate>;

export const TaskPatch = TaskCreate.partial().refine(
  (o) => Object.values(o).some((v) => v !== undefined),
  "no fields to update",
);
export type TaskPatch = z.infer<typeof TaskPatch>;

// Optional filters on GET /api/tasks. The task "day" is
// coalesce(scheduledDate, creationDate) within [from, to).
export const TaskListQuery = z.object({
  from: IsoInstant.optional(),
  to: IsoInstant.optional(),
  completed: z.enum(["true", "false"]).optional(),
});
export type TaskListQuery = z.infer<typeof TaskListQuery>;
