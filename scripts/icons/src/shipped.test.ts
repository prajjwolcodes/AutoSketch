import type { IconBucket } from "@autosketch/shared";
import { describe, expect, it } from "vitest";
import { shippedFrom } from "./shipped";

const files = {
  index: { categories: [{ name: "cat" }] },
  aliases: { aliases: {}, deny: [] },
  icons: { keys: ["lock", "tools"], deniedWords: ["ring"] },
};
const buckets: IconBucket[] = [
  { icons: { lock: { set: "lucide", icon: "lock", strokes: [] } } },
  { icons: { tools: { set: "tabler", icon: "tools", strokes: [] } } },
];

describe("shippedFrom", () => {
  it("gives resolveWord's data, as the API builds it, and each served key's icon", () => {
    const shipped = shippedFrom(files, buckets, "abc");
    expect([...shipped.data.icons.keys]).toEqual(["lock", "tools"]);
    expect([...shipped.data.icons.deniedWords]).toEqual(["ring"]);
    expect(shipped.data.categories).toEqual(["cat"]);
    expect(shipped.iconOf("tools")).toEqual({ set: "tabler", icon: "tools" });
    expect(shipped.iconOf("ring")).toBeUndefined();
    expect(shipped.dataHash).toBe("abc");
  });

  it("refuses an index key no bucket serves", () => {
    expect(() => shippedFrom(files, buckets.slice(0, 1), null)).toThrow(/no bucket serves tools/);
  });
});
