import { UnsecuredJWT } from "jose";
import { AccessToken } from "@/contract";
import { GET as start } from "@/app/api/auth/mobile/start/route";
import { GET as finish } from "@/app/api/auth/mobile/finish/route";
import { POST as refreshRoute } from "@/app/api/auth/mobile/refresh/route";
import { POST as signOutRoute } from "@/app/api/auth/mobile/sign-out/route";
import {
  createHandoff,
  sealRefreshToken,
  sealStartState,
  START_COOKIE,
  unsealRefreshToken,
  unsealStartState,
} from "@/lib/auth/mobile-bridge";
import { parseSetCookies } from "@/lib/auth/neon-auth-client";

jest.mock("@/lib/me", () => ({ needsOnboarding: jest.fn(async () => true) }));
jest.mock("@/lib/auth/mobile-bridge", () => ({
  ...jest.requireActual("@/lib/auth/mobile-bridge"),
  createHandoff: jest.fn(async () => "ONE_TIME_CODE"),
}));

const NEON = "https://auth.test.example/neondb/auth";
const API = "https://api.test.example";
const APP = "com.sculpted.app://auth/callback";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const USER = {
  id: "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e",
  name: "Tiger",
  email: "t@x.y",
  image: null,
};
const SESSION_COOKIE = { name: "__Secure-neon-auth.session_token", value: "tok.sig" };

type Call = { url: string; init: RequestInit };
let calls: Call[];

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  calls = [];
  return jest.spyOn(global, "fetch").mockImplementation(async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  });
}

function json(body: unknown, init: { status?: number; setCookie?: string[]; headers?: Record<string, string> } = {}) {
  const headers = new Headers({ "content-type": "application/json", ...init.headers });
  for (const c of init.setCookie ?? []) headers.append("set-cookie", c);
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

function jwt() {
  return new UnsecuredJWT({ sub: USER.id }).setExpirationTime("15m").encode();
}

const sessionBody = {
  session: { expiresAt: "2026-12-21T10:00:00.000Z", token: "tok" },
  user: USER,
};

afterEach(() => jest.restoreAllMocks());

function headerOf(call: Call, name: string) {
  return new Headers(call.init.headers).get(name);
}

describe("GET /api/auth/mobile/start", () => {
  const url = `${API}/api/auth/mobile/start?provider=google&code_challenge=${CHALLENGE}&state=state-123`;

  it("starts Neon social sign-in and parks its cookies in a sealed cookie", async () => {
    mockFetch(() =>
      json(
        { url: "https://accounts.google.com/o/oauth2/v2/auth?x=1", redirect: true },
        { setCookie: ["__Secure-neon-auth.session_challenge=chal; Path=/; Secure; HttpOnly"] },
      ),
    );
    const res = await start(new Request(url), undefined);

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth?x=1");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${NEON}/sign-in/social`);
    expect(calls[0].init.method).toBe("POST");
    expect(headerOf(calls[0], "origin")).toBe(API);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      provider: "google",
      callbackURL: `${API}/api/auth/mobile/finish`,
      errorCallbackURL: `${API}/api/auth/mobile/finish`,
      disableRedirect: true,
    });

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/Path=\/api\/auth\/mobile/);
    const [cookie] = parseSetCookies(res.headers);
    expect(cookie.name).toBe(START_COOKIE);
    expect(unsealStartState(cookie.value)).toMatchObject({
      state: "state-123",
      codeChallenge: CHALLENGE,
      neonCookies: [{ name: "__Secure-neon-auth.session_challenge", value: "chal" }],
    });
  });

  it("sends the browser back to the app when Neon fails", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockFetch(() => json({ code: "PROVIDER_NOT_SUPPORTED" }, { status: 400 }));
    const res = await start(new Request(url), undefined);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${APP}?error=server_error&state=state-123`);
  });

  it("400s on a missing PKCE challenge", async () => {
    const res = await start(new Request(`${API}/api/auth/mobile/start?state=state-123`), undefined);
    expect(res.status).toBe(400);
  });
});

describe("GET /api/auth/mobile/finish", () => {
  function startCookie(expiresAt = Date.now() + 60_000) {
    return `${START_COOKIE}=${sealStartState({
      state: "state-123",
      codeChallenge: CHALLENGE,
      neonCookies: [{ name: "__Secure-neon-auth.session_challenge", value: "chal" }],
      expiresAt,
    })}`;
  }
  const finishReq = (query: string, cookie?: string) =>
    new Request(`${API}/api/auth/mobile/finish${query}`, {
      headers: cookie ? { cookie } : {},
    });

  it("trades the verifier for a session and deep-links a one-time code", async () => {
    mockFetch(() =>
      json(sessionBody, {
        setCookie: [`${SESSION_COOKIE.name}=${SESSION_COOKIE.value}; Path=/; Secure; HttpOnly`],
      }),
    );
    const res = await finish(finishReq("?neon_auth_session_verifier=ver-1", startCookie()));

    expect(calls[0].url).toBe(`${NEON}/get-session?neon_auth_session_verifier=ver-1`);
    expect(headerOf(calls[0], "cookie")).toBe("__Secure-neon-auth.session_challenge=chal");
    expect(createHandoff).toHaveBeenCalledWith({
      codeChallenge: CHALLENGE,
      userId: USER.id,
      sessionCookie: SESSION_COOKIE,
      isNewUser: true,
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${APP}?code=ONE_TIME_CODE&state=state-123`);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`^${START_COOKIE}=; .*Max-Age=0`));
  });

  it.each([
    ["no start cookie", "?neon_auth_session_verifier=v", undefined, "error=invalid_request"],
    ["expired start cookie", "?neon_auth_session_verifier=v", "expired", "error=invalid_request"],
    ["provider denied", "?error=access_denied", "ok", "error=access_denied&state=state-123"],
    ["missing verifier", "", "ok", "error=invalid_request&state=state-123"],
  ])("redirects to the app on %s", async (_label, query, cookie, expected) => {
    const fetchSpy = mockFetch(() => json(null));
    const header =
      cookie === "ok" ? startCookie() : cookie === "expired" ? startCookie(Date.now() - 1) : undefined;
    const res = await finish(finishReq(query, header));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${APP}?${expected}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("redirects with server_error when Neon has no session for the verifier", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockFetch(() => json({ code: "VERIFICATION_NOT_FOUND" }, { status: 400 }));
    const res = await finish(finishReq("?neon_auth_session_verifier=bogus", startCookie()));
    expect(res.headers.get("location")).toBe(`${APP}?error=server_error&state=state-123`);
  });
});

