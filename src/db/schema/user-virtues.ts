import { sql } from "drizzle-orm";
import {
  check,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

// The three virtues a user practises. POST /api/compass seeds each new day's
// entry from these rows (positions 1, 2, 3 map to virtue1..virtue3).
export const userVirtues = pgTable(
  "user_virtues",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    virtue: text("virtue").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.position] }),
    check("user_virtues_position_range", sql`${t.position} between 1 and 3`),
  ],
);
