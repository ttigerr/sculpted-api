// End-to-end API tests against a real, disposable Neon branch with Managed
// Auth enabled and migrations applied. They mint real Neon Auth JWTs through
// email sign-up (localhost is a pre-trusted origin), so they need:
//   INTEGRATION_DATABASE_URL        pooled connection string of the branch
//   INTEGRATION_NEON_AUTH_BASE_URL  the branch's NEON_AUTH_BASE_URL
// Without them the suite is skipped. Never point these at production.
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  CompassEntry,
  ErrorBody,
  Me,
  Task,
  TokenPair,
  AccessToken,
  Integrations,
} from "@/contract";
import * as compass from "@/app/api/compass/route";
import * as me from "@/app/api/me/route";
import * as integrations from "@/app/api/me/integrations/route";
import * as virtues from "@/app/api/me/virtues/route";
import * as tasks from "@/app/api/tasks/route";
import * as task from "@/app/api/tasks/[id]/route";
import { POST as tokenRoute } from "@/app/api/auth/mobile/token/route";
import { POST as refreshRoute } from "@/app/api/auth/mobile/refresh/route";
import { POST as signOutRoute } from "@/app/api/auth/mobile/sign-out/route";
import { db } from "@/db";
import { GET as startRoute } from "@/app/api/auth/mobile/start/route";
import { GET as finishRoute } from "@/app/api/auth/mobile/finish/route";
import { createHandoff, unsealStartState } from "@/lib/auth/mobile-bridge";
import { sha256Base64url } from "@/lib/auth/crypto";
import {
  findSessionCookie,
  parseSetCookies,
  type Cookie,
} from "@/lib/auth/neon-auth-client";
import { localDate } from "@/lib/dates";

const enabled = Boolean(
  process.env.INTEGRATION_DATABASE_URL &&
    process.env.INTEGRATION_NEON_AUTH_BASE_URL,
);
const suite = enabled ? describe : describe.skip;
jest.setTimeout(60_000);

const ORIGIN = "http://localhost:3000";
const API = "http://localhost:3000/api";

type Account = { id: string; jwt: string; cookie: Cookie; email: string };

async function signUp(): Promise<Account> {
  const base = process.env.NEON_AUTH_BASE_URL!;
  const email = `it-${randomBytes(6).toString("hex")}@example.com`;
  const res = await fetch(`${base}/sign-up/email`, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: `pw-${randomBytes(12).toString("hex")}`, name: "Integration" }),
  });
  if (!res.ok) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
  const cookie = findSessionCookie(parseSetCookies(res.headers));
  if (!cookie) throw new Error("sign-up set no session cookie");
  const tokenRes = await fetch(`${base}/token`, {
    headers: { Origin: ORIGIN, Cookie: `${cookie.name}=${cookie.value}` },
  });
  const { token } = (await tokenRes.json()) as { token: string };
  const { user } = (await res.json()) as { user: { id: string } };
  return { id: user.id, jwt: token, cookie, email };
}

type Handler = (req: Request, ctx: unknown) => Promise<Response>;

