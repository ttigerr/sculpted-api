# sculpted-api

The backend for the Sculpted app (`com.sculpted.app`): a Next.js 16 API on
Lakebase Postgres (Neon) with sign-in through Neon Auth (Managed Better Auth).

- **Data:** Drizzle ORM. Schema in `src/db/schema`, migrations in `src/db/migrations`.
- **Contract:** Zod schemas in `src/contract` are the source of truth for request
  validation and response shapes.
- **Auth:** the app sends `Authorization: Bearer <Neon Auth JWT>`. The API verifies
  it statelessly (EdDSA, JWKS from `{NEON_AUTH_BASE_URL}/.well-known/jwks.json`,
  `iss` = `aud` = the Neon Auth origin). App tables reference `neon_auth."user"(id)`
  with `ON DELETE CASCADE`, so there is no separate users table.

## Endpoints

All paths are under `/api`. Errors are `{ message, code?, issues? }`.

| Method & path | Auth | Notes |
| --- | --- | --- |
| `GET /health` | none | `{ status: "ok" }` |
| `GET /me` | JWT | `{ id, name, email, image, profile \| null }` |
| `PATCH /me` | JWT | any of `displayName, gender, birthday, timezone, reminderTime` |
| `DELETE /me` | JWT | 204. Deletes the Neon Auth user; everything else cascades |
| `GET /me/virtues`, `PUT /me/virtues` | JWT | the user's three virtues, `{ virtues: [v1, v2, v3] }` |
| `GET /me/integrations`, `PUT /me/integrations` | JWT | interest in connecting `garmin` / `coros` (nothing is connected). PUT `{ interested: [...] }`; both return `{ answered, interested }`, `answered` false until the first PUT |
| `GET /compass?fromDate&toDate` | JWT | entries in the inclusive date range, oldest first |
| `POST /compass` | JWT | full entry: upsert by `creationDate`. `{}` or `{ creationDate }`: get-or-create that day's entry (default today in the profile timezone) from the saved virtues; 201 when created, 409 `virtues_not_set` when none are saved |
| `GET /tasks?from&to&completed` | JWT | newest first; optional filters on `coalesce(scheduledDate, creationDate)` in `[from, to)` |
| `POST /tasks` | JWT | 201 |
| `PATCH /tasks/{id}`, `DELETE /tasks/{id}` | JWT | 404 when not the caller's task |
| `GET /auth/mobile/start` | none | browser leg of mobile sign-in (below) |
| `GET /auth/mobile/finish` | Neon redirect | deep-links `com.sculpted.app://auth/callback?code&state` |
| `POST /auth/mobile/token` | PKCE | `{ code, codeVerifier }` → `TokenPair` |
| `POST /auth/mobile/refresh` | refresh token | `{ refreshToken }` → fresh access token; 401 when the session is gone |
| `POST /auth/mobile/sign-out` | refresh token | `{ refreshToken }` → 204, revokes the Neon session |
| `POST /auth/email/signup` | none | `{ email, password, name? }` → 201 `TokenPair`; 409 `email_taken`, 403 `email_not_verified` when the branch requires verification |
| `POST /auth/email/signin` | none | `{ email, password }` → `TokenPair`; 401 `invalid_credentials` |
| `GET /auth/me` | JWT | `{ user: { id, email, name } }` from the access token (no database call) |

The first full compass entry a user posts also saves its virtues as the user's
virtues (when none are saved yet), so later days can be auto-created.

### Mobile sign-in (React Native)

Managed Neon Auth cannot redirect to an app URL scheme and does not accept native
ID tokens, so the app signs in through a system browser sheet
(`ASWebAuthenticationSession` / Custom Tabs) and this API bridges back:

1. The app creates `state` and a PKCE verifier, then opens
   `GET /api/auth/mobile/start?provider=google&code_challenge=<S256>&state=<nonce>`.
