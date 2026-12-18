// What proxy.ts runs before every /api/* route: CORS, then the per-IP rate limit
// (docs/specs/04-backend-api.md §4).
import type { ApiError } from "@autosketch/shared";
import { NextResponse, type NextRequest } from "next/server";
import { corsHeaders, parseOrigins, PREFLIGHT_HEADERS } from "./cors";
import { clientIp, RateLimiter } from "./rate-limit";

/** Requests per IP per rolling minute. */
export const RATE_LIMIT = 60;
export const RATE_WINDOW_MS = 60_000;

export type GuardOptions = {
  limiter?: RateLimiter;
  /** Read on every request, so a changed environment applies without a restart (and in tests). */
  allowedOrigins?: () => string | undefined;
};

export function createGuard({
  limiter = new RateLimiter({ limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS }),
  allowedOrigins = () => process.env.ALLOWED_ORIGINS,
}: GuardOptions = {}): (request: NextRequest) => NextResponse {
  return (request) => {
    const cors = corsHeaders(request.headers.get("origin"), parseOrigins(allowedOrigins()));

    // Preflights are answered here and not counted against the limit.
    if (request.method === "OPTIONS") {
      const allowed = "Access-Control-Allow-Origin" in cors;
      return new NextResponse(null, {
        status: 204,
        headers: allowed ? { ...cors, ...PREFLIGHT_HEADERS } : cors,
      });
    }

    const verdict = limiter.check(clientIp(request.headers));
    if (!verdict.allowed) {
      const body: ApiError = { error: "rate-limited" };
      return NextResponse.json(body, {
        status: 429,
        headers: {
          ...cors,
          "Retry-After": String(verdict.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      });
    }

    const response = NextResponse.next();
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  };
}
