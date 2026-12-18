# Deploy (Vercel + Neon)

sculpted-api is a Next.js API hosted on **Vercel**, backed by **Neon Postgres** and **Neon Auth** (Managed Better Auth: Google and email + password sign-in). The mobile app (`com.sculpted.app`) calls it over HTTPS.

Run this once per environment (preview / production). Every variable name is listed with placeholders in [`.env.example`](../.env.example).

> The legacy Azure files (`infra/main.bicep`, `Dockerfile`) are no longer used by this flow.

---

## 1. Create the Vercel project

1. Vercel dashboard → **Add New… → Project** → import `ttigerr/sculpted-api`.
2. Framework preset: **Next.js** (also pinned in [`vercel.json`](../vercel.json)). Leave build/install commands as defaults.
3. Production branch: Settings → Git → **Production Branch** (`main`). Other branches get preview deployments.
4. Do the first deploy after setting env vars (step 3); note the production URL, e.g. `https://sculpted-api.vercel.app`, or attach a custom domain under Settings → Domains.

## 2. Collect Neon values

In the Neon Console for the project/branch you are deploying:

- **Connection string, pooled** (Connect → "Connection pooling" on) → `DATABASE_URL`.
- **Connection string, direct** (pooling off) → `DATABASE_URL_UNPOOLED` (migrations only).
- **Auth → Configuration**: the branch auth URL → `NEON_AUTH_BASE_URL`. The JWKS is `<NEON_AUTH_BASE_URL>/.well-known/jwks.json`; the JWT issuer/audience is the origin of that URL.

## 3. Set environment variables in Vercel

Vercel → Project → **Settings → Environment Variables**. Add each, choosing the environments it applies to (Production / Preview / Development). Mark secrets as **Sensitive**.

| Name | Required | Value |
| - | - | - |
| `DATABASE_URL` | yes | Neon **pooled** connection string |
| `NEON_AUTH_BASE_URL` | yes | Neon Auth branch URL, no trailing slash |
| `NEON_AUTH_JWKS_URL` | no | Override JWKS URL; defaults to `<NEON_AUTH_BASE_URL>/.well-known/jwks.json` |
| `API_PUBLIC_ORIGIN` | yes | Public origin of this deployment, e.g. `https://sculpted-api.vercel.app` |
| `AUTH_HANDOFF_KEY` | yes | 32 random bytes: `openssl rand -base64 32` (Sensitive) |
| `MOBILE_AUTH_REDIRECT` | no | Defaults to `com.sculpted.app://auth/callback` |

`NEON_AUTH_ISSUER` is not read by the app (the issuer is derived from `NEON_AUTH_BASE_URL`); setting it is harmless. Do **not** add `DATABASE_URL_UNPOOLED` to Vercel — it is for migrations only. Never set `DEV_AUTH_BYPASS` in Vercel.

CLI alternative: `vercel env add <NAME> production`, then `vercel env pull .env.local` for local dev.

Env var changes apply only to new deployments: **Deployments → … → Redeploy** after editing.

Preview deployments get a different URL per deploy; set `API_PUBLIC_ORIGIN` for Preview to a stable branch alias or custom domain, otherwise mobile sign-in won't work on previews.

## 4. Run database migrations

Migrations live in `src/db/migrations` and run with drizzle-kit against the **unpooled** URL (`drizzle.config.ts` reads `DATABASE_URL_UNPOOLED`). Run them before (or right after) the first deploy and whenever a release adds a migration:

```bash
npm ci
DATABASE_URL_UNPOOLED='postgresql://…direct…/neondb?sslmode=require' npm run db:migrate:ci
```

If you use the Neon CLI env linking, `npm run db:migrate` (`neon-env run -- drizzle-kit migrate`) injects the branch URL for you.

Test risky migrations on a Neon branch first, then run against production. Keep migrations **additive** (add columns now, drop them in a later release) — database changes cannot be rolled back with a redeploy.

## 5. Configure Neon Auth and Google OAuth

Sign-in flow: app → `<API>/api/auth/mobile/start` → Neon Auth → Google → Neon Auth → `<API>/api/auth/mobile/finish` → `com.sculpted.app://auth/callback`.

**Neon Auth** (Console → Auth):

- Enable the **Google** provider with your own Google OAuth client ID/secret.
- Add the Vercel deployment origin (`API_PUBLIC_ORIGIN`, e.g. `https://sculpted-api.vercel.app`) to **Trusted domains**. The bridge sends it as `Origin` and as the post-sign-in callback, so Neon Auth rejects the flow unless it is listed. Email + password sign-up and sign-in (`/api/auth/email/*`) send the same `Origin`.
- Email + password is on by default. If you turn on **Verify email at signup**, sign-up returns 403 `email_not_verified` until the user verifies; production email needs custom SMTP.

**Google Cloud Console** → APIs & Services → Credentials → your OAuth 2.0 Web client:

- **Authorized JavaScript origins**: add the Vercel URL, e.g. `https://sculpted-api.vercel.app`.
- **Authorized redirect URIs**: Google redirects to **Neon Auth**, not directly to Vercel, so add the callback URI Neon Auth shows for the Google provider (form: `<NEON_AUTH_BASE_URL>/callback/google`). Neon Auth then forwards the browser to `https://<vercel-url>/api/auth/mobile/finish`.

When the Vercel URL changes (custom domain, new project), update `API_PUBLIC_ORIGIN`, the Neon Auth trusted domain, and the Google JavaScript origin together, then redeploy.

## 6. Verify

```bash
curl https://<vercel-url>/api/health
```

Then point the mobile app's `BACKEND_BASE_URL` at `https://<vercel-url>/api` and run a Google sign-in.

---

## Rollback (code)

Vercel → Deployments → pick the previous good production deployment → **… → Promote to Production** (or **Instant Rollback**).

## Rollback (database)

Not covered by Vercel rollback. Use Neon **instant restore** (Console → Restore) to a point in time if needed, and keep migrations additive so older code keeps working.

## Cost watch

- Vercel Hobby: free for non-commercial use; watch function invocation/duration limits.
- Neon Free: scale-to-zero keeps compute inside the free allowance.
