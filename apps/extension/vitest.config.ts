import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

// WxtVitest applies the WXT config (aliases, auto-imports) and an in-memory fake `browser` API.
export default defineConfig({
  plugins: [WxtVitest()],
});
