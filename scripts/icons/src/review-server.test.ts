import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DENY, denyRevision, emptyDenyList, type DenyList } from "./deny";
import { createReviewServer } from "./review-server";

let server: Server;
let dir: string;
let file: string;
let origin: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "review-"));
  file = join(dir, "deny.json");
  server = createReviewServer({ html: "<p>page</p>", kind: DENY, file, label: "deny.json" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

/** A raw request, so Host and Origin can be anything (fetch won't let Host be set). */
function send(
  method: string,
  path: string,
  headers: Record<string, string>,
  body = "",
): Promise<{ status: number; body: string; etag: string | undefined }> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString(),
          etag: res.headers.etag,
        }),
      );
    });
    req.on("error", reject);
    req.end(body);
  });
}

const host = () => new URL(origin).host;
const json = { "Content-Type": "application/json" };
const list = '{"version":1,"words":["Background"],"icons":["tabler:lane"]}';
const saved: DenyList = { version: 1, words: ["background"], icons: ["tabler:lane"] };
/** The ETag of a list: what a page that loaded it sends as If-Match. */
const tag = (l: DenyList) => `"${denyRevision(l)}"`;
const EMPTY = () => ({ "If-Match": tag(emptyDenyList()) });

describe("review server", () => {
  it("serves the page and the current deny list (empty before the first save)", async () => {
    expect(await send("GET", "/", { Host: host() })).toMatchObject({
      status: 200,
      body: "<p>page</p>",
    });
    const current = await send("GET", "/api/deny", { Host: host() });
    expect(JSON.parse(current.body)).toEqual({ version: 1, words: [], icons: [] });
    expect(current.etag).toBe(tag(emptyDenyList()));
  });

  it("saves a list posted by its own page, normalized, in the written form", async () => {
    const reply = await send(
      "POST",
      "/api/deny",
      { Host: host(), Origin: origin, ...json, ...EMPTY() },
      list,
    );
    expect(reply.status).toBe(200);
    expect(JSON.parse(reply.body)).toEqual({
      ok: true,
      file: "deny.json",
      words: 1,
      icons: 1,
      revision: denyRevision(saved),
    });
    expect(reply.etag).toBe(tag(saved));
    expect(await readFile(file, "utf8")).toBe(
      '{\n  "version": 1,\n  "words": [\n    "background"\n  ],\n  "icons": [\n    "tabler:lane"\n  ]\n}\n',
    );
  });

  it("refuses writes from anywhere else, and requests for another host", async () => {
    await writeFile(file, '{"version":1,"words":[],"icons":[]}\n');
    const evil = await send(
      "POST",
      "/api/deny",
      { Host: host(), Origin: "https://example.com", ...json, ...EMPTY() },
      list,
    );
    expect(evil.status).toBe(403);
    const noOrigin = await send("POST", "/api/deny", { Host: host(), ...json, ...EMPTY() }, list);
    expect(noOrigin.status).toBe(403);
    const rebound = await send("GET", "/api/deny", { Host: "evil.test" });
    expect(rebound.status).toBe(403);
    const reboundPost = await send(
      "POST",
      "/api/deny",
      { Host: "evil.test", Origin: "http://evil.test", ...json, ...EMPTY() },
      list,
    );
    expect(reboundPost.status).toBe(403);
    expect(await readFile(file, "utf8")).toBe('{"version":1,"words":[],"icons":[]}\n');
  });

  it("answers bad bodies, other types, sizes, paths and methods with errors", async () => {
    const headers = { Host: host(), Origin: origin, ...EMPTY() };
    expect((await send("POST", "/api/deny", { ...headers, ...json }, "{")).status).toBe(400);
    expect(
      (await send("POST", "/api/deny", { ...headers, ...json }, '{"version":1,"words":[]}')).status,
    ).toBe(400);
    expect(
      (await send("POST", "/api/deny", { ...headers, "Content-Type": "text/plain" }, list)).status,
    ).toBe(415);
    const huge = JSON.stringify({ version: 1, words: [], icons: ["a:b".repeat(400_000)] });
    expect((await send("POST", "/api/deny", { ...headers, ...json }, huge)).status).toBe(413);
    expect((await send("GET", "/nothing", headers)).status).toBe(404);
    expect((await send("DELETE", "/api/deny", headers)).status).toBe(405);
  });
  it("refuses a save without If-Match (428), and leaves the file alone", async () => {
    const reply = await send("POST", "/api/deny", { Host: host(), Origin: origin, ...json }, list);
    expect(reply.status).toBe(428);
    await expect(readFile(file, "utf8")).rejects.toThrow(); // never written
  });

  it("refuses a save over a list it didn't load (412), handing back the newer one", async () => {
    // Another tab saved first; this page still has the empty list it loaded.
    const first = await send(
      "POST",
      "/api/deny",
      { Host: host(), Origin: origin, ...json, ...EMPTY() },
      list,
    );
    expect(first.status).toBe(200);
    const before = await readFile(file, "utf8");
    const stale = await send(
      "POST",
      "/api/deny",
      { Host: host(), Origin: origin, ...json, ...EMPTY() },
      '{"version":1,"words":[],"icons":["tabler:robot"]}',
    );
    expect(stale.status).toBe(412);
    expect(JSON.parse(stale.body)).toEqual({
      error: "changed",
      list: saved,
      revision: denyRevision(saved),
    });
    expect(stale.etag).toBe(tag(saved));
    expect(await readFile(file, "utf8")).toBe(before);

    // With the newer revision, the merged list saves.
    const merged = await send(
      "POST",
      "/api/deny",
      { Host: host(), Origin: origin, ...json, "If-Match": tag(saved) },
      '{"version":1,"words":["background"],"icons":["tabler:lane","tabler:robot"]}',
    );
    expect(merged.status).toBe(200);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      version: 1,
      words: ["background"],
      icons: ["tabler:lane", "tabler:robot"],
    });
  });

  it("two saves from the same revision at once: one wins, the other gets 412", async () => {
    const headers = { Host: host(), Origin: origin, ...json, ...EMPTY() };
    const replies = await Promise.all([
      send("POST", "/api/deny", headers, '{"version":1,"words":[],"icons":["tabler:lane"]}'),
      send("POST", "/api/deny", headers, '{"version":1,"words":[],"icons":["tabler:robot"]}'),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 412]);
  });
});