async function call(
  handler: Handler,
  method: string,
  path: string,
  opts: { jwt?: string; body?: unknown; params?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.jwt) headers.authorization = `Bearer ${opts.jwt}`;
  const req = new Request(`${API}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return handler(req, { params: Promise.resolve(opts.params ?? {}) });
}

suite("API against a Neon branch", () => {
  let alice: Account;
  let bob: Account;

  beforeAll(async () => {
    [alice, bob] = await Promise.all([signUp(), signUp()]);
  });

  afterAll(async () => {
    const ids = [alice?.id, bob?.id].filter(Boolean);
    for (const id of ids) {
      await db.execute(sql`delete from neon_auth."user" where id = ${id}`);
    }
  });

  describe("/api/me", () => {
    it("returns the Neon Auth identity with no profile yet", async () => {
      const res = await call(me.GET as Handler, "GET", "/me", { jwt: alice.jwt });
      expect(res.status).toBe(200);
      const body = Me.parse(await res.json());
      expect(body).toMatchObject({ id: alice.id, email: alice.email, name: "Integration", profile: null });
    });

    it("upserts profile fields", async () => {
      const res = await call(me.PATCH as Handler, "PATCH", "/me", {
        jwt: alice.jwt,
        body: { displayName: "Ali", timezone: "UTC", reminderTime: "21:30" },
      });
      expect(res.status).toBe(200);
      const body = Me.parse(await res.json());
      expect(body.profile).toEqual({
        displayName: "Ali",
        firstName: null,
        lastName: null,
        phone: null,
        gender: null,
        birthday: null,
        timezone: "UTC",
        reminderTime: "21:30:00",
      });
      const again = Me.parse(
        await (await call(me.PATCH as Handler, "PATCH", "/me", { jwt: alice.jwt, body: { gender: "Female" } })).json(),
      );
      expect(again.profile).toMatchObject({ displayName: "Ali", gender: "Female", timezone: "UTC" });
    });

    it("persists and returns firstName/lastName/phone", async () => {
      const res = await call(me.PATCH as Handler, "PATCH", "/me", {
        jwt: bob.jwt,
        body: { firstName: "Bob", lastName: "Builder", phone: "+1 555-0100" },
      });
      expect(res.status).toBe(200);
      const body = Me.parse(await res.json());
      expect(body.profile).toMatchObject({
        firstName: "Bob",
        lastName: "Builder",
        phone: "+1 555-0100",
        displayName: null,
      });
      const again = Me.parse(
        await (await call(me.GET as Handler, "GET", "/me", { jwt: bob.jwt })).json(),
      );
      expect(again.profile).toMatchObject({
        firstName: "Bob",
        lastName: "Builder",
        phone: "+1 555-0100",
      });
    });

    it("allows updating displayName without firstName/lastName/phone (fields stay optional)", async () => {
      const res = await call(me.PATCH as Handler, "PATCH", "/me", {
        jwt: bob.jwt,
        body: { displayName: "Bob D." },
      });
      expect(res.status).toBe(200);
      const body = Me.parse(await res.json());
      expect(body.profile).toMatchObject({
        displayName: "Bob D.",
        firstName: "Bob",
        lastName: "Builder",
        phone: "+1 555-0100",
      });
    });
  });

  describe("/api/me/integrations", () => {
    const read = async (jwt: string) =>
      Integrations.parse(
        await (await call(integrations.GET as Handler, "GET", "/me/integrations", { jwt })).json(),
      );

    it("records interest per user and overwrites it", async () => {
      expect(await read(alice.jwt)).toEqual({ answered: false, interested: [] });
      for (const interested of [["garmin"], ["coros"], []]) {
        const res = await call(integrations.PUT as Handler, "PUT", "/me/integrations", {
          jwt: alice.jwt,
          body: { interested },
        });
        expect(res.status).toBe(200);
        expect(await read(alice.jwt)).toEqual({ answered: true, interested });
      }
      expect(await read(bob.jwt)).toEqual({ answered: false, interested: [] });
    });
  });

  describe("daily compass", () => {
    it("409s on get-or-create before any virtues are saved", async () => {
      const res = await call(compass.POST as Handler, "POST", "/compass", { jwt: bob.jwt, body: {} });
      expect(res.status).toBe(409);
      expect(ErrorBody.parse(await res.json()).code).toBe("virtues_not_set");
    });

    it("creates today's entry from saved virtues, then returns the same one", async () => {
      const put = await call(virtues.PUT as Handler, "PUT", "/me/virtues", {
        jwt: alice.jwt,
        body: { virtues: ["Honesty", "Patience", "Courage"] },
      });
      expect(put.status).toBe(200);
      expect(await (await call(virtues.GET as Handler, "GET", "/me/virtues", { jwt: alice.jwt })).json()).toEqual({
        virtues: ["Honesty", "Patience", "Courage"],
      });

      // No body: "today" in the profile timezone (UTC, set above).
      const first = await call(compass.POST as Handler, "POST", "/compass", { jwt: alice.jwt });
      expect(first.status).toBe(201);
      const entry = CompassEntry.parse(await first.json());
      expect(entry).toMatchObject({
        creationDate: localDate("UTC"),
        virtue1: "Honesty",
        virtue2: "Patience",
        virtue3: "Courage",
        virtue1Score: 0,
        overallScore: 0,
      });
      expect(typeof entry.id).toBe("number");

      const second = await call(compass.POST as Handler, "POST", "/compass", {
        jwt: alice.jwt,
        body: { creationDate: entry.creationDate },
      });
      expect(second.status).toBe(200);
      expect(CompassEntry.parse(await second.json()).id).toBe(entry.id);
    });

    it("is race-safe: concurrent get-or-create yields one entry", async () => {
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          call(compass.POST as Handler, "POST", "/compass", { jwt: alice.jwt, body: { creationDate: "2026-01-05" } }),
        ),
      );
      const ids = new Set(
        await Promise.all(results.map(async (r) => CompassEntry.parse(await r.json()).id)),
      );
      expect(ids.size).toBe(1);
    });

    it("upserts a full entry and derives overallScore in the database", async () => {
      const body = {
        creationDate: "2026-01-04",
        virtue1: "Honesty",
        virtue1Score: 8,
        virtue1Note: "kept a promise",
        virtue2: "Patience",
        virtue2Score: 7,
        virtue3: "Courage",
        virtue3Score: 9,
        overallScore: 3, // ignored
      };
      const created = CompassEntry.parse(
        await (await call(compass.POST as Handler, "POST", "/compass", { jwt: alice.jwt, body })).json(),
      );
      expect(created.overallScore).toBe(80);
      const updated = CompassEntry.parse(
        await (
          await call(compass.POST as Handler, "POST", "/compass", {
            jwt: alice.jwt,
            body: { ...body, virtue1Score: 10, virtue1Note: null },
          })
        ).json(),
      );
      expect(updated).toMatchObject({ id: created.id, overallScore: 86 });
      expect(updated.virtue1Note).toBeUndefined();
    });

    it("lists by inclusive date range, ascending, per user", async () => {
      const res = await call(compass.GET as Handler, "GET", "/compass?fromDate=2026-01-04&toDate=2026-01-05", {
        jwt: alice.jwt,
      });
      const list = (await res.json()) as unknown[];
      expect(list.map((e) => CompassEntry.parse(e).creationDate)).toEqual(["2026-01-04", "2026-01-05"]);
      const bobs = await call(compass.GET as Handler, "GET", "/compass?fromDate=2000-01-01", { jwt: bob.jwt });
      expect(await bobs.json()).toEqual([]);
    });

    it("seeds saved virtues from the first full entry (current app onboarding)", async () => {
      await call(compass.POST as Handler, "POST", "/compass", {
        jwt: bob.jwt,
        body: {
          creationDate: "2026-02-01",
          virtue1: "Kindness",
          virtue1Score: 0,
          virtue2: "Humility",
          virtue2Score: 0,
          virtue3: "Gratitude",
          virtue3Score: 0,
        },
      });
      const seeded = await call(compass.POST as Handler, "POST", "/compass", {
        jwt: bob.jwt,
        body: { creationDate: "2026-02-02" },
      });
      expect(seeded.status).toBe(201);
      expect(CompassEntry.parse(await seeded.json())).toMatchObject({
        virtue1: "Kindness",
        virtue2: "Humility",
        virtue3: "Gratitude",
      });
    });
  });

  describe("tasks", () => {
    let taskId: string;

    it("creates with the legacy scheduledAt and returns 201", async () => {
      const res = await call(tasks.POST as Handler, "POST", "/tasks", {
        jwt: alice.jwt,
        body: { title: "Read", scheduledAt: "2026-12-13T17:00:00.000Z" },
      });
      expect(res.status).toBe(201);
      const created = Task.parse(await res.json());
      expect(created).toMatchObject({ title: "Read", description: "", isCompleted: false, scheduledDate: "2026-12-13T17:00:00.000Z" });
      taskId = created.id;
    });

    it("patches, filters and keeps tasks private", async () => {
      const patched = await call(task.PATCH as Handler, "PATCH", `/tasks/${taskId}`, {
        jwt: alice.jwt,
        params: { id: taskId },
        body: { isCompleted: true, description: "ch. 3" },
      });
      expect(Task.parse(await patched.json())).toMatchObject({ isCompleted: true, description: "ch. 3" });

      await call(tasks.POST as Handler, "POST", "/tasks", {
        jwt: alice.jwt,
        body: { title: "Unscheduled" },
      });
      const all = (await (await call(tasks.GET as Handler, "GET", "/tasks", { jwt: alice.jwt })).json()) as unknown[];
      expect(all.map((t) => Task.parse(t).title)).toEqual(["Unscheduled", "Read"]);

      const day = (await (
        await call(tasks.GET as Handler, "GET", "/tasks?from=2026-12-14T00:00:00%2B07:00&to=2026-12-15T00:00:00%2B07:00", {
          jwt: alice.jwt,
        })
      ).json()) as unknown[];
      expect(day.map((t) => Task.parse(t).id)).toEqual([taskId]);

      const open = (await (
        await call(tasks.GET as Handler, "GET", "/tasks?completed=false", { jwt: alice.jwt })
      ).json()) as unknown[];
      expect(open.map((t) => Task.parse(t).title)).toEqual(["Unscheduled"]);

      expect(await (await call(tasks.GET as Handler, "GET", "/tasks", { jwt: bob.jwt })).json()).toEqual([]);
      const foreign = await call(task.PATCH as Handler, "PATCH", `/tasks/${taskId}`, {
        jwt: bob.jwt,
        params: { id: taskId },
        body: { title: "mine now" },
      });
      expect(foreign.status).toBe(404);
      const foreignDelete = await call(task.DELETE as Handler, "DELETE", `/tasks/${taskId}`, {
        jwt: bob.jwt,
        params: { id: taskId },
      });
      expect(foreignDelete.status).toBe(404);
    });

    it("deletes with 204, then 404s", async () => {
      const del = await call(task.DELETE as Handler, "DELETE", `/tasks/${taskId}`, {
        jwt: alice.jwt,
        params: { id: taskId },
      });
      expect(del.status).toBe(204);
      const again = await call(task.DELETE as Handler, "DELETE", `/tasks/${taskId}`, {
        jwt: alice.jwt,
        params: { id: taskId },
      });
      expect(again.status).toBe(404);
    });
  });

  describe("mobile token bridge", () => {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = sha256Base64url(verifier);
    const exchange = (code: string, codeVerifier: string) =>
      call(tokenRoute as Handler, "POST", "/auth/mobile/token", { body: { code, codeVerifier } });

    it("exchanges a PKCE-bound code once, then refreshes and signs out", async () => {
      const code = await createHandoff({ codeChallenge: challenge, userId: bob.id, sessionCookie: bob.cookie, isNewUser: false });

      const res = await exchange(code, verifier);
      expect(res.status).toBe(200);
      const pair = TokenPair.parse(await res.json());
      expect(pair.user).toMatchObject({ id: bob.id, email: bob.email });
      expect(pair.isNewUser).toBe(false);
      // The access token is a real Neon JWT the API accepts.
      const meRes = await call(me.GET as Handler, "GET", "/me", { jwt: pair.accessToken });
      expect(meRes.status).toBe(200);

      expect((await exchange(code, verifier)).status).toBe(400); // replay

      const refreshed = await call(refreshRoute as Handler, "POST", "/auth/mobile/refresh", {
        body: { refreshToken: pair.refreshToken },
      });
      expect(refreshed.status).toBe(200);
      const tokens = AccessToken.parse(await refreshed.json());
      expect((await call(me.GET as Handler, "GET", "/me", { jwt: tokens.accessToken })).status).toBe(200);

      const out = await call(signOutRoute as Handler, "POST", "/auth/mobile/sign-out", {
        body: { refreshToken: tokens.refreshToken },
      });
      expect(out.status).toBe(204);
      const after = await call(refreshRoute as Handler, "POST", "/auth/mobile/refresh", {
        body: { refreshToken: tokens.refreshToken },
      });
      expect(after.status).toBe(401);
    });

    it("starts Google sign-in on Neon and parks the PKCE challenge cookie", async () => {
      const res = await startRoute(
        new Request(`${API}/auth/mobile/start?provider=google&code_challenge=${challenge}&state=integration-state`),
        undefined,
      );
      expect(res.status).toBe(302);
      const location = new URL(res.headers.get("location")!);
      expect(location.protocol).toBe("https:");
      const [cookie] = parseSetCookies(res.headers);
      const parked = unsealStartState(cookie.value);
      expect(parked).toMatchObject({ state: "integration-state", codeChallenge: challenge });
      expect(parked!.neonCookies.length).toBeGreaterThan(0);

      // A bogus verifier cannot be exchanged: the app gets an error deep link.
      jest.spyOn(console, "error").mockImplementation(() => {});
      const fin = await finishRoute(
        new Request(`${API}/auth/mobile/finish?neon_auth_session_verifier=bogus`, {
          headers: { cookie: `${cookie.name}=${cookie.value}` },
        }),
      );
      expect(fin.headers.get("location")).toBe(
        "com.sculpted.app://auth/callback?error=server_error&state=integration-state",
      );
    });

    it("burns the code on a wrong verifier", async () => {
      const fresh = await signUp();
      try {
        const code = await createHandoff({ codeChallenge: challenge, userId: fresh.id, sessionCookie: fresh.cookie, isNewUser: true });
        expect((await exchange(code, randomBytes(32).toString("base64url"))).status).toBe(400);
        expect((await exchange(code, verifier)).status).toBe(400);
      } finally {
        await db.execute(sql`delete from neon_auth."user" where id = ${fresh.id}`);
      }
    });
  });

  describe("DELETE /api/me", () => {
    it("deletes the auth user and cascades all app data", async () => {
      const res = await call(me.DELETE as Handler, "DELETE", "/me", { jwt: alice.jwt });
      expect(res.status).toBe(204);

      const counts = await db.execute<{ n: number }>(sql`
        select (select count(*) from compass_entries where user_id = ${alice.id})
             + (select count(*) from tasks where user_id = ${alice.id})
             + (select count(*) from user_virtues where user_id = ${alice.id})
             + (select count(*) from provider_interests where user_id = ${alice.id})
             + (select count(*) from user_profiles where user_id = ${alice.id})
             + (select count(*) from neon_auth."user" where id = ${alice.id}) as n`);
      expect(Number(counts.rows[0].n)).toBe(0);

      // The JWT is still cryptographically valid for a few minutes, but the
      // account is gone: reads 401 and writes fail the FK and 401 too.
      const meRes = await call(me.GET as Handler, "GET", "/me", { jwt: alice.jwt });
      expect(meRes.status).toBe(401);
      const write = await call(tasks.POST as Handler, "POST", "/tasks", { jwt: alice.jwt, body: { title: "ghost" } });
      expect(write.status).toBe(401);
      expect(ErrorBody.parse(await write.json()).code).toBe("account_deleted");
    });
  });
});
