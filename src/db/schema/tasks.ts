import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

// A task's "day" is coalesce(scheduled_at, created_at), bucketed by the
// client's timezone; tasks_user_day_idx serves those range reads.
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    isCompleted: boolean("is_completed").notNull().default(false),
    // Set by the server when isCompleted flips to true; cleared on false.
    completedAt: timestamp("completed_at", { withTimezone: true }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("tasks_user_day_idx").on(
      t.userId,
      sql`coalesce(${t.scheduledAt}, ${t.createdAt})`,
    ),
    index("tasks_user_created_idx").on(t.userId, t.createdAt.desc()),
    check("tasks_title_length", sql`length(${t.title}) between 1 and 100`),
    check(
      "tasks_description_length",
      sql`length(${t.description}) <= 1000`,
    ),
  ],
);
