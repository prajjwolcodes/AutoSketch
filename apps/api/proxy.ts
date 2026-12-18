// Next.js 16 proxy (formerly middleware): CORS and the per-IP rate limit for /api/*
// (docs/specs/04-backend-api.md §4). Runs on Node; on Vercel it runs before the CDN cache, so
// cached responses are counted too. The limiter's memory is per server instance.
import type { NextRequest, NextResponse } from "next/server";
import { createGuard } from "./lib/guard";

const guard = createGuard();

export function proxy(request: NextRequest): NextResponse {
  return guard(request);
}

export const config = {
  matcher: "/api/:path*",
};
