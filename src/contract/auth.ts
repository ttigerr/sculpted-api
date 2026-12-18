import { z } from "zod";
import { IsoInstant } from "./common";

// base64url without padding, as produced by PKCE S256 and our random codes.
const Base64Url = z.string().regex(/^[A-Za-z0-9_-]+$/, "must be base64url");

export const AuthProvider = z.enum(["google", "apple"]);
export type AuthProvider = z.infer<typeof AuthProvider>;

// GET /api/auth/mobile/start query. code_challenge = base64url(sha256(verifier)).
export const MobileStartQuery = z.object({
  provider: AuthProvider.default("google"),
  code_challenge: Base64Url.length(43),
  code_challenge_method: z.literal("S256").default("S256"),
  state: z.string().min(8).max(200),
});
export type MobileStartQuery = z.infer<typeof MobileStartQuery>;

// POST /api/auth/mobile/token. RFC 7636: verifier is 43-128 chars.
export const MobileTokenRequest = z.object({
  code: Base64Url.min(32).max(128),
  codeVerifier: z
    .string()
    .regex(/^[A-Za-z0-9._~-]{43,128}$/, "must be a 43-128 char PKCE verifier"),
});
export type MobileTokenRequest = z.infer<typeof MobileTokenRequest>;

export const RefreshRequest = z.object({
  refreshToken: z.string().min(1).max(4096),
});
export type RefreshRequest = z.infer<typeof RefreshRequest>;

// POST /api/auth/email/signin. Neon Auth enforces the password policy.
export const EmailSignInRequest = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});
export type EmailSignInRequest = z.infer<typeof EmailSignInRequest>;

// POST /api/auth/email/signup. Neon Auth's default minimum is 8 characters.
export const EmailSignUpRequest = EmailSignInRequest.extend({
  password: z.string().min(8).max(128),
  name: z.string().trim().max(100).optional(),
});
export type EmailSignUpRequest = z.infer<typeof EmailSignUpRequest>;

export const AuthUser = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
});
export type AuthUser = z.infer<typeof AuthUser>;

export const AccessToken = z.object({
  accessToken: z.string(), // Neon Auth JWT (EdDSA), ~15 minutes
  accessTokenExpiresAt: IsoInstant,
  refreshToken: z.string(), // opaque; wraps the Neon session, ~7 days
  refreshTokenExpiresAt: IsoInstant,
});
export type AccessToken = z.infer<typeof AccessToken>;

export const TokenPair = AccessToken.extend({
  user: AuthUser,
  // True until the user has saved their virtues: route them to onboarding.
  isNewUser: z.boolean(),
});
export type TokenPair = z.infer<typeof TokenPair>;

// GET /api/auth/me: the caller as identified by their access token.
export const AuthMe = z.object({
  user: z.object({
    id: z.uuid(),
    email: z.string().nullable(),
    name: z.string().nullable(),
  }),
});
export type AuthMe = z.infer<typeof AuthMe>;
