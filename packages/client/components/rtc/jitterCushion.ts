/**
 * Konkord: the
 * viewers' reports showed freezes of 3-10 s a minute with nothing lost and the
 * streamer sending steadily: the frames arrive in bunches when the streamer's
 * (or the viewer's) line fills up for a moment, and Chrome keeps almost no
 * frames in reserve (buffer 0-100 ms), so every bunch is a freeze. A stream
 * that freezes gets a reserve (the browser's jitterBufferTarget) of a step more,
 * up to MAX; after CALM_MS without a freeze it goes one step back down, so a
 * smooth line keeps the shortest delay.
 */

/** the reserve's steps, in milliseconds (0: the browser's own) */
export const CUSHION_STEPS = [0, 150, 300];
/** freezes (or stopped seconds) within WINDOW_MS that call for a step up */
const FREEZES_UP = 2;
const STOPPED_UP = 0.5;
const WINDOW_MS = 30_000;
/**
 * a second with this few frames arriving is a still screen (the shared encode
 * sends one a second when nothing moves): Chrome counts the drop from 60 to 1
 * frame a second as freezes, which no reserve helps
 */
const STILL_FRAMES = 3;
/** a step up waits this long before the next (the new reserve gets tried) */
const UP_AGAIN_MS = 20_000;
/** no freeze this long: a step back down */
const CALM_MS = 180_000;

export type CushionReading = {
  at: number;
  /** the inbound video's freezeCount and totalFreezesDuration (seconds) */
  freezes: number;
  stopped: number;
  /** the inbound video's framesReceived */
  frames: number;
};

export class JitterCushion {
  #step = 0;
  /** freezes and stopped seconds counted only while the picture moves */
  #readings: { at: number; freezes: number; stopped: number }[] = [];
  #last?: CushionReading;
  #moving = { freezes: 0, stopped: 0 };
  #changedAt = -Infinity;
  #freezeAt = -Infinity;

  /** the reserve to ask for now, in milliseconds */
  get ms() {
    return CUSHION_STEPS[this.#step];
  }

  /**
   * One reading (about one a second); returns the new reserve when it
   * changes, else undefined
   */
  push(reading: CushionReading): number | undefined {
    const last = this.#last;
    this.#last = reading;
    // counters going back: another stream on the same receiver
    if (
      !last ||
      reading.freezes < last.freezes ||
      reading.stopped < last.stopped ||
      reading.frames < last.frames
    ) {
      this.#readings = [{ at: reading.at, ...this.#moving }];
      return undefined;
    }
    const moving = reading.frames - last.frames > STILL_FRAMES;
    if (moving && reading.freezes > last.freezes) {
      this.#moving.freezes += reading.freezes - last.freezes;
      this.#moving.stopped += reading.stopped - last.stopped;
      this.#freezeAt = reading.at;
    }
    const counted = { at: reading.at, ...this.#moving };
    this.#readings.push(counted);
    while (
      this.#readings.length > 1 &&
      reading.at - this.#readings[0].at > WINDOW_MS
    )
      this.#readings.shift();
    const first = this.#readings[0];
    const freezes = counted.freezes - first.freezes;
    const stopped = counted.stopped - first.stopped;
    if (
      (freezes >= FREEZES_UP || stopped >= STOPPED_UP) &&
      this.#step < CUSHION_STEPS.length - 1 &&
      reading.at - this.#changedAt >= UP_AGAIN_MS
    ) {
      this.#step++;
      this.#changedAt = reading.at;
      // the freezes already counted don't count again for the next step
      this.#readings = [counted];
      return this.ms;
    }
    if (
      this.#step > 0 &&
      reading.at - Math.max(this.#freezeAt, this.#changedAt) >= CALM_MS
    ) {
      this.#step--;
      this.#changedAt = reading.at;
      return this.ms;
    }
    return undefined;
  }

  reset() {
    this.#readings = [];
    this.#last = undefined;
  }
}

/**
 * Asks the receivers of a connection for a reserve (video and its sounds
 * together, so they stay in step). Browsers without it are left as they are.
 */
export function applyCushion(pc: RTCPeerConnection, ms: number) {
  for (const receiver of pc.getReceivers()) {
    if (!("jitterBufferTarget" in receiver)) continue;
    try {
      (receiver as RTCRtpReceiver & { jitterBufferTarget: number | null }).jitterBufferTarget =
        ms > 0 ? ms : null;
    } catch {
      // out of range on this browser: left as it is
    }
  }
}
