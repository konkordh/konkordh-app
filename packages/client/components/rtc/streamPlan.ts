/**
 * Konkord: the most a stream may be, by the streamer's plan. The voice server
 * says who has VIP (its call lists, never what an app says of itself), and
 * the app WATCHING holds each direct stream to it: streams go straight
 * between computers, so the server never sees them, and a modified app could
 * send more than its plan. Only an app watching can tell.
 */
import type { DecodeReading } from "./streamHealth";

export type StreamCeiling = { height: number; fps: number };

/** Free: 720p or 1080p at 30 (state.tsx, streamFormatOptions) */
export const FREE_CEILING: StreamCeiling = { height: 1080, fps: 30 };
/** VIP: up to 1440p at 60 */
export const VIP_CEILING: StreamCeiling = { height: 1440, fps: 60 };

/** The plan of a streamer, from the server's word (undefined: not said) */
export function ceilingFor(vip: boolean | undefined) {
  if (vip === undefined) return undefined;
  return vip ? VIP_CEILING : FREE_CEILING;
}

/** Seconds over the plan (net, see PlanMeter) before it stops being shown */
export const OVER_PLAN_SECONDS = 6;
/**
 * After the plan changes (VIP over while streaming) the streamer's app
 * brings its stream down by itself: this long before it is held to the new one
 */
export const PLAN_CHANGE_GRACE_MS = 10_000;
/**
 * Lines a second (height x frames a second) over the plan's, with room for
 * encoders rounding 1080 up to 1088 and frame rates jittering. Not width
 * nor height alone: an honest ultrawide is wider, and the text mode sends a
 * 4K screen as it is, at 5 FPS (state.tsx): both stay under
 */
const ROOM = 1.25;

/**
 * Whether the stream, from one reading to the next (about a second apart),
 * went over the plan. Undefined: no proof either way (a reading missing, the
 * tab in the background, the picture paused)
 */
export function overPlan(
  a: DecodeReading,
  b: DecodeReading,
  ceiling: StreamCeiling,
): boolean | undefined {
  const elapsed = (b.at - a.at) / 1000;
  if (elapsed <= 0.5 || elapsed > 3 || !b.height) return undefined;
  const fps = (b.decoded - a.decoded) / elapsed;
  if (fps < 0) return undefined;
  return b.height * fps > ceiling.height * ceiling.fps * ROOM;
}

/**
 * Counts, a reading at a time, how long a stream has been over its plan:
 * a second over adds one, a second under takes half off, so sending more
 * for 5 seconds and less for 1, again and again, still adds up
 */
export class PlanMeter {
  #last?: DecodeReading;
  #score = 0;
  #ceiling?: StreamCeiling;
  #graceUntil = 0;

  /** True once the stream has been over its plan long enough */
  push(reading: DecodeReading, ceiling: StreamCeiling | undefined) {
    const last = this.#last;
    this.#last = reading;
    if (
      ceiling?.height !== this.#ceiling?.height ||
      ceiling?.fps !== this.#ceiling?.fps
    ) {
      // a plan said for the first time is no change: only a different one
      if (this.#ceiling && ceiling)
        this.#graceUntil = reading.at + PLAN_CHANGE_GRACE_MS;
      this.#ceiling = ceiling;
      this.#score = 0;
    }
    if (!ceiling || !last || reading.at < this.#graceUntil) return false;
    const over = overPlan(last, reading, ceiling);
    if (over === undefined) return false;
    this.#score = over ? this.#score + 1 : Math.max(0, this.#score - 0.5);
    return this.#score >= OVER_PLAN_SECONDS;
  }

  /** The tab hidden or the stream paused: what came before says nothing */
  reset() {
    this.#last = undefined;
    this.#score = 0;
  }
}
