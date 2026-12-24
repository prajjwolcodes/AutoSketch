import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/.output/",
    "**/.wxt/",
    "**/.next/",
    "**/next-env.d.ts",
    "**/coverage/",
    "apps/api/public/data/",
    "apps/extension/e2e/out/",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Plain JS files in this repo are build/tool configs that run in Node.
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: { globals: globals.node },
  },
  // Last: turn off rules that conflict with Prettier's formatting.
  prettier,
);
