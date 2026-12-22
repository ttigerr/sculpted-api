// QA-added unit tests (uncommitted): unhappy paths for PATCH /api/me that
// don't require a live database, since requireUser() throws on bad/missing
// tokens before any query runs.
import { PATCH, GET } from "@/app/api/me/route";

function req(method: string, body?: unknown, headers?: Record<string, string>) {
  return new Request("https://api.test.example/api/me", {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// withAuth's wrapper signature is (req, ctx); /api/me has no route params,
// so an empty object stands in for ctx.
const ctx = {};

describe("PATCH /api/me — unhappy paths (no DB required)", () => {
  it("401s when the Authorization header is missing", async () => {
    const res = await PATCH(req("PATCH", { firstName: "Bob" }), ctx);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error?.code ?? body.code).toBe("missing_token");
  });

  it("401s on GET /api/me with no token too", async () => {
    const res = await GET(req("GET"), ctx);
    expect(res.status).toBe(401);
  });

  it("401s (auth checked) even with an empty patch body `{}`", async () => {
    // Auth is verified before the body is parsed/validated, so an empty body
    // with no token still surfaces 401, not a 400 "no fields to update".
    const res = await PATCH(req("PATCH", {}), ctx);
    expect(res.status).toBe(401);
  });

  it("401s with a garbage bearer token (invalid signature)", async () => {
    const res = await PATCH(
      req("PATCH", { phone: "+1 (555) 019-weird!! not a real phone" }, {
        Authorization: "Bearer not-a-real-jwt",
      }),
      ctx,
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error?.code ?? body.code).toBe("invalid_token");
  });
});
