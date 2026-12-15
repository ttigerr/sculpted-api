import { defineConfig } from "@neon/config/v1";

// Lakebase Postgres plus Neon Auth (Managed Better Auth). Sign-in is Google
// through Neon Auth; the API verifies Neon Auth JWTs and app tables reference
// neon_auth."user". Run `neon deploy` on a branch before its first migration.
// Add `buckets` back here if profile photo uploads are introduced.
export default defineConfig({
  auth: true,
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
