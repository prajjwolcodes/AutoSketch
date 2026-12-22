// The manifest's permissions (spec 05 §1) and the isolated-world content script's definition.
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../wxt.config";
import skribbl from "../src/entrypoints/skribbl.content";

async function manifest() {
  const { manifest } = config;
  if (typeof manifest !== "function")
    throw new Error("wxt.config.ts: manifest should be a function");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ours ignores WXT's ConfigEnv argument
  return manifest(undefined as any);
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

  it("uses WXT_API_BASE from apps/extension/.env for the API's host permission", async () => {
    vi.stubEnv("WXT_API_BASE", "http://localhost:3000/");
    expect((await manifest()).host_permissions).toEqual([
      "https://skribbl.io/*",
      "http://localhost:3000/*",
    ]);
  });
});

describe("skribbl.content.ts", () => {
  it("runs in the isolated world at document_idle on skribbl.io (spec 05 §1)", () => {
    expect(skribbl).toMatchObject({ matches: ["https://skribbl.io/*"], runAt: "document_idle" });
    expect(skribbl).not.toHaveProperty("world");
  });
});
