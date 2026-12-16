import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Baseline: pre-existing violations are recorded in eslint-suppressions.json
// (ESLint bulk suppressions), so `npm run lint` fails only on new ones.
// After fixing old violations, run `npm run lint:prune` to shrink the baseline.
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    "src/db/migrations/**",
  ]),
]);
