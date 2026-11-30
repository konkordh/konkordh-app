import { encodeInWorker } from "../videoGif/frames";

import {
  type Decoration,
  LOOP_FRAMES,
  drawDecorated,
  isAnimated,
  isPlain,
  loopFps,
} from "./effects";
import { canEmbed, embedOriginal } from "./embed";
import {
  type Rect,
  type Source,
  ANIMATED_SIZE,
  MAX_PIXELS,
  effectTime,
  frameAt,
  isAnimatedSource,
} from "./source";

/** Konkord: a still frame (no animation) keeps more pixels */
const STILL_SIZE = 512;
/** Konkord: frame rate of a GIF made over an animated picture */
const OVER_ANIMATION_FPS = 20;

/**
 * Konkord: the photo under the decoration, to travel inside the picture:
 * the original file of an animation (with the part cropped), or the cropped
 * still as a WebP at the size it is decorated at
 */
export interface KeepOriginal {
  original: Blob;
  rect?: Rect;
}

/**
 * Konkord: the picked picture with its decoration, as the file to upload:
 * unchanged without one, a WebP for a still frame (PNG where the browser
 * can't make WebP), a GIF when animated (the decoration moves, or the
 * picture itself is an animation). The photo under it goes inside (see
 * embed.ts) when it fits under the limit.
 */
export async function renderDecorated(
  file: File | undefined,
  source: Source,
  decoration: Decoration,
  maxSize: number | undefined,
  signal?: AbortSignal,
  keep?: KeepOriginal,
): Promise<File> {
  const limit = maxSize ?? 4_000_000;
  if (isAnimatedSource(source)) {
    if (isPlain(decoration) || !keep)
      return renderOverAnimation(source, decoration, limit, signal);
    // room left for the original; without it if the animation needs it all
    const made = await renderOverAnimation(
      source,
      decoration,
      roomFor(keep.original, limit),
      signal,
    ).catch((e: unknown) => {
      if (signal?.aborted) throw e;
      return renderOverAnimation(source, decoration, limit, signal);
    });
    return withOriginal(made, keep.original, decoration, keep.rect, limit);
  }

  const image = source.frames[0];
  if (isPlain(decoration) && file) return fits(file, limit);
  const under = () =>
    stillOriginal(image, keep?.rect ? undefined : keep?.original);

  if (!isAnimated(decoration)) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(
      STILL_SIZE,
      Math.max(image.width, 128),
    );
    drawDecorated(canvas.getContext("2d")!, image, canvas.width, 0, decoration);
    // lossless WebP: Stoat keeps it byte for byte (a PNG is re-encoded)
    const blob = await toBlob(canvas, "image/webp", 1);
    const type = blob.type === "image/webp" ? "image/webp" : "image/png";
    const made = fits(
      new File([blob], `foto.${type === "image/webp" ? "webp" : "png"}`, {
        type,
      }),
      limit,
    );
    return withOriginal(made, await under(), decoration, undefined, limit);
  }

  const original = await under();
  // smaller each time it doesn't fit (rare: the effects change few pixels)
  for (const size of [ANIMATED_SIZE, 256, 192]) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const data: Uint8ClampedArray[] = [];
    for (let i = 0; i < LOOP_FRAMES; i++) {
      signal?.throwIfAborted();
      drawDecorated(context, image, size, i / LOOP_FRAMES, decoration);
      data.push(context.getImageData(0, 0, size, size).data);
    }
    const made = await encodeInWorker(
      { width: size, height: size, fps: loopFps(decoration), data },
      original ? roomFor(original, limit) : limit,
      () => {},
      "overlay",
      signal,
    );
    if (made.fits)
      return withOriginal(
        gifFile(made.bytes),
        original,
        decoration,
        undefined,
        limit,
      );
  }
  throw new Error("a animação ficou maior que o limite");
}

/**
 * The limit for the picture with room left for the original inside, while
 * the picture still gets most of it (a big original just doesn't go in)
 */
function roomFor(original: Blob, limit: number) {
  const room = limit - original.size - 4096;
  return room >= limit * 0.6 ? room : limit;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob"))),
      type,
      quality,
    ),
  );
}

/**
 * The cropped still to keep inside: the kept one again when it already is
 * a small WebP (no loss from encoding it over and over), otherwise the
 * image at the size it is decorated at. Null where WebP can't be made.
 */
async function stillOriginal(image: ImageBitmap, kept: Blob | undefined) {
  if (
    kept?.type === "image/webp" &&
    image.width <= STILL_SIZE &&
    image.width === image.height
  )
    return kept;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(STILL_SIZE, image.width);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.width);
  const blob = await toBlob(canvas, "image/webp", 0.95);
  return blob.type === "image/webp" ? blob : null;
}

/**
 * `made` with the photo under it inside, when its type keeps it and it
 * still fits; otherwise `made` as it is (the frame then can't be taken off
 * later, only cut away with the zoom)
 */
function withOriginal(
  made: File,
  original: Blob | null,
  decoration: Decoration,
  rect: Rect | undefined,
  limit: number,
) {
  if (!original || !canEmbed(made.type)) return made;
  const joined = embedOriginal(made, original, decoration, rect);
  if (joined.size > limit) return made;
  return new File([joined], made.name, { type: made.type });
}

/**
 * Konkord: an animated picture (with or without a decoration) as a GIF.
 * Taken at a steady frame rate on the source's timeline: fast enough for
 * its shortest frame (so uneven delays keep their timing, longer frames
 * repeat), 20 fps when the decoration moves too. The encoder drops frames,
 * colours and then size until it fits.
 */
export async function renderOverAnimation(
  source: Source,
  decoration: Decoration | undefined,
  limit: number,
  signal?: AbortSignal,
) {
  const { width, height } = source.frames[0];
  const moving = decoration ? isAnimated(decoration) : false;
  const shortest = Math.min(
    ...source.ends.map((end, i) => end - (i ? source.ends[i - 1] : 0)),
  );
  let fps = moving
    ? OVER_ANIMATION_FPS
    : Math.min(OVER_ANIMATION_FPS, Math.max(2, 1000 / shortest));
  // a long, wide animation would take too much memory: fewer frames then
  const budget = Math.floor(MAX_PIXELS / (width * height));
  const wanted = Math.round((source.duration / 1000) * fps);
  if (wanted > budget) fps = (fps * budget) / wanted;
  const count = Math.max(2, Math.min(wanted, budget));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const data: Uint8ClampedArray[] = [];
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
    const ms = (i * 1000) / fps;
    const image = frameAt(source, ms);
    if (decoration)
      drawDecorated(
        context,
        image,
        width,
        effectTime(source, decoration, ms),
        decoration,
      );
    else {
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
    }
    data.push(context.getImageData(0, 0, width, height).data);
  }
  const made = await encodeInWorker(
    { width, height, fps, data },
    limit,
    () => {},
    "video",
    signal,
  );
  if (!made.fits) throw new Error("a animação ficou maior que o limite");
  return gifFile(made.bytes);
}

/** the file, or an error when it is over the upload limit */
function fits(file: File, limit: number) {
  if (file.size > limit) throw new Error("a foto ficou maior que o limite");
  return file;
}

function gifFile(bytes: Uint8Array) {
  return new File([bytes as BlobPart], "foto.gif", { type: "image/gif" });
}
