// The user's drops, pastes and clicks, as a browser sends them. happy-dom has no drag events, so these
// are plain events with the fields that our listeners read. `trusted: false`: one made by a script.

/** What a drag or the clipboard carries. "Copy image" in a browser: an image file and its HTML. */
export type Carried = { files?: File[]; link?: string; text?: string; html?: string };
export type SendOptions = { trusted?: boolean; relatedTarget?: EventTarget | null };

export type DragType = "dragenter" | "dragover" | "dragleave" | "drop";

/** An image file; what is in it doesn't matter to the listeners. */
export const imageFile = (name = "cat.png", type = "image/png") => new File(["…"], name, { type });

/** Sends the event to `target` and returns it, with what its `dataTransfer` looks like afterwards. */
export function sendDrag(
  type: DragType,
  target: EventTarget,
  carried: Carried,
  { trusted = true, relatedTarget = null }: SendOptions = {},
) {
  const dataTransfer = transfer(carried, type === "drop");
  const event = send(type, target, { dataTransfer, relatedTarget }, trusted);
  return { event, dataTransfer };
}

export function sendPaste(
  target: EventTarget,
  carried: Carried,
  { trusted = true }: SendOptions = {},
): Event {
  return send("paste", target, { clipboardData: transfer(carried, true) }, trusted);
}

export function sendClick(target: EventTarget, { trusted = true }: SendOptions = {}): Event {
  return send("click", target, {}, trusted);
}

/** During a drag, a page learns what kinds of things it carries; it gets the files with the drop. */
function transfer({ files = [], link, text, html }: Carried, withFiles: boolean) {
  const strings = [
    ...(link === undefined ? [] : ["text/uri-list"]),
    ...(text === undefined ? [] : ["text/plain"]),
    ...(html === undefined ? [] : ["text/html"]),
  ];
  return {
    types: [...strings, ...(files.length === 0 ? [] : ["Files"])],
    items: [
      ...strings.map((type) => ({ kind: "string", type })),
      ...files.map(({ type }) => ({ kind: "file", type })),
    ],
    files: withFiles ? files : [],
    dropEffect: "none",
  };
}

function send(type: string, target: EventTarget, fields: object, trusted: boolean): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  for (const [name, value] of Object.entries({ ...fields, isTrusted: trusted })) {
    Object.defineProperty(event, name, { value });
  }
  target.dispatchEvent(event);
  return event;
}