describe("POST /api/auth/mobile/refresh", () => {
  const post = (body: unknown) =>
    refreshRoute(
      new Request(`${API}/api/auth/mobile/refresh`, { method: "POST", body: JSON.stringify(body) }),
      undefined,
    );

  it("returns a fresh JWT for a live session", async () => {
    const accessToken = jwt();
    mockFetch(() => json(sessionBody, { headers: { "set-auth-jwt": accessToken } }));
    const refreshToken = sealRefreshToken(SESSION_COOKIE);
    const res = await post({ refreshToken });

    expect(res.status).toBe(200);
    const body = AccessToken.parse(await res.json());
    expect(body.accessToken).toBe(accessToken);
    expect(body.refreshToken).toBe(refreshToken);
    expect(body.refreshTokenExpiresAt).toBe("2026-12-21T10:00:00.000Z");
    expect(headerOf(calls[0], "cookie")).toBe(`${SESSION_COOKIE.name}=${SESSION_COOKIE.value}`);
  });

  it("falls back to /token and re-wraps a re-issued session cookie", async () => {
    const accessToken = jwt();
    mockFetch((url) =>
      url.endsWith("/token")
        ? json({ token: accessToken })
        : json(sessionBody, { setCookie: [`${SESSION_COOKIE.name}=rotated.sig; Path=/`] }),
    );
    const res = await post({ refreshToken: sealRefreshToken(SESSION_COOKIE) });
    const body = AccessToken.parse(await res.json());
    expect(body.accessToken).toBe(accessToken);
    expect(unsealRefreshToken(body.refreshToken)).toEqual({ name: SESSION_COOKIE.name, value: "rotated.sig" });
    expect(headerOf(calls[1], "cookie")).toBe(`${SESSION_COOKIE.name}=rotated.sig`);
  });

  it("401s when the session is gone", async () => {
    mockFetch(() => json(null));
    const res = await post({ refreshToken: sealRefreshToken(SESSION_COOKIE) });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("session_expired");
  });

  it("401s on a forged refresh token without calling Neon", async () => {
    const fetchSpy = mockFetch(() => json(sessionBody));
    const res = await post({ refreshToken: "forged" });
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/mobile/sign-out", () => {
  it("revokes the Neon session", async () => {
    mockFetch(() => json({ success: true }));
    const res = await signOutRoute(
      new Request(`${API}/api/auth/mobile/sign-out`, {
        method: "POST",
        body: JSON.stringify({ refreshToken: sealRefreshToken(SESSION_COOKIE) }),
      }),
      undefined,
    );
    expect(res.status).toBe(204);
    expect(calls[0].url).toBe(`${NEON}/sign-out`);
    expect(calls[0].init.method).toBe("POST");
    expect(headerOf(calls[0], "origin")).toBe(API);
    expect(headerOf(calls[0], "cookie")).toBe(`${SESSION_COOKIE.name}=${SESSION_COOKIE.value}`);
  });
});
