import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWK,
} from "jose";
import { createAccessTokenVerifier, requireUser } from "@/lib/auth/access-token";
import { HttpError } from "@/lib/http-error";

const ISSUER = "https://ep-test.neonauth.example.neon.tech";
const SUB = "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e";

let privateKey: CryptoKey;
let jwk: JWK;

beforeAll(async () => {
  const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  privateKey = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "EdDSA" };
});

function verifier() {
  return createAccessTokenVerifier({
    jwks: createLocalJWKSet({ keys: [jwk] }),
    issuer: ISSUER,
  });
}

async function token(
  claims: Record<string, unknown> = {},
  opts: { iss?: string; aud?: string; exp?: string | number; sub?: string } = {},
) {
  return new SignJWT({ email: "t@x.y", name: "Tiger", role: "authenticated", ...claims })
    .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
    .setSubject(opts.sub ?? SUB)
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? ISSUER)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "15m")
    .sign(privateKey);
}

async function rejection(promise: Promise<unknown>): Promise<HttpError> {
  const err = await promise.then(
    () => {
      throw new Error("expected rejection");
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  return err as HttpError;
}

describe("createAccessTokenVerifier", () => {
  it("accepts a valid Neon Auth JWT and returns the user", async () => {
    await expect(verifier()(await token())).resolves.toEqual({
      id: SUB,
      email: "t@x.y",
      name: "Tiger",
    });
  });

  it.each([
    ["wrong issuer", { iss: "https://evil.example" }],
    ["wrong audience", { aud: "https://other.example" }],
    ["expired", { exp: Math.floor(Date.now() / 1000) - 60 }],
    ["non-uuid sub", { sub: "google-oauth2|123" }],
  ])("rejects %s with 401", async (_label, opts) => {
    const err = await rejection(verifier()(await token({}, opts)));
    expect(err.status).toBe(401);
  });

  it("rejects a token signed by another key", async () => {
    const other = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const forged = await new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA", kid: "k1" })
      .setSubject(SUB)
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setExpirationTime("15m")
      .sign(other.privateKey);
    expect((await rejection(verifier()(forged))).status).toBe(401);
  });

  it("rejects a non-EdDSA algorithm", async () => {
    const hs = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(SUB)
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setExpirationTime("15m")
      .sign(new Uint8Array(32));
    expect((await rejection(verifier()(hs))).status).toBe(401);
  });

  it("rejects banned users with 403", async () => {
    const err = await rejection(verifier()(await token({ banned: true })));
    expect(err.status).toBe(403);
  });
});

describe("requireUser", () => {
  const req = (authorization?: string) =>
    new Request("https://api.test.example/api/me", {
      headers: authorization ? { authorization } : {},
    });

  it("401s without a bearer token", async () => {
    expect((await rejection(requireUser(req()))).code).toBe("missing_token");
    expect((await rejection(requireUser(req("Basic abc")))).code).toBe("missing_token");
  });

  it("401s on a malformed token without contacting the JWKS", async () => {
    const fetchSpy = jest.spyOn(global, "fetch");
    expect((await rejection(requireUser(req("Bearer not.a.jwt")))).status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("ignores the dev-token outside next dev", async () => {
    process.env.DEV_AUTH_BYPASS = "true";
    process.env.DEV_USER_ID = SUB;
    try {
      expect((await rejection(requireUser(req("Bearer dev-token")))).status).toBe(401);
    } finally {
      process.env.DEV_AUTH_BYPASS = "false";
      delete process.env.DEV_USER_ID;
    }
  });
});
