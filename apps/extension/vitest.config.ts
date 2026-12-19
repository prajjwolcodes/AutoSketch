import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

// WxtVitest applies the WXT config (aliases, auto-imports) and an in-memory fake `browser` API.
// happy-dom gives every test a DOM: the content script's code and the fake skribbl.io page
// (test/fixtures/, docs/specs/06-testing-release.md §2) run against it.
export default defineConfig({
  plugins: [WxtVitest()],
  test: { environment: "happy-dom" },
});
