import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const shared = {
  testEnvironment: "node",
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
};

// jose ships ESM only, so let next/jest's SWC transform compile it too.
async function project(config) {
  const resolved = await createJestConfig({ ...shared, ...config })();
  return {
    ...resolved,
    transformIgnorePatterns: [
      "/node_modules/(?!jose/)",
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
