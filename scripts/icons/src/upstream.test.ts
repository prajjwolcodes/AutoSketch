import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  LUCIDE_SOURCE,
  lucideIconFiles,
  lucideMetadataText,
  parseLucideMeta,
  readPhosphorMeta,
  readTablerMeta,
} from "./upstream";
import { loadSet } from "./sets";

/** A tiny ustar archive (see tar.test.ts for the header layout). */
function tarGz(files: Record<string, string>): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    const h = Buffer.alloc(512);
    h.write(name, 0, 100);
    h.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    h.write("0", 156);
    h.write("ustar\0", 257);
    h.fill(0x20, 148, 156);
    let sum = 0;
    for (const byte of h) sum += byte;
    h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

describe("Lucide metadata", () => {
  const archive = tarGz({
    "lucide-abc/icons/lock.json": '{"categories":["security"],"tags":["padlock"]}',
    "lucide-abc/icons/bell.json": '{"categories":["account","notifications"]}',
    "lucide-abc/categories/security.json": '{"title":"Security"}',
    "lucide-abc/icons/nested/x.json": "{}",
  });

  it("takes only <root>/icons/<name>.json from the archive", () => {
    const files = lucideIconFiles(archive);
    expect(Object.keys(files).sort()).toEqual(["bell", "lock"]);
    const meta = parseLucideMeta(files);
    expect(meta.icons.get("lock")).toEqual({ categories: ["security"], tags: ["padlock"] });
    expect(meta.icons.get("bell")).toEqual({ categories: ["account", "notifications"], tags: [] });
    expect(meta.version).toBe(LUCIDE_SOURCE.release);
  });

  it("hashes names and texts in name order, whatever the archive's order", () => {
    const text = lucideMetadataText({ b: "2", a: "1" });
    expect(text).toBe("a\n1\nb\n2\n");
    expect(createHash("sha256").update(text).digest("hex")).toHaveLength(64);
  });

  it("pins the release Iconify's package was built from, by commit and hash", () => {
    expect(LUCIDE_SOURCE.url).toContain(LUCIDE_SOURCE.commit);
    expect(LUCIDE_SOURCE.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("installed upstream packages", () => {
  it("are the versions of the Iconify packages, and list every icon those use", async () => {
    const tabler = readTablerMeta();
    const tablerSet = await loadSet("tabler");
    expect(tabler.version).toBe(tablerSet.info.version);
    expect(tabler.icons.get("lock")?.categories).toEqual(["System"]);

    const ph = await readPhosphorMeta();
    const phSet = await loadSet("ph");
    expect(ph.version).toBe(phSet.info.version);
    expect(ph.icons.get("bell")?.categories).toEqual(expect.arrayContaining(["objects", "system"]));
  });
});
