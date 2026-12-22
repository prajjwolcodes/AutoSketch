// A minimal reader for (gzipped) tar archives: enough for a GitHub source tarball, whose files
// we need a few of (docs/specs/08-icon-source.md §2, Lucide's icon metadata). ustar names with
// their prefix, pax `path` records and GNU long names are handled; links and devices are skipped.
import { gunzipSync } from "node:zlib";

export type TarFile = { path: string; data: Buffer };

const BLOCK = 512;

/** Every regular file in a tar archive, in archive order. Throws on a truncated or corrupt one. */
export function readTar(tar: Buffer): TarFile[] {
  const files: TarFile[] = [];
  let offset = 0;
  let nextPath: string | undefined; // from a pax "x" record or a GNU "L" entry
  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) break; // end of archive
    if (!checksumOk(header)) throw new Error(`tar: bad header checksum at byte ${offset}`);
    const size = octal(header.subarray(124, 136));
    const type = String.fromCharCode(header[156] ?? 0);
    const start = offset + BLOCK;
    const end = start + size;
    if (end > tar.length) throw new Error(`tar: entry at byte ${offset} runs past the end`);
    const data = tar.subarray(start, end);
    offset = start + Math.ceil(size / BLOCK) * BLOCK;

    if (type === "x") {
      nextPath = paxPath(data) ?? nextPath;
      continue;
    }
    if (type === "L") {
      nextPath = text(data);
      continue;
    }
    if (type === "g") continue; // pax global header (GitHub puts the commit id there)
    const path = nextPath ?? ustarPath(header);
    nextPath = undefined;
    if (type === "0" || type === "\0") files.push({ path, data: Buffer.from(data) });
  }
  return files;
}

export function readTarGz(archive: Buffer): TarFile[] {
  return readTar(gunzipSync(archive));
}

function ustarPath(header: Buffer): string {
  const name = text(header.subarray(0, 100));
  const isUstar = text(header.subarray(257, 263)).startsWith("ustar");
  const prefix = isUstar ? text(header.subarray(345, 500)) : "";
  return prefix === "" ? name : `${prefix}/${name}`;
}

/** A pax extended header is records of the form "<length> <key>=<value>\n". */
function paxPath(data: Buffer): string | undefined {
  let path: string | undefined;
  let at = 0;
  while (at < data.length) {
    const space = data.indexOf(0x20, at);
    if (space < 0) break;
    const length = Number(data.subarray(at, space).toString("ascii"));
    if (!Number.isInteger(length) || length <= 0) throw new Error("tar: bad pax record");
    const record = data.subarray(space + 1, at + length - 1).toString("utf8");
    const eq = record.indexOf("=");
    if (eq > 0 && record.slice(0, eq) === "path") path = record.slice(eq + 1);
    at += length;
  }
  return path;
}

function text(bytes: Buffer): string {
  const nul = bytes.indexOf(0);
  return bytes.subarray(0, nul < 0 ? bytes.length : nul).toString("utf8");
}

function octal(bytes: Buffer): number {
  const digits = text(bytes).trim();
  if (digits === "") return 0;
  if (!/^[0-7]+$/.test(digits)) throw new Error(`tar: bad size field "${digits}"`);
  return parseInt(digits, 8);
}

/** The header checksum: the sum of its bytes, counting the checksum field itself as spaces. */
function checksumOk(header: Buffer): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
  return sum === octal(header.subarray(148, 156));
}
