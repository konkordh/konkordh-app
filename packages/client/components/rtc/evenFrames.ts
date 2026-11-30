/**
 * Konkord: in the desktop app on Windows a window is captured on the graphics
 * card at its real size, odd sizes included (a window 1080 tall on a 125%
 * screen: 2418x1359). Sent the usual way with the "motion" hint, such a frame
 * goes to the graphics card's H.264 encoder as it comes, and the page dies.
 * Asking the capture for an even size changes nothing, nor does asking the
 * sender to shrink the picture a little. An even window doesn't do it, and
 * neither does an odd one with its last row or column cut off.
 *
 * A stream at a quality smaller than the window comes shown smaller than its
 * real pixels (a window of 2418x1359 at 720p: those pixels, shown at
 * 1280x719). Left odd, such a frame doesn't take the page down, but it goes
 * to the processor's encoder instead of the graphics card's. Both its real pixels and the size it is
 * shown at have to be even for the graphics card to take it (the shown size
 * alone isn't enough).
 *
 * So a captured window goes out as a copy whose frames are always of a size
 * the graphics card's encoder takes: the frame itself when it already is,
 * the frame minus a few rows and/or columns when it isn't (see evenCut; cut
 * from the same picture on the graphics card, nothing is drawn again). The copy stands in for the capture everywhere: its settings,
 * constraints, name, stop and end are the capture's own. The shared encode
 * keeps reading the capture itself (see captureOf): it deals with odd frames
 * on its own.
 *
 * The frames go from the capture to the copy in a worker, so a page busy for
 * a moment (a heavy screen opening, a long list) doesn't hold the stream's
 * frames back; where the worker can't start, the page does it.
 */

type FrameShape = {
  displayWidth: number;
  displayHeight: number;
  visibleRect: { width: number; height: number } | null;
};

export type EvenCut = {
  /** The real pixels kept */
  visible: { width: number; height: number };
  /** The size they are shown at */
  display: { width: number; height: number };
};

/** The multiple of `step` at or below this size */
const down = (size: number, step: number) => size - (size % step);
/** The multiple of `step` closest to this size (halfway: the one below) */
const near = (size: number, step: number) =>
  Math.ceil(size / step - 0.5) * step;

/**
 * What a frame is cut to, or nothing when it goes as it is (already fine,
 * nothing known about its pixels, too small to cut).
 *
 * Shown at its real size: both sides go down to a multiple of 4 (up to 3
 * rows and columns lost). Shown at another size: its real pixels go down to
 * even and the size shown goes to the closest multiple of 8 (nothing more
 * is lost; the picture is at most 4 px taller or wider than it would be,
 * and a size that already is one, 1920x1080 or 1280x720, stays as it is).
 * More than even, because on a weak connection the sender shrinks the
 * picture by 3/4, 1/2, 3/8... after trimming it in the middle to a size that
 * divides: a trim that starts on an odd pixel also sends the frame to the
 * processor's encoder.
 */
export function evenCut(frame: FrameShape): EvenCut | undefined {
  const rect = frame.visibleRect;
  if (!rect) return;
  const scaled =
    rect.width !== frame.displayWidth || rect.height !== frame.displayHeight;
  const visible = {
    width: down(rect.width, scaled ? 2 : 4),
    height: down(rect.height, scaled ? 2 : 4),
  };
  const display = scaled
    ? {
        width: near(frame.displayWidth, 8),
        height: near(frame.displayHeight, 8),
      }
    : visible;
  if (
    visible.width === rect.width &&
    visible.height === rect.height &&
    display.width === frame.displayWidth &&
    display.height === frame.displayHeight
  )
    return;
  if (Math.min(visible.width, visible.height) < 2) return;
  if (Math.min(display.width, display.height) < 2) return;
  return { visible, display };
}

/**
 * Every frame read is written, odd ones cut, until the capture ends or
 * `isOver` says so (the page's own way; the worker has the same in
 * EVEN_WORKER)
 * @param warn Told once, when a cut fails (the frame goes as it came)
 */
export async function passFrames(
  reader: ReadableStreamDefaultReader<VideoFrame>,
  writer: WritableStreamDefaultWriter<VideoFrame>,
  warn: (error: unknown) => void,
  isOver: () => boolean,
) {
  let warned = false;
  try {
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done || !frame) break;
      let out = frame;
      try {
        const cut = evenCut(frame);
        if (cut)
          out = new VideoFrame(frame, {
            visibleRect: {
              x: frame.visibleRect!.x,
              y: frame.visibleRect!.y,
              width: cut.visible.width,
              height: cut.visible.height,
            },
            displayWidth: cut.display.width,
            displayHeight: cut.display.height,
          });
      } catch (error) {
        // goes as it came (as before this existed); said once, for the
        // error reports
        out = frame;
        if (!warned) warn(error);
        warned = true;
      }
      // (the copy takes the frame written to it; closing again is harmless)
      await writer.write(out).catch(() => {});
      if (out !== frame) out.close();
      frame.close();
      if (isOver()) break;
    }
  } catch {
    // the capture is gone
  }
}

