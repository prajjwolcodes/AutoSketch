import type { IconBucket } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { readSamples, readShippedFiles, shippedFrom } from "./shipped";

const files = {
  index: { categories: [{ name: "cat" }] },
  aliases: { aliases: {}, icons: { padlock: "lock" }, deny: [] },
  icons: { keys: ["lock", "tools"], deniedWords: ["ring"] },
};
const lock = { set: "lucide", icon: "lock", strokes: [] };
const phLock = { set: "ph", icon: "lock", strokes: [] };
const tools = { set: "tabler", icon: "tools", strokes: [] };
const buckets: IconBucket[] = [{ icons: { lock: [lock, phLock] } }, { icons: { tools: [tools] } }];

describe("shippedFrom", () => {
  it("gives resolveWord's data, as the API builds it, and each served key's icons", () => {
    const shipped = shippedFrom(files, buckets, "abc");
    expect([...shipped.data.icons.keys]).toEqual(["lock", "tools"]);
    expect([...shipped.data.deniedWords]).toEqual(["ring"]);
    expect(shipped.data.categories).toEqual(["cat"]);
    expect([...shipped.data.iconAliases]).toEqual([["padlock", "lock"]]);
    expect(shipped.iconsOf("lock")).toEqual([lock, phLock]);
    expect(shipped.iconsOf("tools")).toEqual([tools]);
    expect(shipped.iconsOf("ring")).toEqual([]);
    expect(shipped.dataHash).toBe("abc");
  });

  it("refuses an index key no bucket serves", () => {
    expect(() => shippedFrom(files, buckets.slice(0, 1), null)).toThrow(/no bucket serves tools/);
    const empty = [buckets[0]!, { icons: { tools: [] } }];
    expect(() => shippedFrom(files, empty, null)).toThrow(/no bucket serves tools/);
  });
});

describe("readSamples", () => {
  it("reads the first drawings of each category, from the API's data", async () => {
    const { index } = await readShippedFiles();
    // Two words can have the same category; a name can have spaces, a slug hyphens.
    const samples = await readSamples(index, ["cat", "ice cream", "cat"], 5);
    expect([...samples.keys()]).toEqual(["cat", "ice cream"]);
    for (const drawings of samples.values()) {
      expect(drawings).toHaveLength(5);
      expect(drawings.every((strokes) => strokes.length > 0)).toBe(true);
    }
    expect(samples.get("cat")).not.toEqual(samples.get("ice cream"));
    await expect(readSamples(index, ["kitten"], 5)).rejects.toThrow(
      /no Quick, Draw! category "kitten"/,
    );
  });
});
