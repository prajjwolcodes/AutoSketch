// What the pages for a review by eye share (docs/specs/08-icon-source.md §8, docs/specs/11-scene-recipes.md
// §9a, docs/specs/04-backend-api.md §2a): plain browser JavaScript, embedded in the page as text, so it runs from a file:// URL too. It
// keeps what was rejected, saves drafts in the browser, and writes the list: to the review server when
// it serves the page, else as a download.

/**
 * The rules for lists (`{ words, icons }`, for example: string arrays under `keys`), tested on their own
 * (review-page.test.ts):
 * - `mergeChanges(current, base, state)`: the changes from `base` to `state` (rejects added,
 *   rejects undone) applied to `current`, the newer list someone else saved. Sorted arrays.
 * - `restoreDraft(text, current)`: a saved draft's changes applied to the current list. A draft from
 *   before drafts kept their base only adds its rejects, so it can never undo newer ones.
 * - `format(list)`: the file as review-list.ts's `formatList` writes it.
 */
export function reviewLogic(keys: readonly string[]): string {
  return `
const KEYS = ${JSON.stringify(keys)};
function mergeChanges(current, base, state) {
  const merged = {};
  for (const key of KEYS) {
    const was = new Set(base[key]);
    const now = new Set(state[key]);
    const out = new Set(current[key]);
    for (const value of now) if (!was.has(value)) out.add(value);
    for (const value of was) if (!now.has(value)) out.delete(value);
    merged[key] = [...out].sort();
  }
  return merged;
}
function restoreDraft(text, current) {
  const draft = JSON.parse(text);
  const isList = (list) =>
    list !== null && typeof list === "object" &&
    KEYS.every((key) => Array.isArray(list[key]) && list[key].every((v) => typeof v === "string"));
  if (draft !== null && draft.version === 2 && isList(draft.base) && isList(draft.state)) {
    return mergeChanges(current, draft.base, draft.state);
  }
  if (isList(draft)) return mergeChanges(current, Object.fromEntries(KEYS.map((key) => [key, []])), draft);
  throw new Error("not a draft");
}
function format(list) {
  const block = (items) => items.length === 0 ? "[]" :
    "[\\n" + items.map((i) => "    " + JSON.stringify(i)).join(",\\n") + "\\n  ]";
  const groups = KEYS.map((key) => '  "' + key + '": ' + block(list[key]));
  return '{\\n  "version": 1,\\n' + groups.join(",\\n") + "\\n}\\n";
}
`;
}

export type ReviewClientOptions = {
  /** The list's groups. */
  keys: readonly string[];
  /** Where the browser keeps a draft. */
  draft: string;
  /** The list's file: its name, for the download, and its folder in the repo. */
  file: string;
  folder: string;
  /** The command that serves the page, and then saves the file itself. */
  command: string;
};

/**
 * The page's part of the work. Before it the page must define `initial`, with the list as `initial.list`;
 * after it `render()`, which shows `state` (a Set for each group) and calls `saveDraft()`. Then it calls
 * `start()`. It has a button `#export`, a button `#discard` and a `#status` line.
 */
export function reviewClient({ keys, draft, file, folder, command }: ReviewClientOptions): string {
  return `
${reviewLogic(keys)}
const DRAFT = ${JSON.stringify(draft)};
const FILE = ${JSON.stringify(file)};
const served = location.protocol === "http:" || location.protocol === "https:";
const statusEl = document.getElementById("status");
/** The list as the file has it, as far as this page knows. */
let base = listFrom(initial.list);
/** The served file's revision (its ETag) that base came from; null when not served. */
let revision = null;
let state = setsOf(base);

function listFrom(list) {
  return Object.fromEntries(KEYS.map((key) => [key, [...list[key]].sort()]));
}
function setsOf(list) {
  return Object.fromEntries(KEYS.map((key) => [key, new Set(list[key])]));
}
function snapshot() {
  return listFrom(state);
}
function unsaved() {
  return JSON.stringify(snapshot()) !== JSON.stringify(base);
}
function setState(list) {
  state = setsOf(list);
}
function saveDraft() {
  // The draft keeps the list it started from, so it can be merged with a newer one later.
  if (unsaved()) localStorage.setItem(DRAFT, JSON.stringify({ version: 2, base, state: snapshot() }));
  else localStorage.removeItem(DRAFT);
  document.getElementById("discard").hidden = !unsaved();
}
function toggle(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
  render();
}
async function exportRejects() {
  const list = snapshot();
  const text = format(list);
  if (served) {
    statusEl.textContent = "Saving…";
    try {
      const headers = { "Content-Type": "application/json" };
      if (revision !== null) headers["If-Match"] = revision;
      const response = await fetch("/api/deny", { method: "POST", headers, body: text });
      const reply = await response.json();
      if (response.status === 412) {
        // Saved by someone else since this page loaded: keep their list, apply ours on top.
        const merged = mergeChanges(reply.list, base, list);
        base = listFrom(reply.list);
        revision = response.headers.get("ETag");
        setState(merged);
        statusEl.textContent = "Not saved: " + FILE + " changed since this page loaded (another tab, or an edit). " +
          "Your changes are now merged with it: check them, then Export again.";
        render();
        return;
      }
      if (!response.ok) throw new Error(reply.error || "HTTP " + response.status);
      base = list;
      revision = response.headers.get("ETag");
      statusEl.textContent = "Saved " + reply.file + " (" + KEYS.map((key) => reply[key] + " " + key).join(", ") +
        ") at " + new Date().toLocaleTimeString();
      render();
    } catch (error) {
      statusEl.textContent = "Not saved: " + error.message;
    }
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = FILE;
  link.click();
  statusEl.textContent = ${JSON.stringify(`Downloaded ${file}: move it to ${folder}/${file} (${command} saves it there directly).`)};
}
document.getElementById("export").addEventListener("click", exportRejects);
document.getElementById("discard").addEventListener("click", () => {
  setState(base);
  statusEl.textContent = "Unsaved changes discarded.";
  render();
});
window.addEventListener("beforeunload", (event) => {
  if (unsaved()) event.preventDefault();
});
async function start() {
  if (served) {
    try {
      const response = await fetch("/api/deny");
      if (response.ok) {
        base = listFrom(await response.json());
        revision = response.headers.get("ETag");
      }
    } catch {
      statusEl.textContent = "Couldn't read the current " + FILE + "; showing the one the page was made with. Reload before exporting.";
    }
  }
  setState(base);
  const draft = localStorage.getItem(DRAFT);
  if (draft !== null) {
    try {
      // Applied to the current list, so rejects saved meanwhile (another tab) are kept.
      setState(restoreDraft(draft, base));
      if (unsaved()) statusEl.textContent = "Restored unsaved changes from this browser.";
    } catch {
      localStorage.removeItem(DRAFT);
    }
  }
  render();
}
`;
}