/**
 * The same as evenCut and passFrames, as the worker's own code (a worker
 * made from text starts without another file to fetch). It says "ready" when
 * it starts, takes the two ends of the stream, says "warn" once when a cut
 * fails and "ended" when the frames stop; "stop" ends it. Tested against
 * the page's own in evenFrames.test.ts.
 */
export const EVEN_WORKER = `
function down(size, step) {
  return size - (size % step);
}
function near(size, step) {
  return Math.ceil(size / step - 0.5) * step;
}
function evenCut(frame) {
  var rect = frame.visibleRect;
  if (!rect) return;
  var scaled = rect.width !== frame.displayWidth || rect.height !== frame.displayHeight;
  var visible = { width: down(rect.width, scaled ? 2 : 4), height: down(rect.height, scaled ? 2 : 4) };
  var display = scaled ? { width: near(frame.displayWidth, 8), height: near(frame.displayHeight, 8) } : visible;
  if (visible.width === rect.width && visible.height === rect.height && display.width === frame.displayWidth && display.height === frame.displayHeight) return;
  if (Math.min(visible.width, visible.height) < 2) return;
  if (Math.min(display.width, display.height) < 2) return;
  return { visible: visible, display: display };
}
var over = false;
var reader;
async function passFrames(writer) {
  var warned = false;
  try {
    for (;;) {
      var result = await reader.read();
      var frame = result.value;
      if (result.done || !frame) break;
      var out = frame;
      try {
        var cut = evenCut(frame);
        if (cut)
          out = new VideoFrame(frame, {
            visibleRect: { x: frame.visibleRect.x, y: frame.visibleRect.y, width: cut.visible.width, height: cut.visible.height },
            displayWidth: cut.display.width,
            displayHeight: cut.display.height,
          });
      } catch (error) {
        out = frame;
        if (!warned) self.postMessage({ warn: String(error) });
        warned = true;
      }
      await writer.write(out).catch(function () {});
      if (out !== frame) out.close();
      frame.close();
      if (over) break;
    }
  } catch (error) {}
  self.postMessage({ ended: true });
}
self.onmessage = function (event) {
  var data = event.data;
  if (data.stop) {
    over = true;
    if (reader) reader.cancel().catch(function () {});
    return;
  }
  if (reader || !data.readable) return;
  reader = data.readable.getReader();
  passFrames(data.writable.getWriter());
};
self.postMessage({ ready: true });
`;

/** Chromium's own, typed for the page */
type Generator = MediaStreamTrack & { writable: WritableStream<VideoFrame> };
type Chromium = {
  MediaStreamTrackGenerator?: new (init: { kind: "video" }) => Generator;
  MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack }) => {
    readable: ReadableStream<VideoFrame>;
  };
};

/** How long the worker has to say it started before the page does it */
const READY_MS = 3000;

/** The capture behind each copy */
const captures = new WeakMap<MediaStreamTrack, MediaStreamTrack>();

/** Who passes each copy's frames, once it started */
const passing = new WeakMap<MediaStreamTrack, "worker" | "page">();

/** Who passes this copy's frames: the worker or the page (for the tests) */
export function passedBy(copy: MediaStreamTrack) {
  return passing.get(copy);
}

/**
 * The capture itself, for who reads its frames one by one and deals with odd
 * sizes (the shared encode); the track given when it isn't a copy
 */
export function captureOf(track: MediaStreamTrack) {
  return captures.get(track) ?? track;
}

/**
 * A copy of this capture whose frames are always even, standing in for it;
 * the capture itself where the browser can't make one
 */
