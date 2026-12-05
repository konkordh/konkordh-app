/**
 * Konkord: calling someone in a DM or group conversation
 * rings for a few seconds, never longer.
 *
 * - Who calls (alone in the call it just started) hears "chamando" for at
 *   most RING_MS; it stops as soon as someone else is in the call, or when
 *   they leave it. After that the call just waits, in silence.
 * - Who is called hears the ring for at most RING_MS; it stops when they
 *   join any call or the call empties. Then a notice stays on screen
 *   ("X is in the call waiting for you", with Join) until they join, close
 *   it, or the call empties.
 */

/** the longest any ring plays */
export const RING_MS = 5000;
/** back in the same call this soon: the app connected anew, not a new call */
export const BACK_MS = 30_000;
/** how often whether to stop is looked at */
export const CHECK_MS = 400;

/** how a ring ended */
export type RingEnd = "early" | "time" | "stopped";

type Timers = {
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
};

/**
 * Play a ring until `stopWhen` says so, RING_MS pass, or stop() is called
 * @param play starts the sound; what it returns is paused at the end
 * @param stopWhen true: the reason to ring is gone (answered, left)
 * @returns stop(), and how it ended (`ended`)
 */
export function ring(options: {
  play: () => { pause(): void } | undefined;
  stopWhen: () => boolean;
  ms?: number;
  now?: () => number;
  timers?: Timers;
}): { stop: () => void; ended: Promise<RingEnd> } {
  const ms = options.ms ?? RING_MS;
  const now = options.now ?? Date.now;
  const timers: Timers = options.timers ?? {
    setInterval: (fn, every) => setInterval(fn, every),
    clearInterval: (id) => clearInterval(id as number),
  };
  let finish!: (end: RingEnd) => void;
  const ended = new Promise<RingEnd>((resolve) => (finish = resolve));
  let done = false;
  const handles: { sound?: { pause(): void }; check?: unknown } = {};
  const end = (how: RingEnd) => {
    if (done) return;
    done = true;
    timers.clearInterval(handles.check);
    try {
      handles.sound?.pause();
    } catch {
      // (already gone)
    }
    finish(how);
  };

  if (options.stopWhen()) {
    end("early");
    return { stop: () => {}, ended };
  }
  const start = now();
  handles.sound = options.play();
  handles.check = timers.setInterval(() => {
    if (options.stopWhen()) end("early");
    else if (now() - start >= ms) end("time");
  }, CHECK_MS);
  return { stop: () => end("stopped"), ended };
}

/**
 * Who else is in a call: our voice server's people and Stoat's, without
 * ourselves and robots
 * @param ids every id seen in the call (repeats are fine)
 * @param self our own id
 * @param isPerson false for a robot of ours
 */
export function othersIn(
  ids: Iterable<string>,
  self: string | undefined,
  isPerson: (id: string) => boolean = () => true,
): number {
  const people = new Set<string>();
  for (const id of ids) if (id !== self && isPerson(id)) people.add(id);
  return people.size;
}

/** DM and group conversation calls ring; a group's voice channel never does */
export function rings(channel: { type?: string } | undefined) {
  return channel?.type === "DirectMessage" || channel?.type === "Group";
}
