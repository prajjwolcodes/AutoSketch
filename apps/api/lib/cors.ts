// CORS for /api/* (docs/specs/04-backend-api.md §4). Browsers enforce CORS; the server only says
// which origins may read its responses. The extension's background fetch doesn't need it.

/** `ALLOWED_ORIGINS`: comma-separated exact origins, e.g. `chrome-extension://abcd…`. */
export function parseOrigins(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

/** Headers for every /api/* response: who may read it, and that the answer varies by Origin. */
export function corsHeaders(origin: string | null, allowed: Set<string>): Record<string, string> {
  if (origin === null || !allowed.has(origin)) return { Vary: "Origin" };
  return {
    Vary: "Origin",
    "Access-Control-Allow-Origin": origin,
    // Not a CORS-safelisted response header, so scripts can't read it unless exposed.
    "Access-Control-Expose-Headers": "Retry-After",
  };
}

/** Extra headers for a preflight (OPTIONS) from an allowed origin. */
export const PREFLIGHT_HEADERS = {
  "Access-Control-Allow-Methods": "GET",
  "Access-Control-Max-Age": "86400",
};
