import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "../external/neon-auth";

// Short-lived, single-use records for the mobile sign-in bridge: the browser
// leg (/api/auth/mobile/finish) stores the Neon session here, and the app
// redeems it once with its PKCE verifier (/api/auth/mobile/token).
export const authHandoffs = pgTable(
  "auth_handoffs",
  {
    // base64url(sha256(code)); the plain code only ever exists in the deep link.
    codeHash: text("code_hash").primaryKey(),
    // PKCE S256 challenge sent by the app to /api/auth/mobile/start.
    codeChallenge: text("code_challenge").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    // AES-256-GCM encrypted refresh token (Neon session cookie).
    sessionTokenEnc: text("session_token_enc").notNull(),
    isNewUser: boolean("is_new_user").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [index("auth_handoffs_expires_idx").on(t.expiresAt)],
);
