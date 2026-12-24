// The user's image, made into the small copy that is traced (docs/specs/09-image-fallback.md §3 "Read"
// and §4 step 1). It stays in this page: nothing of it is sent, stored or logged (PRD NFR6).
import { smallCopySize, type ImageDetail, type Raster } from "@autosketch/shared";

/** 20 MB, counted as file managers do. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 50_000_000;

const SVG = "image/svg+xml";

/** Why an image can't be drawn: a broken one, or something else; or one over the limits. */
export type ImageProblem = "not-an-image" | "too-big";

/** The browser's own decoder reads it, in an `<img>` that is never added to the page. */
export async function readImage(file: Blob, detail: ImageDetail): Promise<Raster | ImageProblem> {
  if (file.size > MAX_IMAGE_BYTES) return "too-big";
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    if (!(await loads(image, url))) return "not-an-image";
    // Loaded isn't decoded yet: an image of too many pixels never is. An SVG has none.
    const scalable = file.type === SVG;
    if (!scalable && image.naturalWidth * image.naturalHeight > MAX_IMAGE_PIXELS) return "too-big";
    const decoded = await image.decode().then(
      () => true,
      () => false,
    );
    if (!decoded || image.naturalWidth === 0 || image.naturalHeight === 0) return "not-an-image";
    return smallCopy(image, detail, scalable);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loads(image: HTMLImageElement, url: string): Promise<boolean> {
  return new Promise((resolve) => {
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });
}

/** A big image is halved step by step, so that its thin lines aren't skipped. */
function smallCopy(image: HTMLImageElement, detail: ImageDetail, scalable: boolean): ImageData {
  let source: CanvasImageSource = image;
  let width = image.naturalWidth;
  let height = image.naturalHeight;
  const small = smallCopySize(width, height, detail, { scalable });
  while (!scalable && width / 2 >= small.width * 1.5) {
    width = Math.round(width / 2);
    height = Math.round(height / 2);
    source = draw(source, width, height).canvas;
  }
  return draw(source, small.width, small.height).getImageData(0, 0, small.width, small.height);
}

function draw(source: CanvasImageSource, width: number, height: number) {
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("the browser gave no canvas to read the image with");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return context;
}
