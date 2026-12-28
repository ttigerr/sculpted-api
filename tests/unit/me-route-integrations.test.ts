// GET/PUT /api/me/integrations against the real drizzle neon-http client, with
// only the network boundary (the neon query function) faked.
import { GET, PUT } from "@/app/api/me/integrations/route";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/access-token";
import { HttpError } from "@/lib/http-error";

const USER_ID = "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d";

jest.mock("@/lib/auth/access-token", () => ({
  requireUser: jest.fn(async () => ({ id: "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d" })),
}));

jest.mock("@neondatabase/serverless", () => {
  const query = jest.fn();
  return {
    ...jest.requireActual("@neondatabase/serverless"),
    neon: () => ({ query }),
  };
});

const query = (db.$client as unknown as { query: jest.Mock }).query;

const SELECT_SQL =
  'select "provider", "interested" from "provider_interests" where "provider_interests"."user_id" = $1';
const UPSERT_SQL =
  'insert into "provider_interests" ("user_id", "provider", "interested", "created_at", "updated_at") values ($1, $2, $3, default, default), ($4, $5, $6, default, default) on conflict ("user_id","provider") do update set "interested" = excluded.interested, "updated_at" = $7';

/** Rows of provider_interests, keyed by provider (one user). */
let rows: Map<string, boolean>;

beforeEach(() => {
  rows = new Map();
  query.mockReset().mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.startsWith("select")) return { rows: [...rows] };
    for (let i = 0; i + 2 < params.length; i += 3) {
      rows.set(params[i + 1] as string, params[i + 2] as boolean);
    }
    return { rows: [] };
  });
});

function request(method: string, body?: unknown) {
  return new Request("https://api.test.example/api/me/integrations", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const get = () => GET(request("GET"), {});
const put = (body: unknown) => PUT(request("PUT", body), {});

describe("/api/me/integrations", () => {
  it("is unanswered before the first PUT", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answered: false, interested: [] });
    expect(query.mock.calls.map(([sql, params]) => [sql, params])).toEqual([
      [SELECT_SQL, [USER_ID]],
    ]);
  });

  it("saves every provider in a single upsert, and GET reflects it", async () => {
    const res = await put({ interested: ["garmin"] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answered: true, interested: ["garmin"] });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toBe(UPSERT_SQL);
    expect(params).toEqual([USER_ID, "garmin", true, USER_ID, "coros", false, expect.any(String)]);
    expect(await (await get()).json()).toEqual({ answered: true, interested: ["garmin"] });
  });

  it("counts declining everything as answered", async () => {
    await put({ interested: ["garmin", "coros"] });
    const res = await put({ interested: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answered: true, interested: [] });
    expect([...rows]).toEqual([["garmin", false], ["coros", false]]);
  });

  it.each([
    ["an unknown provider", { interested: ["fitbit"] }],
    ["a missing list", {}],
    ["an unknown key", { interested: [], extra: true }],
  ])("400s on %s without writing", async (_label, body) => {
    const res = await put(body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("validation_failed");
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", get],
    ["PUT", () => put({ interested: [] })],
  ])("401s on %s without auth", async (_method, send) => {
    jest
      .mocked(requireUser)
      .mockRejectedValueOnce(new HttpError(401, "Missing bearer token", "missing_token"));
    const res = await send();
    expect(res.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });
});
