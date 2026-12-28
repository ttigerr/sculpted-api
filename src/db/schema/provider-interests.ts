import {
  boolean,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

export const PROVIDERS = ["garmin", "coros"] as const;

// Whether a user wants to connect a device vendor. Interest only: nothing
// connects to the vendor. No rows means the user has not been asked yet.
export const providerInterests = pgTable(
  "provider_interests",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: PROVIDERS }).notNull(),
    interested: boolean("interested").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);
