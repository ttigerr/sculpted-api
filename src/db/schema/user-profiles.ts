import {
  date,
  pgTable,
  text,
  time,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

export const GENDERS = ["Male", "Female", "Other"] as const;
export const DEFAULT_TIMEZONE = "Asia/Vientiane";

// App-owned profile fields. Identity (name, email, image) lives in
// neon_auth."user"; this row is created on the first PATCH /api/me.
export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => authUser.id, { onDelete: "cascade" }),
  displayName: text("display_name"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  phone: text("phone"),
  gender: text("gender", { enum: GENDERS }),
  birthday: date("birthday"),
  timezone: text("timezone").notNull().default(DEFAULT_TIMEZONE),
  reminderTime: time("reminder_time"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});