export function evenFramesOf(capture: MediaStreamTrack): MediaStreamTrack {
  const { MediaStreamTrackGenerator, MediaStreamTrackProcessor } =
    globalThis as unknown as Chromium;
  if (!MediaStreamTrackGenerator || !MediaStreamTrackProcessor) return capture;

  let copy: Generator;
  let readable: ReadableStream<VideoFrame>;
  let writable: WritableStream<VideoFrame>;
  try {
    copy = new MediaStreamTrackGenerator({ kind: "video" });
    readable = new MediaStreamTrackProcessor({ track: capture }).readable;
    writable = copy.writable;
  } catch {
    return capture;
  }

  const stopCopy = copy.stop.bind(copy);
  let over = false;
  /** Stops whoever is passing the frames (the worker or the page) */
  let stopPassing: (() => void) | undefined;
  /** @param byItself the capture ended (window closed), nobody stopped it */
  const end = (byItself: boolean) => {
    if (over) return;
    over = true;
    stopPassing?.();
    stopCopy();
    // who listens for the capture's end listens on the copy
    if (byItself) copy.dispatchEvent(new Event("ended"));
  };
  // the frames stopped coming and nobody stopped the copy: the stream ends
  // for everyone to see (a copy left alive with nothing in it would show
  // a still picture, the app still saying "streaming")
  const framesStopped = () => {
    if (!over && capture.readyState === "live") capture.stop();
    end(true);
  };
  const warn = (error: unknown) =>
    console.warn("[konkord] even frames: cut failed", error);

  const onPage = () => {
    if (over) return;
    const reader = readable.getReader();
    const writer = writable.getWriter();
    passing.set(copy, "page");
    stopPassing = () => {
      void reader.cancel().catch(() => {});
      void writer.close().catch(() => {});
    };
    void passFrames(reader, writer, warn, () => over).then(framesStopped);
  };

  try {
    const url = URL.createObjectURL(
      new Blob([EVEN_WORKER], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    /** The two ends of the stream are the worker's from here on */
    let handed = false;
    const drop = () => {
      URL.revokeObjectURL(url);
      worker.onmessage = worker.onerror = null;
      worker.terminate();
    };
    // a worker that never answers: the page does it
    const waiting = setTimeout(() => {
      if (handed) return;
      drop();
      onPage();
    }, READY_MS);
    worker.onmessage = ({ data }) => {
      if (data.ready && !handed) {
        clearTimeout(waiting);
        URL.revokeObjectURL(url);
        if (over) return drop();
        try {
          worker.postMessage({ readable, writable }, [readable, writable]);
        } catch {
          drop();
          // one end may have gone before the other failed: nothing can pass
          // the frames then, and the stream ends for everyone to see
          if (readable.locked || writable.locked) return framesStopped();
          // can't be handed over here: the page keeps both ends
          return onPage();
        }
        handed = true;
        passing.set(copy, "worker");
        stopPassing = () => {
          worker.postMessage({ stop: true });
          // (it answers "ended" at once; this is for one that doesn't)
          setTimeout(drop, 2000);
        };
      } else if (data.warn) warn(data.warn);
      else if (data.ended) {
        drop();
        framesStopped();
      }
    };
    // blocked by the browser: the page does it. Dying later: the frames
    // stopped
    worker.onerror = () => {
      clearTimeout(waiting);
      drop();
      if (handed) framesStopped();
      else onPage();
    };
  } catch {
    onPage();
  }

  capture.addEventListener("ended", () => end(true));
  for (const type of ["mute", "unmute"] as const)
    capture.addEventListener(type, () => copy.dispatchEvent(new Event(type)));

  copy.contentHint = capture.contentHint;
  copy.stop = () => {
    end(false);
    capture.stop();
  };
  copy.getSettings = () => capture.getSettings();
  copy.getConstraints = () => capture.getConstraints();
  copy.getCapabilities = () => capture.getCapabilities();
  copy.applyConstraints = (constraints) =>
    capture.applyConstraints(constraints);
  const enabled = Object.getOwnPropertyDescriptor(
    MediaStreamTrack.prototype,
    "enabled",
  );
  Object.defineProperties(copy, {
    label: { get: () => capture.label },
    muted: { get: () => capture.muted },
    ...(enabled?.get && enabled.set
      ? {
          enabled: {
            get: () => enabled.get!.call(copy) as boolean,
            set: (value: boolean) => {
              enabled.set!.call(copy, value);
              capture.enabled = value;
            },
          },
        }
      : {}),
  });

  captures.set(copy, capture);
  return copy;
}

/**
 * A screen capture just asked for: in the desktop app on Windows, a window's
 * picture is swapped for its even copy (a whole screen is always even, and
 * the browsers hand windows over already even)
 */
export function evenWindowCapture(stream: MediaStream) {
  const native = (window as { native?: { onceScreenPicker?: unknown } }).native;
  if (!native?.onceScreenPicker || !/Windows/.test(navigator.userAgent)) return;
  const [capture] = stream.getVideoTracks();
  if (!capture) return;
  const surface = (capture.getSettings() as { displaySurface?: string })
    .displaySurface;
  if (surface !== "window") return;
  const copy = evenFramesOf(capture);
  if (copy === capture) return;
  stream.removeTrack(capture);
  stream.addTrack(copy);
}
