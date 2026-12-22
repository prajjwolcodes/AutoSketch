// The local server behind `pnpm --filter icons review` (docs/specs/08-icon-source.md §8): serves the
// review page and lets its "Export rejects" button write review/deny.json. It listens on 127.0.0.1
// only, and accepts a write only from its own page: the Host and Origin must be this server, and the
// body JSON (which a cross-site form can't send without a CORS preflight, never answered here).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { parseDenyList, readDenyList, writeDenyList } from "./deny";

export type ReviewServerOptions = {
  /** The page, as `renderReviewPage` made it. */
  html: string;
  /** Path of the deny list to read and write. */
  denyFile: string;
  /** Shown to the page after a save. */
  denyLabel: string;
};

/** Largest accepted body: far more than every icon of the three sets rejected. */
const MAX_BODY = 1024 * 1024;

export function createReviewServer(options: ReviewServerOptions): Server {
  const server = createServer((request, response) => {
    handle(server, options, request, response).catch((error: unknown) => {
      send(response, 500, { error: error instanceof Error ? error.message : String(error) });
    });
  });
  return server;
}

async function handle(
  server: Server,
  options: ReviewServerOptions,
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
    response.end(options.html);
    return;
  }
  if (path !== "/api/deny") return send(response, 404, { error: "not found" });
  if (request.method === "GET") return send(response, 200, await readDenyList(options.denyFile));
  if (request.method !== "POST") return send(response, 405, { error: "method not allowed" });

  if (request.headers.origin !== `http://${host}`) {
    return send(response, 403, { error: "only the review page may save" });
  }
  if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
    return send(response, 415, { error: "expected application/json" });
  }
  const body = await readBody(request);
  if (body === null) return send(response, 413, { error: "too large" });
  let list;
  try {
    list = parseDenyList(JSON.parse(body));
  } catch (error) {
    return send(response, 400, { error: error instanceof Error ? error.message : "bad JSON" });
  }
  await writeDenyList(list, options.denyFile);
  send(response, 200, {
    ok: true,
    file: options.denyLabel,
    words: list.words.length,
    icons: list.icons.length,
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

function send(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent) return;
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}
