import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const shared = {
  testEnvironment: "node",
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
};

// jose, @neon/auth and the Better Auth packages it imports ship ESM only, so
// let next/jest's SWC transform compile them too.
async function project(config) {
  const resolved = await createJestConfig({ ...shared, ...config })();
  return {
    ...resolved,
    transformIgnorePatterns: [
      "/node_modules/(?!(jose|@neon/auth|better-auth|@better-auth|@better-fetch|better-call|rou3|defu|nanostores|@noble/hashes)/)",
      "^.+\\.module\\.(css|sass|scss)$",
    ],
  };
}

export default async function jestConfig() {
  return {
    projects: [
      await project({
        displayName: "unit",
        testMatch: ["<rootDir>/tests/unit/**/*.test.ts"],
        setupFiles: ["<rootDir>/tests/setup-unit.ts"],
      }),
      // Skipped unless INTEGRATION_DATABASE_URL and
      // INTEGRATION_NEON_AUTH_BASE_URL name a disposable Neon branch.
      await project({
        displayName: "integration",
        testMatch: ["<rootDir>/tests/integration/**/*.test.ts"],
        setupFiles: ["<rootDir>/tests/setup-integration.ts"],
      }),
    ],
  };
}
