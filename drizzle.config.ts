import { defineConfig } from "drizzle-kit";

// Only ./src/db/schema is migrated. The neon_auth mirror in src/db/external is
// owned by Neon Auth, and schemaFilter keeps drizzle-kit away from it.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema",
  out: "./src/db/migrations",
  schemaFilter: ["public"],
  dbCredentials: {
    url: process.env.DATABASE_URL_UNPOOLED!,
  },
  strict: true,
  verbose: true,
});
