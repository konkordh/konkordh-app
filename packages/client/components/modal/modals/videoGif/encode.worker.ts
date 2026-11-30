import { type Frames, encodeOverlayGif, fitGif } from "./encode";

/**
 * Konkord: encodes the GIF off the page's thread, so the editor stays
 * responsive while it tries smaller versions
 */

function resize(
  frame: Uint8ClampedArray,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
) {
  const source = new OffscreenCanvas(width, height);
  source
    .getContext("2d")!
    .putImageData(
      new ImageData(new Uint8ClampedArray(frame), width, height),
      0,
      0,
    );
  const target = new OffscreenCanvas(toWidth, toHeight);
  const context = target.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, toWidth, toHeight);
  return context.getImageData(0, 0, toWidth, toHeight).data;
}

self.onmessage = async (
  event: MessageEvent<{
    frames: Frames;
    maxBytes: number;
    mode?: "video" | "overlay";
  }>,
) => {
  const { frames, maxBytes, mode } = event.data;
  // Konkord: a still picture with effects (see encodeOverlayGif)
  if (mode === "overlay") {
    const bytes = encodeOverlayGif(
      frames.data,
      frames.width,
      frames.height,
      frames.fps,
    );
    self.postMessage(
      {
        type: "done",
        bytes,
        width: frames.width,
        height: frames.height,
        fits: bytes.length <= maxBytes * 0.97,
      },
      { transfer: [bytes.buffer] },
    );
    return;
  }
  const result = await fitGif(frames, maxBytes, resize, (_plan, index) =>
    self.postMessage({ type: "try", index }),
  );
  self.postMessage(
    { type: "done", ...result },
    {
      transfer: [result.bytes.buffer],
    },
  );
};
