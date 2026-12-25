// The local server behind `pnpm --filter icons review` (docs/specs/08-icon-source.md §8), the colour
// review of the recipes (docs/specs/11-scene-recipes.md §9a) and the review of rude doodles
// (docs/specs/04-backend-api.md §2a): serves the review page and lets its "Export rejects" button write
// the list. It listens on 127.0.0.1 only, and accepts a write only from its own
// page: the Host and Origin must be this server, and the body JSON (which a cross-site form can't send
// without a CORS preflight, never answered here).
// A save must name the revision of the list it started from (If-Match), so a page loaded before
// another save can't silently overwrite it: it gets the newer list back instead (412).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  listRevision,
  parseList,
  readList,
  writeList,
  type ListKind,
  type ReviewList,
} from "./review-list";

export type ReviewServerOptions<Key extends string> = {
  /** The page. */
  html: string;
  /** What kind of list it writes. */
  kind: ListKind<Key>;
  /** Path of the list to read and write. */
  file: string;
  /** Shown to the page after a save. */
  label: string;
};

/** Largest accepted body: far more than every icon of the three sets rejected. */
const MAX_BODY = 1024 * 1024;

export function createReviewServer<Key extends string>(options: ReviewServerOptions<Key>): Server {
  /** Saves run one at a time, so a check of the revision and its write can't interleave. */
  let saves: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const result = saves.then(task);
    saves = result.catch(() => undefined);
    return result;
  };
  const server = createServer((request, response) => {
    handle(server, options, exclusive, request, response).catch((error: unknown) => {
      send(response, 500, { error: error instanceof Error ? error.message : String(error) });
    });
  });
  return server;
}

async function handle<Key extends string>(
  server: Server,
  { html, kind, file, label }: ReviewServerOptions<Key>,
  exclusive: <T>(task: () => Promise<T>) => Promise<T>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const host = request.headers.host ?? "";
  if (!hosts.includes(host)) return send(response, 403, { error: "wrong host" });

  const path = new URL(request.url ?? "/", `http://${host}`).pathname;
  if (path === "/" && request.method === "GET") {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(html);
    return;
  }
  if (path !== "/api/deny") return send(response, 404, { error: "not found" });
  const etag = (list: ReviewList<Key>) => `"${listRevision(kind, list)}"`;
  if (request.method === "GET") {
    const current = await readList(kind, file);
    return send(response, 200, current, etag(current));
  }
  if (request.method !== "POST") return send(response, 405, { error: "method not allowed" });

  if (request.headers.origin !== `http://${host}`) {
    return send(response, 403, { error: "only the review page may save" });
  }
  if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
    return send(response, 415, { error: "expected application/json" });
  }
  const body = await readBody(request);
  if (body === null) return send(response, 413, { error: "too large" });
  let list: ReviewList<Key>;
  try {
    list = parseList(kind, JSON.parse(body));
  } catch (error) {
    return send(response, 400, { error: error instanceof Error ? error.message : "bad JSON" });
  }
  const ifMatch = request.headers["if-match"];
  if (ifMatch === undefined) {
    return send(response, 428, {
      error: "send If-Match: the revision of the list the page loaded",
    });
  }

  await exclusive(async () => {
    const current = await readList(kind, file);
    if (ifMatch !== etag(current)) {
      // Someone saved since this page loaded: hand back the newer list for the page to merge with.
      return send(
        response,
        412,
        { error: "changed", list: current, revision: listRevision(kind, current) },
        etag(current),
      );
    }
    await writeList(kind, list, file);
    const counts = Object.fromEntries(kind.keys.map((key) => [key, list[key].length]));
    send(
      response,
      200,
      { ok: true, file: label, ...counts, revision: listRevision(kind, list) },
      etag(list),
    );
  });
}

/**
 * The body as text, or null if it is over `MAX_BODY`. An oversized body is still read to its end
 * (and dropped), so the reply reaches the client instead of the connection being torn down.
 */
async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size <= MAX_BODY) chunks.push(buffer);
  }
  return size > MAX_BODY ? null : Buffer.concat(chunks).toString("utf8");
}

function send(response: ServerResponse, status: number, body: unknown, tag?: string): void {
  if (response.headersSent) return;
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(tag === undefined ? {} : { ETag: tag }),
  });
  response.end(JSON.stringify(body));
}
