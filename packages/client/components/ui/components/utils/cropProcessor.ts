export interface CropRect {
  /** All four in the SOURCE image's natural pixel space, not screen/CSS px. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropResult {
  file: File;
  blob: Blob;
  dataUrl?: string;
  width: number;
  height: number;
}

export interface CropOptions {
  /** Defaults to the source file's own MIME type */
  outputType?: string;
  outputQuality?: number;
  maxSize?: number;
  /** Include CropResult.dataUrl. Off by default. */
  includeDataUrl?: boolean;
}

export class CropSizeError extends Error {
  constructor(
    public readonly actualSize: number,
    public readonly maxSize: number,
  ) {
    super(
      `Cropped file (${actualSize} bytes) exceeds max size (${maxSize} bytes)`,
    );
    this.name = "CropSizeError";
  }
}

/** Konkord: no cut picture is saved with a side longer than this (px) */
const MAX_SIDE = 2048;
/** Konkord: …nor made smaller than this to fit the size limit */
const MIN_SIDE = 128;

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error(`cropProcessor: failed to load image from ${src}`));
    img.src = src;
  });
}

/**
 * Crop `rect` (in the image's own natural pixel space) out of `img` and
 * encode it as a File, preserving the source's filename/MIME by default.
 */
export async function cropImage(
  img: HTMLImageElement,
  rect: CropRect,
  sourceFile: Pick<File, "name" | "type">,
  options: CropOptions = {},
): Promise<CropResult> {
  const type = options.outputType ?? sourceFile.type ?? "image/png";
  const quality = options.outputQuality;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("cropProcessor: failed to get canvas context");

  // Konkord: a big photo was
  // refused with "too large, try a smaller area". Nothing shows a picture
  // bigger than MAX_SIDE, so it is made that size, and smaller still while
  // it is over the limit; refused only when even a tiny one is too heavy.
  let scale = Math.min(1, MAX_SIDE / Math.max(rect.w, rect.h));
  let blob: Blob;
  for (;;) {
    canvas.width = Math.max(1, Math.round(rect.w * scale));
    canvas.height = Math.max(1, Math.round(rect.h * scale));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      0,
      0,
      canvas.width,
      canvas.height,
    );

    blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) =>
          b ? resolve(b) : reject(new Error("cropProcessor: toBlob failed")),
        type,
        quality,
      );
    });

    if (!options.maxSize || blob.size <= options.maxSize) break;
    if (Math.max(canvas.width, canvas.height) <= MIN_SIDE)
      throw new CropSizeError(blob.size, options.maxSize);
    // (straight to about the size that fits: each try encodes it all again)
    scale *= Math.min(0.75, Math.sqrt(options.maxSize / blob.size) * 0.95);
  }

  const file = new File([blob], sourceFile.name, { type: blob.type });
  const dataUrl = options.includeDataUrl
    ? canvas.toDataURL(type, quality)
    : undefined;

  return { file, blob, dataUrl, width: canvas.width, height: canvas.height };
}
