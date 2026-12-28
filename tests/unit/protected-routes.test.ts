// Every data route must sit behind the Neon JWT check. These calls carry no
// or a malformed token, so they must 401 before touching the database.
import * as compass from "@/app/api/compass/route";
import * as me from "@/app/api/me/route";
import * as integrations from "@/app/api/me/integrations/route";
import * as virtues from "@/app/api/me/virtues/route";
import * as tasks from "@/app/api/tasks/route";
import * as task from "@/app/api/tasks/[id]/route";
import * as health from "@/app/api/health/route";

type AnyHandler = (req: Request, ctx: unknown) => Promise<Response>;

const ctx = { params: Promise.resolve({ id: "5f0e9f8e-1c1d-4b7a-9d3e-2f1a0c9b8a7d" }) };

const protectedHandlers: [string, AnyHandler][] = [
  ["GET /api/compass", compass.GET],
  ["POST /api/compass", compass.POST],
  ["GET /api/me", me.GET],
  ["PATCH /api/me", me.PATCH],
  ["DELETE /api/me", me.DELETE],
  ["GET /api/me/integrations", integrations.GET],
  ["PUT /api/me/integrations", integrations.PUT],
  ["GET /api/me/virtues", virtues.GET],
  ["PUT /api/me/virtues", virtues.PUT],
  ["GET /api/tasks", tasks.GET],
  ["POST /api/tasks", tasks.POST],
  ["PATCH /api/tasks/[id]", task.PATCH as AnyHandler],
  ["DELETE /api/tasks/[id]", task.DELETE as AnyHandler],
];

function request(name: string, headers: Record<string, string> = {}) {
  const method = name.split(" ")[0];
  return new Request("https://api.test.example/api/x?fromDate=2026-12-01", {
    method,
    headers,
    body: method === "GET" || method === "DELETE" ? undefined : "{}",
  });
}

describe.each(protectedHandlers)("%s", (name, handler) => {
  it("401s without a token", async () => {
    const res = await handler(request(name), ctx);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: "Missing bearer token", code: "missing_token" });
  });

  it("401s with an invalid token", async () => {
    const res = await handler(request(name, { authorization: "Bearer garbage" }), ctx);
    expect(res.status).toBe(401);
  });
});

it("GET /api/health is public", async () => {
  const res = health.GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});
