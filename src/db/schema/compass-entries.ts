import { sql } from "drizzle-orm";
import {
  check,
  date,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

// One entry per user per local calendar day, with exactly three virtues.
// Scores are 0-10 (the app's counter range). overall_score is a generated
// 0-100 percentage of the three scores; integer division floors, matching
// the app's Math.floor((s1 + s2 + s3) / 30 * 100).
export const compassEntries = pgTable(
  "compass_entries",
  {
    // integer (not bigint) so @neondatabase/serverless returns a JS number.
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    // The user's local day, "YYYY-MM-DD".
    entryDate: date("entry_date").notNull(),
    virtue1: text("virtue1").notNull(),
    virtue1Score: smallint("virtue1_score").notNull().default(0),
    virtue1Note: text("virtue1_note"),
    virtue2: text("virtue2").notNull(),
    virtue2Score: smallint("virtue2_score").notNull().default(0),
    virtue2Note: text("virtue2_note"),
    virtue3: text("virtue3").notNull(),
    virtue3Score: smallint("virtue3_score").notNull().default(0),
    virtue3Note: text("virtue3_note"),
    overallScore: smallint("overall_score")
      .notNull()
      .generatedAlwaysAs(
        sql`((virtue1_score + virtue2_score + virtue3_score) * 100) / 30`,
      ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("compass_entries_user_date_uq").on(t.userId, t.entryDate),
    check(
      "compass_entries_scores_range",
      sql`${t.virtue1Score} between 0 and 10 and ${t.virtue2Score} between 0 and 10 and ${t.virtue3Score} between 0 and 10`,
    ),
    check(
      "compass_entries_notes_length",
      sql`coalesce(length(${t.virtue1Note}), 0) <= 500 and coalesce(length(${t.virtue2Note}), 0) <= 500 and coalesce(length(${t.virtue3Note}), 0) <= 500`,
    ),
  ],
);
