/**
 * Konkord: a stream that freezes or kills the app can't say so: the page that
 * sends the error reports is the one that died. So a
 * running stream leaves a mark on this computer, renewed every few seconds
 * and taken away when the stream or the page ends normally. A mark still
 * there at the next start is a stream that took the app down: it is reported
 * then, and if it died at 60 FPS, streams on this computer start at 30 FPS
 * and go back to 60 by themselves after a couple of minutes.
 * A second death at 60 and they stay at 30 until the person asks for 60.
 * A stream that lived half an hour or more is reported but not held against
 * 60 FPS (see NOT_A_FREEZE_MS).
 */
const ALIVE_KEY = "konkord.streamAlive";
const DIED_KEY = "konkord.streamDied60";

/** How often a running stream renews its mark */
export const ALIVE_EVERY_MS = 2_000;
/** A mark renewed this recently may belong to a stream still running elsewhere */
export const STILL_RUNNING_MS = 10_000;
/** A stream at 60 FPS is trusted again after holding at least this long */
export const EARLY_DEATH_MS = 60_000;
/** ...and never asked to hold longer than this */
export const TRUST_60_MAX_MS = 30 * 60_000;
/** A stream held at 30 FPS goes back to 60 by itself after this long */
export const RAISE_AFTER_MS = 120_000;
/** A death at 60 FPS this old no longer counts */
export const FORGET_DEATH_MS = 14 * 24 * 3_600_000;
/**
 * A stream at 60 FPS that lived this long wasn't taken down by 60 FPS: the
 * app was closed or the PC turned off with the stream on
 */
export const NOT_A_FREEZE_MS = TRUST_60_MAX_MS;
/** This many deaths at 60 FPS and 60 is no longer tried by itself */
export const MAX_DEATHS_60 = 2;

/** What is remembered of the streams at 60 FPS that took the app down */
export type Died60 = {
  at: number;
  /** how long the last one lived */
  lived: number;
  deaths: number;
};

export type StreamMark = {
  /** When the stream started and when the mark was last renewed */
  started: number;
  at: number;
  height?: number;
  fps?: number;
  /** Kind of source ("screen", "window") and what the encoder was doing */
  surface?: string;
  encoder?: string;
};

export type StreamDeath = StreamMark & { lived: number };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** Our stream is running: leave or renew its mark */
export function markStreamAlive(
  mark: Omit<StreamMark, "at">,
  now = Date.now(),
  storage = store(),
) {
  try {
    storage?.setItem(ALIVE_KEY, JSON.stringify({ ...mark, at: now }));
  } catch {
    // no storage: this stream just isn't watched over
  }
}

/** Our stream (or the page) ended normally */
export function clearStreamAlive(storage = store()) {
  try {
    storage?.removeItem(ALIVE_KEY);
  } catch {
    // nothing to take away
  }
}

/**
 * Whether there is a mark renewed in the last seconds: another window of ours
 * still streaming, or the app back within seconds of a crash (it starts again
 * by itself). Only time tells them apart: look again later
 */
export function streamMarkFresh(now = Date.now(), storage = store()) {
  try {
    const raw = storage?.getItem(ALIVE_KEY);
    if (!raw) return false;
    const at = (JSON.parse(raw) as StreamMark)?.at;
    return typeof at === "number" && now - at < STILL_RUNNING_MS;
  } catch {
    return false;
  }
}

/**
 * At the start of the app: the stream that took the last run down, if any.
 * Read once (the mark is taken away), and remembered when it died early at
 * 60 FPS (see streamDied60)
 * @param starting Our own stream is about to start (its mark replaces this
 * one): even a fresh mark is a stream that died
 */
export function takeStreamDeath(
  now = Date.now(),
  starting = false,
  storage = store(),
): StreamDeath | undefined {
  try {
    const raw = storage?.getItem(ALIVE_KEY);
    if (!raw) return undefined;
    const mark = JSON.parse(raw) as StreamMark;
    if (typeof mark?.started !== "number" || typeof mark.at !== "number") {
      storage?.removeItem(ALIVE_KEY);
      return undefined;
    }
    // another window of ours still streaming: its mark, not a death
    if (!starting && now - mark.at < STILL_RUNNING_MS) return undefined;
    storage?.removeItem(ALIVE_KEY);
    const lived = Math.max(0, mark.at - mark.started);
    // (60 before 30/11, 50 since: anything above 30)
    if ((mark.fps ?? 0) > 30 && lived < NOT_A_FREEZE_MS) {
      const died: Died60 = {
        at: now,
        lived,
        deaths: (readDied60(storage, now)?.deaths ?? 0) + 1,
      };
      storage?.setItem(DIED_KEY, JSON.stringify(died));
    }
    return { ...mark, lived };
  } catch {
    return undefined;
  }
}

