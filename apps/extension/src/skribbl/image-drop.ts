// What you drop on the page or paste into it (docs/specs/09-image-fallback.md §3). It listens only
// between start() and stop(), i.e. while AutoSketch offers to draw an image: on your turn, with the
// switch ON.
import { contain } from "../contain";

const FILES = "Files";
const LINK = "text/uri-list";
const TEXT = "text/plain";

export type ImageDropOptions = {
  document: Document;
  /** You dropped or pasted this. It may still turn out not to be an image the browser can read. */
  onImage(file: File): void;
  /** You dropped something else: a file of another kind, or a link without the image. */
  onNoImage(reason: "not-an-image" | "only-a-link"): void;
  /** An image, or a link that may bring one, is held over the page (true), or no longer is. */
  onHold(held: boolean): void;
  /** Gets anything thrown in the listeners (T6.1). */
  onError(error: unknown): void;
};

export type ImageDrop = {
  start(): void;
  stop(): void;
};

export function createImageDrop(options: ImageDropOptions): ImageDrop {
  const { document: doc, onImage, onNoImage, onHold, onError } = options;
  let held = false;

  function hold(now: boolean): void {
    if (now === held) return;
    held = now;
    onHold(now);
  }

  /** Taking the drag here also keeps the browser from opening what is dropped in a new tab. */
  function over(event: DragEvent): void {
    const data = event.dataTransfer;
    if (data === null || !hasFileOrLink(data)) return;
    event.preventDefault();
    data.dropEffect = "copy";
    hold(data.types.includes(LINK) || Array.from(data.items).some(isImage));
  }

  function leave({ relatedTarget }: DragEvent): void {
    // Out of the window, or into a frame, such as an ad: from there on the page isn't told anything.
    if (relatedTarget === null || relatedTarget instanceof HTMLIFrameElement) hold(false);
  }

  function drop(event: DragEvent): void {
    const data = event.dataTransfer;
    if (data === null || !hasFileOrLink(data)) return;
    event.preventDefault();
    hold(false);
    const files = Array.from(data.files);
    // The computer doesn't know every kind of image: a file without a type gets a try.
    const file = files.find(isImage) ?? files.find(({ type }) => type === "");
    if (file !== undefined) onImage(file);
    else
      onNoImage(files.length === 0 && data.types.includes(LINK) ? "only-a-link" : "not-an-image");
  }

  function paste(event: ClipboardEvent): void {
    const data = event.clipboardData;
    const file = Array.from(data?.files ?? []).find(isImage);
    if (data === null || file === undefined) return;
    // With the cursor in a text field, such as the chat box, text is for that field, also if an image
    // comes with it. An image without text is ours there too, and the field doesn't hear of it.
    if (data.types.includes(TEXT) && isTextField(event.composedPath()[0])) return;
    event.preventDefault();
    event.stopPropagation();
    onImage(file);
  }

  /** Only the user's own drops and pastes: the page's scripts can't make trusted events. */
  const guard = <E extends Event>(listener: (event: E) => void) =>
    contain((event: E) => {
      if (event.isTrusted) listener(event);
    }, onError);
  const [onOver, onLeave, onDrop, onPaste] = [guard(over), guard(leave), guard(drop), guard(paste)];

  return {
    start() {
      doc.addEventListener("dragenter", onOver, true);
      doc.addEventListener("dragover", onOver, true);
      doc.addEventListener("dragleave", onLeave, true);
      doc.addEventListener("drop", onDrop, true);
      doc.addEventListener("paste", onPaste, true);
    },
    stop() {
      doc.removeEventListener("dragenter", onOver, true);
      doc.removeEventListener("dragover", onOver, true);
      doc.removeEventListener("dragleave", onLeave, true);
      doc.removeEventListener("drop", onDrop, true);
      doc.removeEventListener("paste", onPaste, true);
      held = false;
    },
  };
}

const hasFileOrLink = ({ types }: DataTransfer) => types.includes(FILES) || types.includes(LINK);

/** A file, or during a drag what is known of it already. */
const isImage = ({ type }: File | DataTransferItem) => type.startsWith("image/");

function isTextField(target: EventTarget | undefined): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}
