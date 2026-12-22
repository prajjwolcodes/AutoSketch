// T6.3: the checks behind `pnpm --filter extension check:build`.
import { describe, expect, it } from "vitest";
import spec05 from "../../../docs/specs/05-extension-ui.md?raw";
import {
  permissionProblems,
  SIZE_LIMIT_BYTES,
  sizeTotal,
  specPermissions,
  storeProblems,
} from "../scripts/build-check";

const API = "https://auto-sketch.vercel.app";
const expected = specPermissions(spec05, API);

describe("specPermissions", () => {
  it("reads spec 05 §1's lists, with the API base filled in", () => {
    expect(expected).toEqual({
      permissions: ["storage"],
      host_permissions: ["https://skribbl.io/*", `${API}/*`],
    });
  });

  it("throws if the spec's block changed shape", () => {
    expect(() => specPermissions("## 1. Manifest\nnothing\n## 2.", API)).toThrow(
      "spec 05 §1 has no permissions line",
    );
  });
});

describe("permissionProblems", () => {
  const good = {
    permissions: ["storage"],
    host_permissions: ["https://skribbl.io/*", `${API}/*`],
    content_scripts: [{ matches: ["https://skribbl.io/*"] }],
  };

  it("passes a manifest that matches exactly", () => {
    expect(permissionProblems(good, expected)).toEqual([]);
  });

  it("flags an extra, a missing or a different permission", () => {
    expect(
      permissionProblems({ ...good, permissions: ["storage", "tabs"] }, expected),
    ).toHaveLength(1);
    expect(permissionProblems({ ...good, permissions: [] }, expected)).toHaveLength(1);
    expect(
      permissionProblems(
        { ...good, host_permissions: ["https://skribbl.io/*", "<all_urls>"] },
        expected,
      ),
    ).toEqual([
      `host_permissions is ["https://skribbl.io/*","<all_urls>"], spec 05 §1 says ["https://skribbl.io/*","${API}/*"]`,
    ]);
    const none: Record<string, unknown> = { ...good };
    delete none.permissions;
    expect(permissionProblems(none, expected)).toHaveLength(1);
  });

  it("flags optional permissions and other ways to more access", () => {
    for (const key of [
      "optional_permissions",
      "optional_host_permissions",
      "web_accessible_resources",
      "externally_connectable",
    ]) {
      expect(permissionProblems({ ...good, [key]: [] }, expected)).toEqual([
        `${key} is set; spec 05 §1 has none`,
      ]);
    }
  });

  it("flags a content script on other sites", () => {
    expect(
      permissionProblems(
        {
          ...good,
          content_scripts: [{ matches: ["https://skribbl.io/*", "https://example.com/*"] }],
        },
        expected,
      ),
    ).toEqual(["a content script also matches https://example.com/*"]);
  });
});

describe("storeProblems", () => {
  it("flags a key in a store build's manifest", () => {
    expect(storeProblems({ permissions: ["storage"] })).toEqual([]);
    expect(storeProblems({ permissions: ["storage"], key: "MIIB…" })).toEqual([
      "has a key; a store zip must not (spec 06 §4)",
    ]);
  });
});

describe("sizeTotal", () => {
  it("sums the files and checks them against 300 KB", () => {
    expect(SIZE_LIMIT_BYTES).toBe(300_000);
    expect(
      sizeTotal([
        { path: "a", bytes: 100 },
        { path: "b", bytes: 50 },
      ]),
    ).toEqual({
      total: 150,
      limit: 300_000,
      ok: true,
    });
    expect(sizeTotal([{ path: "a", bytes: 300_000 }]).ok).toBe(false);
    expect(sizeTotal([{ path: "a", bytes: 299_999 }]).ok).toBe(true);
  });
});
