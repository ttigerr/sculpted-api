import { SignJWT, UnsecuredJWT } from "jose";
import { AuthMe, TokenPair } from "@/contract";
import { POST as signUp } from "@/app/api/auth/email/signup/route";
import { POST as signIn } from "@/app/api/auth/email/signin/route";
import { GET as authMe } from "@/app/api/auth/me/route";
import { unsealRefreshToken } from "@/lib/auth/mobile-bridge";

jest.mock("@/lib/me", () => ({ needsOnboarding: jest.fn(async () => true) }));

const NEON = "https://auth.test.example/neondb/auth";
const API = "https://api.test.example";
const USER = {
  id: "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e",
  name: "Tiger",
  email: "tiger@example.com",
  image: null,
};
const SESSION_COOKIE = "__Secure-neon-auth.session_token";
const sessionBody = {
  session: {
    id: "s1",
    token: "tok",
    userId: USER.id,
    expiresAt: "2026-12-21T10:00:00.000Z",
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
  },
  user: {
    ...USER,
    emailVerified: false,
    createdAt: "2026-12-14T10:00:00.000Z",
    updatedAt: "2026-12-14T10:00:00.000Z",
  },
};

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

const accessToken = () =>
  new UnsecuredJWT({ sub: USER.id }).setExpirationTime("15m").encode();

/** Neon happy path: the auth call sets the session cookie, get-session returns a JWT. */
function neonSignsIn(authPath: string, jwt: string) {
  return mockFetch((url) => {
    if (url === `${NEON}${authPath}`) {
      return json(
        { token: "tok", user: sessionBody.user },
        { setCookie: [`${SESSION_COOKIE}=tok.sig; Path=/; HttpOnly; Secure; SameSite=Lax`] },
      );
    }
    if (url.startsWith(`${NEON}/get-session`)) {
      return json(sessionBody, { headers: { "set-auth-jwt": jwt } });
    }
    return json({ message: "unexpected" }, { status: 500 });
  });
}

function post(handler: typeof signUp, path: string, body: unknown) {
  return handler(
    new Request(`${API}${path}`, { method: "POST", body: JSON.stringify(body) }),
    undefined,
  );
}

afterEach(() => jest.restoreAllMocks());

describe("POST /api/auth/email/signup", () => {
  const body = { email: USER.email, password: "correct-horse-battery", name: "Tiger" };

  it("creates the Neon user and returns a TokenPair", async () => {
    const jwt = accessToken();
    neonSignsIn("/sign-up/email", jwt);
    const res = await post(signUp, "/api/auth/email/signup", body);

    expect(res.status).toBe(201);
    const pair = TokenPair.parse(await res.json());
    expect(pair.accessToken).toBe(jwt);
    expect(pair.user).toEqual(USER);
    expect(pair.isNewUser).toBe(true);
    expect(unsealRefreshToken(pair.refreshToken)).toEqual({ name: SESSION_COOKIE, value: "tok.sig" });

    const upstream = calls.find((c) => c.url === `${NEON}/sign-up/email`)!;
    expect(upstream.init.method).toBe("POST");
    expect(new Headers(upstream.init.headers).get("origin")).toBe(API);
    expect(JSON.parse(String(upstream.init.body))).toEqual(body);
  });

  it("maps an existing email to 409 email_taken", async () => {
    mockFetch(() =>
      json({ code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", message: "User already exists" }, { status: 422 }),
    );
    const res = await post(signUp, "/api/auth/email/signup", body);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("email_taken");
  });

  it("asks for verification when Neon withholds the session", async () => {
    mockFetch(() => json({ token: null, user: sessionBody.user }));
    const res = await post(signUp, "/api/auth/email/signup", body);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("email_not_verified");
  });

  it("rejects a short password without calling Neon", async () => {
    const fetchSpy = mockFetch(() => json({}));
    const res = await post(signUp, "/api/auth/email/signup", { ...body, password: "short" });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("validation_failed");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/email/signin", () => {
  const body = { email: USER.email, password: "correct-horse-battery" };

  it("signs in and returns a TokenPair", async () => {
    const jwt = accessToken();
    neonSignsIn("/sign-in/email", jwt);
    const res = await post(signIn, "/api/auth/email/signin", body);

    expect(res.status).toBe(200);
    const pair = TokenPair.parse(await res.json());
    expect(pair.accessToken).toBe(jwt);
    expect(pair.user.id).toBe(USER.id);
  });

  it("maps bad credentials to 401 invalid_credentials", async () => {
    mockFetch(() =>
      json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" }, { status: 401 }),
    );
    const res = await post(signIn, "/api/auth/email/signin", body);
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("invalid_credentials");
  });
});

describe("GET /api/auth/me", () => {
  it("401s without a token", async () => {
    const res = await authMe(new Request(`${API}/api/auth/me`), undefined);
    expect(res.status).toBe(401);
  });

  it("returns the user from a valid Neon JWT", async () => {
    const { generateKeyPair, exportJWK } = await import("jose");
    const { publicKey, privateKey } = await generateKeyPair("EdDSA", { extractable: true });
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "EdDSA" };
    mockFetch(() => json({ keys: [jwk] }));
    const issuer = new URL(NEON).origin;
    const token = await new SignJWT({ email: USER.email, name: USER.name })
      .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
      .setSubject(USER.id)
      .setIssuer(issuer)
      .setAudience(issuer)
      .setExpirationTime("15m")
      .sign(privateKey);

    const res = await authMe(
      new Request(`${API}/api/auth/me`, { headers: { authorization: `Bearer ${token}` } }),
      undefined,
    );
    expect(res.status).toBe(200);
    expect(AuthMe.parse(await res.json())).toEqual({
      user: { id: USER.id, email: USER.email, name: USER.name },
    });
  });
});