function readDied60(storage = store(), now = Date.now()): Died60 | undefined {
  try {
    const raw = storage?.getItem(DIED_KEY);
    if (!raw) return undefined;
    const saved = JSON.parse(raw) as Partial<Died60> | number;
    // older versions kept only when it happened
    const died: Died60 =
      typeof saved === "number"
        ? { at: saved, lived: 0, deaths: 1 }
        : {
            at: Number(saved?.at) || 0,
            lived: Number(saved?.lived) || 0,
            deaths: Number(saved?.deaths) || 1,
          };
    // a PC turned off mid-stream counts as a death too: forgotten in time;
    // and one kept by a version that counted streams hours long is dropped
    if (now - died.at > FORGET_DEATH_MS || died.lived >= NOT_A_FREEZE_MS) {
      storage?.removeItem(DIED_KEY);
      return undefined;
    }
    return died;
  } catch {
    return undefined;
  }
}

/** Whether a stream at 60 FPS took the app down on this computer */
export function streamDied60(storage = store(), now = Date.now()) {
  return !!readDied60(storage, now);
}

/**
 * Whether a stream held at 30 FPS may go back to 60 by itself: not once 60
 * took the app down again after that
 */
export function streamRaisesBack(storage = store(), now = Date.now()) {
  const died = readDied60(storage, now);
  return !!died && died.deaths < MAX_DEATHS_60;
}

/**
 * How long a stream at 60 FPS has to hold before 60 is trusted again: twice
 * what the one that died lived, within limits
 */
export function trust60After(storage = store(), now = Date.now()) {
  const lived = readDied60(storage, now)?.lived ?? 0;
  return Math.min(TRUST_60_MAX_MS, Math.max(EARLY_DEATH_MS, lived * 2));
}

/** A stream at 60 FPS held on this computer: 60 is trusted again */
export function clearStreamDied60(storage = store()) {
  try {
    storage?.removeItem(DIED_KEY);
  } catch {
    // nothing to take away
  }
}

/** The death as an error report's message: nothing about the person */
export function deathMessage(death: StreamDeath, gpu?: string) {
  return [
    `${death.height ?? "?"}p ${death.fps ?? "?"} died after ${Math.round(death.lived / 1000)} s`,
    death.surface ?? "",
    death.encoder ?? "",
    gpu ? `gpu ${gpu}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Konkord: what the desktop app's log (main.log, lines
 * "<ISO time> <version> <what>") says happened after the stream's last sign
 * of life. undefined without a log (the browser) or with nothing to tell
 * @param log The end of the app's log
 * @param death The stream that died
 */
export function deathCause(log: string, death: StreamDeath) {
  const after = death.at - 5_000;
  let started = false;
  for (const raw of log.split("\n")) {
    const match = /^(\S+) \S+ (.*)$/.exec(raw.trim());
    const at = match ? Date.parse(match[1]) : NaN;
    if (!match || !(at >= after)) continue;
    const what = match[2];
    const gone = /^page gone: (\S+)/.exec(what);
    if (gone) return `cause page ${gone[1]}`;
    if (/^page silent for/.test(what)) return "cause page frozen";
    if (/^windows is ending the session/.test(what))
      return "cause windows shutting down";
    if (/^(window closed|app quitting)/.test(what)) return "cause app closed";
    if (/^app started/.test(what)) started = true;
  }
  // the next start with no goodbye before it: killed or the PC lost power
  return started ? "cause stopped without closing" : undefined;
}

/** The graphics card's name as the browser tells it, shortened */
export function gpuName() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    if (!gl || !info) return undefined;
    const name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "");
    // "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 ...)"
    const inner = /^ANGLE \((.*)\)$/.exec(name)?.[1] ?? name;
    const model = inner.split(",")[1]?.trim() ?? inner;
    return model.replace(/\s*\(0x[0-9a-f]+\)/i, "").slice(0, 60) || undefined;
  } catch {
    return undefined;
  }
}
