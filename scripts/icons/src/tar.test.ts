import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readTar, readTarGz } from "./tar";

/** One 512-byte ustar header with a valid checksum. */
function header(name: string, size: number, type: string, prefix = ""): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  h.write("00000000000\0", 136);
  h.write(type, 156);
  h.write("ustar\0", 257);
  h.write("00", 263);
  h.write(prefix, 345, 155, "utf8");
  h.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of h) sum += byte;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return h;
}

function entry(name: string, data: string | Buffer, type = "0", prefix = ""): Buffer {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
  return Buffer.concat([header(name, body.length, type, prefix), body, padding]);
}

function pax(records: Record<string, string>): Buffer {
  const lines = Object.entries(records).map(([key, value]) => {
    const text = ` ${key}=${value}\n`;
    let length = text.length + 1;
    while (`${length}${text}`.length !== length) length++;
    return `${length}${text}`;
  });
  return Buffer.from(lines.join(""));
}

const END = Buffer.alloc(1024);

describe("readTar", () => {
  it("reads regular files with their ustar prefix, pax path and GNU long name", () => {
    const tar = Buffer.concat([
      entry("pax_global_header", pax({ comment: "4efd7845" }), "g"),
      entry("root/", "", "5"),
      entry("a.json", '{"a":1}', "0", "root/icons"),
      entry("ignored-name", pax({ path: "root/icons/long-name.json" }), "x"),
      entry("short", "pax named"),
      entry("././@LongLink", "root/icons/gnu-long.json\0", "L"),
      entry("trunc", "gnu named"),
      entry("link", "", "2"),
      entry("big.bin", Buffer.alloc(1000, 7)),
      END,
    ]);
    const files = readTar(tar);
    expect(files.map((f) => f.path)).toEqual([
      "root/icons/a.json",
      "root/icons/long-name.json",
      "root/icons/gnu-long.json",
      "big.bin",
    ]);
    expect(files[0]!.data.toString()).toBe('{"a":1}');
    expect(files[1]!.data.toString()).toBe("pax named");
    expect(files[2]!.data.toString()).toBe("gnu named");
    expect(files[3]!.data).toEqual(Buffer.alloc(1000, 7));
  });

  it("reads a gzipped archive", () => {
    const files = readTarGz(gzipSync(Buffer.concat([entry("x/icons/cat.json", "{}"), END])));
    expect(files).toEqual([{ path: "x/icons/cat.json", data: Buffer.from("{}") }]);
  });

  it("refuses a bad checksum and an entry past the end", () => {
    const bad = entry("a", "hello");
    bad[0] = "b".charCodeAt(0);
    expect(() => readTar(Buffer.concat([bad, END]))).toThrow(/checksum/);
    const truncated = entry("a", "hello").subarray(0, 512 + 2);
    expect(() => readTar(truncated)).toThrow(/past the end/);
  });

  it("stops at the end-of-archive block", () => {
    expect(readTar(Buffer.concat([END, entry("after", "x")]))).toEqual([]);
  });
});
