/**
 * Konkord: a stream at 60 FPS on a computer that can't keep up goes to 30
 * FPS by itself, at the same resolution (30 is still smooth
 * and the picture stays sharp, nobody watching notices). Under load the
 * browser otherwise keeps the frame rate and blurs the picture.
 *
 * A moment of load is not a reason: opening a game, an alt-tab or a dip of
 * the internet last seconds. Only most of half a minute struggling counts,
 * and never in the first seconds of a stream or of a change of its quality.
 * Once per stream; picked back to 60 by hand, it stays at 60.
 */

/** Checks (every 3 s) looked at, and how many must be struggling */
export const EASE_WINDOW = 10;
export const EASE_NEEDED = 9;
/** Nothing counts this soon after the stream starts or its quality changes */
export const EASE_GRACE_MS = 20_000;

export type EaseTick = {
  /** frames per second going out, and what was picked */
  fps: number;
  targetFps: number;
  /** frames per second the capture delivers, when known */
  captureFps?: number;
  /** why the encoder holds back: none, cpu, bandwidth, other */
  limit: string;
};

/**
 * The computer (not the internet, not a still screen) can't keep up
 */
export function struggling(tick: EaseTick) {
  if (tick.targetFps <= 30) return false;
  // the upload: streamFit lowers the frames itself, and brings them back
  if (tick.limit === "bandwidth") return false;
  if (tick.limit === "cpu") return true;
  // the capture delivers, the encoder sends much fewer: it can't keep up.
  // (few frames from the capture is a still screen, or the game's window
  // not giving any: a lower frame rate wouldn't help that)
  return (
    tick.captureFps !== undefined &&
    tick.captureFps >= tick.targetFps * 0.8 &&
    tick.fps > 0 &&
    tick.fps < tick.targetFps * 0.7
  );
}

export class StreamEase {
  #since = 0;
  #recent: boolean[] = [];
  #done = false;

  /** The stream started, or its quality changed: a new grace */
  restart(now: number) {
    this.#since = now;
    this.#recent = [];
  }

  /** No more easing in this stream (it was eased, or 60 picked by hand after) */
  stop() {
    this.#done = true;
  }

  /** @returns whether to go to 30 FPS now */
  check(tick: EaseTick, now: number) {
    if (this.#done || now - this.#since < EASE_GRACE_MS) return false;
    this.#recent.push(struggling(tick));
    if (this.#recent.length > EASE_WINDOW) this.#recent.shift();
    if (
      this.#recent.length === EASE_WINDOW &&
      this.#recent.filter(Boolean).length >= EASE_NEEDED
    ) {
      this.#done = true;
      return true;
    }
    return false;
  }
}
