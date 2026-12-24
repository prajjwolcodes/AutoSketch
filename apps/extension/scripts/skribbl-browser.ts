// T10.9: tries selectors on skribbl.io's page and script in a hidden Chrome that can reach nothing (docs/
// specs/10-skribbl-updates.md §7a). The script runs, because it builds a part of the page, such as the
// toolbar. No room is joined, and no socket opened. e2e/check-skribbl.ts tests this file.
import { chromium } from "playwright";
import type { NamedSelector, Site } from "./skribbl-check.ts";

/** `patienceMs`: how long the script may take to build the page. */
export async function findMissing(
  site: Site,
  selectors: readonly NamedSelector[],
  patienceMs = 10_000,
): Promise<NamedSelector[]> {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    // Off by default in Playwright, but this runs a script that isn't ours.
    chromiumSandbox: true,
    // The routes below answer or block every request. What isn't one, or ever got past them, ends here:
    // no address is found, and WebRTC may not send packets around that.
    args: [
      "--host-resolver-rules=MAP * ~NOTFOUND",
      "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const files = [site.page, site.script];
    let asked = 0;
    await context.route("**/*", (route) => {
      const file = files.find(({ url }) => url === route.request().url());
      if (file === undefined) return route.abort();
      if (file === site.script) asked += 1;
      return route.fulfill({ contentType: file.type, body: file.body });
    });
    await context.routeWebSocket(/.*/, (socket) => socket.close());
    await context.addInitScript(standInForSockets);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
    await page.goto(site.page.url);
    if (asked === 0) throw new Error(`the page didn't load ${site.script.url}`);

    for (const deadline = Date.now() + patienceMs; ;) {
      const missing = await page.evaluate(
        (tried) => tried.filter(({ selector }) => document.querySelector(selector) === null),
        [...selectors],
      );
      if (missing.length === 0) return [];
      if (Date.now() > deadline) {
        // For whoever reads the job's log. Not for the issue: it is skribbl.io's text.
        if (errors.length > 0) console.log("Errors in the page:", JSON.stringify(errors));
        return missing;
      }
      await page.waitForTimeout(100);
    }
  } finally {
    await browser.close();
  }
}

/** In the page, in place of the socket library: whatever is called or read on it does nothing. */
function standInForSockets(): void {
  const nothing: unknown = new Proxy(function () {}, {
    get(_target, key) {
      if (key === Symbol.toPrimitive) return () => "";
      return key === "then" ? undefined : nothing;
    },
    apply: () => nothing,
    construct: () => nothing as object,
  });
  Object.assign(globalThis, { io: nothing });
}
