// The manifest's permissions (spec 05 §1) and the isolated-world content script's definition.
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../wxt.config";
import skribbl from "../src/entrypoints/skribbl.content";

async function manifest() {
  const { manifest } = config;
  if (typeof manifest !== "function")
    throw new Error("wxt.config.ts: manifest should be a function");
  return manifest({ mode: "production", command: "build", browser: "chrome", manifestVersion: 3 });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("manifest", () => {
  it("asks for storage, skribbl.io and the production API only", async () => {
    vi.stubEnv("WXT_API_BASE", undefined);
    expect(await manifest()).toMatchObject({
      permissions: ["storage"],
      host_permissions: ["https://skribbl.io/*", "https://auto-sketch.vercel.app/*"],
    });
  });

  it("fixes the ID with our key, except in store builds (spec 06 §4)", async () => {
    const usual = await manifest();
    expect(usual.key).toMatch(/^MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA/);
    vi.stubEnv("AUTOSKETCH_STORE", "1"); // as scripts/zip-store.ts sets it
    const store = await manifest();
    expect(store).not.toHaveProperty("key");
    expect({ ...store, key: usual.key }).toEqual(usual);
  });

  it("uses WXT_API_BASE from apps/extension/.env for the API's host permission", async () => {
    vi.stubEnv("WXT_API_BASE", "http://localhost:3000/");
    expect((await manifest()).host_permissions).toEqual([
      "https://skribbl.io/*",
      "http://localhost:3000/*",
    ]);
  });
});

describe("manifest: switch (spec 05 §1, T5.3)", () => {
  it("has the toggle-bot command on Alt+Shift+D and draw-another on Alt+Shift+S (T9.2)", async () => {
    expect((await manifest()).commands).toEqual({
      "toggle-bot": {
        suggested_key: { default: "Alt+Shift+D" },
        description: "Turn AutoSketch on or off",
      },
      "draw-another": {
        suggested_key: { default: "Alt+Shift+S" },
        description: "Draw another picture of your word",
      },
    });
  });

  it("titles the action and starts it grey, because the switch starts OFF", async () => {
    expect((await manifest()).action).toEqual({
      default_title: "AutoSketch",
      default_icon: {
        16: "icon-off/16.png",
        32: "icon-off/32.png",
        48: "icon-off/48.png",
        128: "icon-off/128.png",
      },
    });
  });

  it("the command names match the ones the background listens for", async () => {
    const { TOGGLE_COMMAND } = await import("../src/background/switch");
    const { ANOTHER_COMMAND } = await import("../src/background/another");
    expect(Object.keys((await manifest()).commands ?? {})).toEqual([
      TOGGLE_COMMAND,
      ANOTHER_COMMAND,
    ]);
  });
});

describe("icons", () => {
  it("public/icon/ and public/icon-off/ have a PNG for every size", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    for (const folder of ["icon", "icon-off"]) {
      for (const size of [16, 32, 48, 128]) {
        const png = readFileSync(resolve(__dirname, `../public/${folder}/${size}.png`));
        expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
        // IHDR width and height
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
      }
    }
  });
});

describe("skribbl.content.ts", () => {
  it("runs in the isolated world at document_idle on skribbl.io (spec 05 §1)", () => {
    expect(skribbl).toMatchObject({ matches: ["https://skribbl.io/*"], runAt: "document_idle" });
    // No window.postMessage from WXT on start, which the page's listeners would get while OFF (T6.1).
    expect(skribbl).toMatchObject({ noScriptStartedPostMessage: true });
    expect(skribbl).not.toHaveProperty("world");
  });
});
