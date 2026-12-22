// The AutoSketch API's base URL (docs/specs/04-backend-api.md §5). Used by wxt.config.ts for the
// manifest's host permission and by the background worker for its fetches, so keep it free of
// browser and WXT imports.

/** The production deploy, used when `WXT_API_BASE` isn't set (no apps/extension/.env). */
export const DEFAULT_API_BASE = "https://auto-sketch.vercel.app";

/** `value` (WXT_API_BASE) without trailing slashes, or the production URL if it is empty. */
export function resolveApiBase(value: string | undefined): string {
  const base = value?.trim().replace(/\/+$/, "") ?? "";
  return base === "" ? DEFAULT_API_BASE : base;
}
