import { randomBytes } from "node:crypto";
import {
  randomToken,
  seal,
  sha256Base64url,
  unseal,
  verifyPkceS256,
} from "@/lib/auth/crypto";

describe("PKCE S256", () => {
  // RFC 7636 Appendix B test vector.
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("matches the RFC 7636 vector", () => {
    expect(sha256Base64url(verifier)).toBe(challenge);
    expect(verifyPkceS256(verifier, challenge)).toBe(true);
  });
  it("rejects a wrong verifier or challenge", () => {
    expect(verifyPkceS256(verifier + "x", challenge)).toBe(false);
    expect(verifyPkceS256(verifier, challenge.slice(1))).toBe(false);
  });
});

describe("seal / unseal", () => {
  const key = randomBytes(32);

  it("round-trips", () => {
    const sealed = seal(key, "secret session", "purpose");
    expect(sealed).not.toContain("secret");
    expect(unseal(key, sealed, "purpose")).toBe("secret session");
  });
  it("binds to the purpose (AAD) and key", () => {
    const sealed = seal(key, "secret", "refresh-token");
    expect(unseal(key, sealed, "mobile-start")).toBeNull();
    expect(unseal(randomBytes(32), sealed, "refresh-token")).toBeNull();
  });
  it("rejects tampering and garbage", () => {
    const sealed = seal(key, "secret", "p");
    const flipped = Buffer.from(sealed, "base64url");
    flipped[flipped.length - 1] ^= 1;
    expect(unseal(key, flipped.toString("base64url"), "p")).toBeNull();
    expect(unseal(key, "not-a-token", "p")).toBeNull();
    expect(unseal(key, "", "p")).toBeNull();
  });
  it("produces url-safe random tokens", () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });
});