2. The API starts Neon's social sign-in (sending `API_PUBLIC_ORIGIN` as `Origin`),
   keeps Neon's challenge cookie in a sealed, HttpOnly cookie, and redirects to Google.
3. Neon redirects to `/api/auth/mobile/finish?neon_auth_session_verifier=…`. The API
   exchanges the verifier for the Neon session, stores it behind a one-time code
   (`auth_handoffs`: hashed, single use, 60 s), and redirects to
   `com.sculpted.app://auth/callback?code&state`.
4. The app posts `{ code, codeVerifier }` to `/api/auth/mobile/token` and gets a
   `TokenPair`: a ~15 minute Neon JWT (access token) and an opaque refresh token that
   wraps the ~7 day Neon session. `isNewUser` is true until the user saves virtues.

### Email and password

`POST /api/auth/email/signup` and `/signin` call Neon Auth's email + password
sign-up and sign-in through the `@neon/auth` server toolkit (`createAuthServer`),
sending `API_PUBLIC_ORIGIN` as `Origin`. The Neon session cookie they return never
reaches the app: it is wrapped into the same `TokenPair` as the Google flow, so
`/auth/mobile/refresh` and `/auth/mobile/sign-out` work for both. Neon Auth enforces
the password policy (minimum 8 characters by default).

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | pooled connection string (runtime) |
| `DATABASE_URL_UNPOOLED` | direct connection string (migrations) |
| `NEON_AUTH_BASE_URL` | the branch's Managed Auth URL (written by `neon env pull`) |
| `NEON_AUTH_JWKS_URL` | optional; defaults to `{NEON_AUTH_BASE_URL}/.well-known/jwks.json` |
| `API_PUBLIC_ORIGIN` | public origin of this API, e.g. `https://api.example.com`. Must be a Neon Auth trusted domain (`neon neon-auth domain add <origin>`); localhost is pre-trusted |
| `AUTH_HANDOFF_KEY` | 32 random bytes, base64 or hex (`openssl rand -base64 32`); encrypts sign-in handoffs and refresh tokens. Rotating it signs every mobile user out |
| `MOBILE_AUTH_REDIRECT` | optional; defaults to `com.sculpted.app://auth/callback` |
| `DEV_AUTH_BYPASS`, `DEV_USER_ID` | `next dev` only: accept `Bearer dev-token` as the given `neon_auth.user` id |

## Neon setup

`neon.ts` declares `auth: true`. On each branch (dev, staging, production), before
the first migration:

```bash
neon deploy                 # enables Neon Auth; neon_auth."user" must exist for the FKs
neon env pull               # DATABASE_URL*, NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL
neon neon-auth domain add https://<api-host>
```

Production needs its own Google OAuth client (redirect URI
`{NEON_AUTH_BASE_URL}/callback/google`), configured with
`neon neon-auth oauth-provider update --provider-id google …`. Dev branches can use
Neon's shared Google keys.

## Development

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
```

### Migrations

```bash
npm run db:generate   # after changing src/db/schema; review the SQL
npm run db:migrate    # applies to the current Neon branch
```

`src/db/external/neon-auth.ts` mirrors `neon_auth."user"` for queries and FKs. It
sits outside the drizzle-kit schema path (and `schemaFilter` is `public`), so
drizzle never generates DDL for the Neon-owned schema. CI fails when the schema and
the committed migrations disagree.

### Tests

`npm test` runs the unit suite. The integration suite (`tests/integration`) runs
against a disposable Neon branch with Auth enabled and migrations applied, and is
skipped unless both variables are set:

```bash
INTEGRATION_DATABASE_URL=… INTEGRATION_NEON_AUTH_BASE_URL=… npm run test:integration
```

It creates users through Neon Auth email sign-up, so never point it at production.

### Lint baseline

`npm run lint` uses ESLint bulk suppressions: violations recorded in
`eslint-suppressions.json` are tolerated, and anything new fails. After fixing
recorded violations, run `npm run lint:prune` and commit the smaller file.
