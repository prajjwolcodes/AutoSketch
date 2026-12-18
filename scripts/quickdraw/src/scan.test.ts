import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { categoryUrl, scanNdjson } from "./scan";
import { pickTop, scoreCandidates } from "./score";

const fixture = readFileSync(new URL("../test/fixtures/sample.ndjson", import.meta.url));

/** A fake fetch serving `bytes` in small chunks, recording what was read and whether it was aborted. */
function chunkedFetch(bytes: Uint8Array, chunkSize = 64) {
  const state = { pulled: 0, cancelled: false, signal: undefined as AbortSignal | undefined };
  const fetchFn: typeof fetch = async (_input, init) => {
    state.signal = init?.signal ?? undefined;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (state.pulled >= bytes.length) return controller.close();
          const chunk = bytes.subarray(state.pulled, state.pulled + chunkSize);
          state.pulled += chunk.length;
          controller.enqueue(chunk);
        },
        cancel() {
          state.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, { headers: { "content-length": String(bytes.length) } });
  };
  return { fetchFn, state };
}

describe("categoryUrl", () => {
  it("URL-encodes category names (spec 04 §1)", () => {
    expect(categoryUrl("cat")).toBe(
      "https://storage.googleapis.com/quickdraw_dataset/full/simplified/cat.ndjson",
    );
    expect(categoryUrl("The Eiffel Tower")).toMatch(/\/The%20Eiffel%20Tower\.ndjson$/);
  });
});

describe("scanNdjson", () => {
  it("streams the fixture in chunks and reports every count", async () => {
    const { fetchFn, state } = chunkedFetch(fixture);
    const scan = await scanNdjson("https://example.test/cat.ndjson", {
      maxCandidates: 3000,
      fetch: fetchFn,
    });

    expect(scan.candidates.map((c) => c.id)).toEqual([
      "at-median",
      "near-low",
      "mixed-a",
      "min-limits",
      "near-high",
      "max-limits",
      "mixed-b",
    ]);
    expect(scan.linesScanned).toBe(15); // the blank line isn't counted
    expect(scan.invalidLines).toBe(3);
    expect(scan.unrecognizedLines).toBe(1);
    expect(scan.rejectedLines).toBe(4); // zero-strokes, too-many-strokes, too-few-points, too-many-points
    expect(
      scan.invalidLines + scan.unrecognizedLines + scan.rejectedLines + scan.candidates.length,
    ).toBe(scan.linesScanned);
    expect(scan.bytesRead).toBe(fixture.length);
    expect(scan.totalBytes).toBe(fixture.length);
    expect(scan.stoppedEarly).toBe(false);
    expect(state.signal?.aborted).toBe(false);
    const { scored } = scoreCandidates(scan.candidates);
    expect(pickTop(scored, 3).map((c) => c.id)).toEqual(["at-median", "near-low", "near-high"]);
  });

  it("stops at maxCandidates and aborts the request instead of reading on", async () => {
    const { fetchFn, state } = chunkedFetch(fixture);
    const scan = await scanNdjson("https://example.test/cat.ndjson", {
      maxCandidates: 3,
      fetch: fetchFn,
    });

    expect(scan.candidates.map((c) => c.id)).toEqual(["at-median", "near-low", "mixed-a"]);
    expect(scan.stoppedEarly).toBe(true);
    expect(state.signal?.aborted).toBe(true);
    expect(state.cancelled).toBe(true);
    expect(scan.bytesRead).toBe(state.pulled);
    expect(scan.bytesRead).toBeLessThan(fixture.length);
  });

  it("reads a last line that has no trailing newline", async () => {
    const lastLineOnly = fixture.subarray(0, fixture.indexOf("\n")); // "at-median", no "\n"
    const { fetchFn } = chunkedFetch(lastLineOnly, 100);
    const scan = await scanNdjson("https://example.test/cat.ndjson", {
      maxCandidates: 10,
      fetch: fetchFn,
    });
    expect(scan.candidates.map((c) => c.id)).toEqual(["at-median"]);
  });

  it("throws on an HTTP error", async () => {
    const fetchFn: typeof fetch = async () => new Response("nope", { status: 404 });
    await expect(
      scanNdjson("https://example.test/missing.ndjson", { maxCandidates: 1, fetch: fetchFn }),
    ).rejects.toThrow("HTTP 404");
  });

  it("fails a download whose body stalls, so the caller can retry it", async () => {
    const fetchFn: typeof fetch = async (_input, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(fixture.subarray(0, 100)); // then nothing more
          // Like a real fetch, aborting the request errors the body.
          init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
        },
      });
      return new Response(body);
    };
    await expect(
      scanNdjson("https://example.test/slow.ndjson", {
        maxCandidates: 100,
        idleTimeoutMs: 50,
        fetch: fetchFn,
      }),
    ).rejects.toThrow("GET https://example.test/slow.ndjson stalled: no data for 50 ms");
  });

  it("fails a request that never gets a response", async () => {
    const fetchFn: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(
      scanNdjson("https://example.test/hang.ndjson", {
        maxCandidates: 1,
        idleTimeoutMs: 50,
        fetch: fetchFn,
      }),
    ).rejects.toThrow("stalled");
  });

  it("does not time out a slow download that keeps sending data", async () => {
    const { fetchFn } = chunkedFetch(fixture, 128);
    const slowFetch: typeof fetch = async (input, init) => {
      const response = await fetchFn(input, init);
      const reader = response.body!.getReader(); // chunkedFetch always sends a body
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          // Like a real fetch, aborting the request errors the body.
          init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
        },
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        },
      });
      return new Response(body);
    };
    const chunks = Math.ceil(fixture.length / 128);
    expect(chunks * 20).toBeGreaterThan(2 * 150); // the whole read takes well over the idle timeout
    const result = await scanNdjson("https://example.test/steady.ndjson", {
      maxCandidates: 100,
      idleTimeoutMs: 150,
      fetch: slowFetch,
    });
    expect(result.bytesRead).toBe(fixture.length);
  });

  it("closes the real HTTP connection, so the server stops sending the rest", async () => {
    // A server streaming candidate lines until the client goes away (or 2 GB, which means it never did).
    const line = fixture.subarray(0, fixture.indexOf("\n") + 1);
    const chunk = Buffer.concat(Array<Buffer>(256).fill(Buffer.from(line)));
    let bytesSent = 0;
    let clientClosed!: () => void;
    const closed = new Promise<void>((resolve) => (clientClosed = resolve));

    const server = createServer(async (_req, res) => {
      let open = true;
      res.on("close", () => {
        open = false;
        clientClosed();
      });
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      while (open && bytesSent < 2_000_000_000) {
        bytesSent += chunk.length;
        if (!res.write(chunk)) await drainOrClose(res);
      }
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const scan = await scanNdjson(`http://127.0.0.1:${port}/cat.ndjson`, { maxCandidates: 100 });
      expect(scan.stoppedEarly).toBe(true);
      expect(scan.candidates).toHaveLength(100);
      await withTimeout(closed, 2000, "the server never saw the client close the connection");
      expect(bytesSent).toBeLessThan(64 * 1024 * 1024);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

function drainOrClose(res: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      resolve();
    };
    res.on("drain", done);
    res.on("close", done);
  });
}

async function withTimeout(promise: Promise<void>, ms: number, message: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
