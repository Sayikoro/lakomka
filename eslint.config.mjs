import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored library (copied verbatim, MIT): правило «COPY VERBATIM» запрещает
    // правки движка, поэтому и линтить его не нужно (Task 175).
    "src/components/liquid-glass/**",
  ]),
]);

export default eslintConfig;
