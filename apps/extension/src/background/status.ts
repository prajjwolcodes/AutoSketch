// The latest status reported by a content script (docs/specs/01-architecture.md), for the popup's
// GET_STATUS. Mirrored to chrome.storage.session so it survives the worker being stopped.
import type { Status } from "@autosketch/shared";
import type { SessionArea } from "./drawings";

export const STATUS_KEY = "status";

export type StatusStore = { set(status: Status): Promise<void>; get(): Promise<Status> };

/** Storage errors are swallowed: the status is kept in memory either way. */
export function createStatusStore(session: SessionArea): StatusStore {
  let latest: Status | null = null;
  return {
    async set(status) {
      latest = status;
      await session.set({ [STATUS_KEY]: status }).catch(() => {});
    },
    async get() {
      if (latest !== null) return latest;
      const stored = await session.get(STATUS_KEY).then(
        (items) => items[STATUS_KEY],
        () => undefined,
      );
      const valid = typeof stored === "object" && stored !== null && "kind" in stored;
      // Nothing reported since the browser started (session storage is cleared then).
      return valid ? (stored as Status) : { kind: "off" };
    },
  };
}
