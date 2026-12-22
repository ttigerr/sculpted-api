import {
  CompassEntry,
  CompassUpsert,
  IsoDate,
  MePatch,
  MobileStartQuery,
  MobileTokenRequest,
  TaskCreate,
  TaskListQuery,
  TaskPatch,
  TokenPair,
  UserVirtuesPut,
} from "@/contract";

describe("IsoDate", () => {
  it.each(["2026-12-14", "2024-02-29"])("accepts %s", (value) => {
    expect(IsoDate.safeParse(value).success).toBe(true);
  });
  it.each(["2026-02-30", "2025-02-29", "2026-13-01", "26-12-14", "2026-12-14T00:00:00Z", ""])(
    "rejects %s",
    (value) => {
      expect(IsoDate.safeParse(value).success).toBe(false);
    },
  );
});

const upsert = {
  creationDate: "2026-12-14",
  virtue1: "Honesty",
  virtue1Score: 8,
  virtue2: "Patience",
  virtue2Score: 7,
  virtue3: "Courage",
  virtue3Score: 9,
};

describe("CompassUpsert", () => {
  it("accepts the app's full Compass body, including id and overallScore", () => {
    const parsed = CompassUpsert.parse({
      ...upsert,
      id: 4,
      overallScore: 80,
      virtue1Note: "kept a promise",
    });
    expect(parsed.virtue1Note).toBe("kept a promise");
  });
  it("accepts null notes", () => {
    expect(CompassUpsert.safeParse({ ...upsert, virtue2Note: null }).success).toBe(true);
  });
  it("trims virtue names (the app's list has ' Honesty')", () => {
    expect(CompassUpsert.parse({ ...upsert, virtue1: " Honesty" }).virtue1).toBe("Honesty");
  });
  it.each([
    ["score above 10", { virtue1Score: 11 }],
    ["negative score", { virtue2Score: -1 }],
    ["fractional score", { virtue3Score: 2.5 }],
    ["empty virtue", { virtue1: "  " }],
    ["note over 500 chars", { virtue1Note: "x".repeat(501) }],
    ["bad date", { creationDate: "2026-02-30" }],
  ])("rejects %s", (_label, patch) => {
    expect(CompassUpsert.safeParse({ ...upsert, ...patch }).success).toBe(false);
  });
});

describe("CompassEntry", () => {
  it("omits null notes rather than sending null", () => {
    expect(
      CompassEntry.safeParse({ ...upsert, id: 1, overallScore: 80, virtue1Note: null }).success,
    ).toBe(false);
  });
});

describe("TaskCreate / TaskPatch", () => {
  it("accepts the app's create body with the legacy scheduledAt", () => {
    const parsed = TaskCreate.parse({
      title: " Read ",
      description: null,
      scheduledAt: "2026-12-13T17:00:00.000Z",
    });
    expect(parsed.title).toBe("Read");
  });
  it("requires an ISO instant with an offset", () => {
    expect(TaskCreate.safeParse({ title: "x", scheduledDate: "2026-12-13" }).success).toBe(false);
    expect(
      TaskCreate.safeParse({ title: "x", scheduledDate: "2026-12-14T00:00:00+07:00" }).success,
    ).toBe(true);
  });
  it("bounds title and description", () => {
    expect(TaskCreate.safeParse({ title: "" }).success).toBe(false);
    expect(TaskCreate.safeParse({ title: "x".repeat(101) }).success).toBe(false);
    expect(TaskCreate.safeParse({ title: "x", description: "y".repeat(1001) }).success).toBe(false);
  });
  it("rejects an empty patch", () => {
    expect(TaskPatch.safeParse({}).success).toBe(false);
    expect(TaskPatch.safeParse({ isCompleted: true }).success).toBe(true);
    expect(TaskPatch.safeParse({ scheduledDate: null }).success).toBe(true);
  });
  it("validates list filters", () => {
    expect(TaskListQuery.safeParse({ completed: "yes" }).success).toBe(false);
    expect(
      TaskListQuery.safeParse({ from: "2026-12-07T00:00:00+07:00", completed: "false" }).success,
    ).toBe(true);
  });
});

describe("MePatch", () => {
  it("accepts profile fields", () => {
    expect(
      MePatch.safeParse({
        displayName: "Tiger",
        firstName: "Tiger",
        lastName: "Woods",
        phone: "+1 555-0100",
        gender: "Other",
        birthday: "1990-01-31",
        timezone: "Asia/Vientiane",
        reminderTime: "21:30",
      }).success,
    ).toBe(true);
  });
  it("accepts a patch with only firstName/lastName/phone", () => {
    expect(
      MePatch.safeParse({
        firstName: "Tiger",
        lastName: "Woods",
        phone: "+1 555-0100",
      }).success,
    ).toBe(true);
  });
  it("accepts the existing fields without firstName/lastName/phone", () => {
    expect(
      MePatch.safeParse({
        displayName: "Tiger",
        gender: "Other",
        birthday: "1990-01-31",
        timezone: "Asia/Vientiane",
        reminderTime: "21:30",
      }).success,
    ).toBe(true);
  });
  it.each([
    ["unknown timezone", { timezone: "Mars/Olympus" }],
    ["bad reminder time", { reminderTime: "25:00" }],
    ["unknown gender", { gender: "x" }],
    ["email (owned by Google)", { email: "a@b.c" }],
    ["empty patch", {}],
  ])("rejects %s", (_label, body) => {
    expect(MePatch.safeParse(body).success).toBe(false);
  });
});

describe("UserVirtuesPut", () => {
  it("requires exactly three virtues", () => {
    expect(UserVirtuesPut.safeParse({ virtues: ["a", "b"] }).success).toBe(false);
    expect(UserVirtuesPut.safeParse({ virtues: ["a", "b", "c"] }).success).toBe(true);
  });
});

describe("mobile auth contract", () => {
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  it("defaults provider to google and method to S256", () => {
    expect(MobileStartQuery.parse({ code_challenge: challenge, state: "abcdefgh" })).toEqual({
      provider: "google",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "abcdefgh",
    });
  });
  it("rejects plain PKCE and unknown providers", () => {
    const base = { code_challenge: challenge, state: "abcdefgh" };
    expect(MobileStartQuery.safeParse({ ...base, code_challenge_method: "plain" }).success).toBe(false);
    expect(MobileStartQuery.safeParse({ ...base, provider: "github" }).success).toBe(false);
  });
  it("validates the token request verifier", () => {
    const code = "a".repeat(43);
    expect(MobileTokenRequest.safeParse({ code, codeVerifier: "short" }).success).toBe(false);
    expect(
      MobileTokenRequest.safeParse({
        code,
        codeVerifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      }).success,
    ).toBe(true);
  });
  it("describes the TokenPair", () => {
    expect(
      TokenPair.safeParse({
        accessToken: "jwt",
        accessTokenExpiresAt: "2026-12-14T10:15:00.000Z",
        refreshToken: "opaque",
        refreshTokenExpiresAt: "2026-12-21T10:00:00.000Z",
        user: { id: "0b6f9c64-0a3b-4f1e-9a52-6a4c3f0f3b8e", name: "T", email: "t@x.y", image: null },
        isNewUser: true,
      }).success,
    ).toBe(true);
  });
});
