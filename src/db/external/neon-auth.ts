// Read-only mirror of the table Neon Auth (Managed Better Auth) owns.
//
// This file sits outside drizzle-kit's `schema` path (./src/db/schema) on
// purpose: drizzle must never emit DDL for the `neon_auth` schema. Neon creates
// and migrates it when Auth is enabled on a branch (`auth: true` in neon.ts,
// then `neon deploy`). App tables reference `neon_auth."user"(id)` with
// ON DELETE CASCADE, so deleting the auth user removes all of their data.
import { boolean, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const neonAuth = pgSchema("neon_auth");

export const authUser = neonAuth.table("user", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("emailVerified").notNull(),
  image: text("image"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
});
