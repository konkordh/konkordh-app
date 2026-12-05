/**
 * Konkord: how fast the streamer's internet sends, so a stream never fills it.
 * A full upload makes the
 * router queue everything behind the stream: the game's ping goes up (from
 * 7 to 200 ms in one report) and the stream itself stutters. Stream guides
 * say to use 50 to 80 % of the measured upload: the stream uses up to 70 %.
 *
 * Measured once when a stream is about to start (while the screen is being
 * picked, before anything is sent), by sending some data to our voice server,
 * which throws it away (incoming traffic, free for the server). Kept for an
 * hour on this computer: the next streams start with it.
 */

/** The share of the measured upload a stream may use */
export const UPLOAD_SHARE = 0.7;
/** A measure is good for this long (the network may change: laptop, phone) */
const KEEP_MS = 60 * 60_000;
const KEY = "konkord.uploadSpeed";
/** Below or above this a measure is a mistake, not an internet */
const MIN_BPS = 300_000;
const MAX_BPS = 5_000_000_000;
/** The first send, small: how big the real one must be */
const PROBE_BYTES = 512 * 1024;
/** The real send lasts about this long at the probe's speed... */
const TARGET_MS = 2500;
/** ...between these sizes (the server takes 48 MB at most) */
const MIN_BYTES = 512 * 1024;
const MAX_BYTES = 40 * 1024 * 1024;
/**
 * A probe this slow is the measure
 */
const PROBE_ENOUGH_MS = 1500;
/** A measure that failed isn't tried again for this long */
const FAILED_WAIT_MS = 10 * 60_000;
/**
 * A send shorter than this measured the connection's start more than the
 * internet: a bigger one follows, up to MAX_SENDS
 */
const LONG_ENOUGH_MS = 1000;
const MAX_SENDS = 3;
/** The part of a send measured: from this share on (the start fills buffers) */
const SKIP_SHARE = 0.2;

type Store = Pick<Storage, "getItem" | "setItem">;

function store(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** The measured upload, in bits per second, if measured in the last hour */
export function savedUpload(
  now = Date.now(),
  storage = store(),
): number | undefined {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as {
      bps?: unknown;
      at?: unknown;
    } | null;
    if (
      !raw ||
      typeof raw.bps !== "number" ||
      typeof raw.at !== "number" ||
      !Number.isFinite(raw.bps) ||
      raw.at > now ||
      now - raw.at > KEEP_MS
    )
      return;
    return Math.min(MAX_BPS, Math.max(MIN_BPS, raw.bps));
  } catch {
    return undefined;
  }
}

export function saveUpload(bps: number, now = Date.now(), storage = store()) {
  try {
    storage?.setItem(KEY, JSON.stringify({ bps: Math.round(bps), at: now }));
  } catch {
    // no storage: measured again next stream
  }
}

/** What a stream may send, in bits per second, from the measured upload */
export function uploadBudget(bps: number | undefined) {
  return bps === undefined ? undefined : bps * UPLOAD_SHARE;
}

/** How big the real send is, from the probe's speed (bits per second) */
export function sendSize(probeBps: number) {
  const bytes = ((probeBps / 8) * TARGET_MS) / 1000;
  return Math.round(Math.min(MAX_BYTES, Math.max(MIN_BYTES, bytes)));
}

/**
 * The speed of a send, in bits per second: from the moment it passed
 * SKIP_SHARE of its bytes to its end (the start only fills buffers), or the
 * whole of it when that moment wasn't seen. Undefined when it makes no sense
 */
export function sendSpeed(sent: {
  bytes: number;
  startedAt: number;
  endedAt: number;
  mark?: { at: number; bytes: number };
}) {
  const from =
    sent.mark && sent.mark.bytes < sent.bytes && sent.mark.at < sent.endedAt
      ? sent.mark
      : { at: sent.startedAt, bytes: 0 };
  const ms = sent.endedAt - from.at;
  if (!(ms > 0)) return;
  const bps = ((sent.bytes - from.bytes) * 8 * 1000) / ms;
  return bps >= MIN_BPS && bps <= MAX_BPS ? bps : undefined;
}

/** Sends this many bytes to the url; resolves with how it went */
export type Sender = (
  url: string,
  bytes: number,
) => Promise<
  | {
      bytes: number;
      startedAt: number;
      endedAt: number;
      mark?: { at: number; bytes: number };
    }
  | undefined
>;

/** The browser's send, timed by its upload progress */
const xhrSend: Sender = (url, bytes) =>
  new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const startedAt = performance.now();
    let mark: { at: number; bytes: number } | undefined;
    xhr.upload.onprogress = (event) => {
      if (!mark && event.loaded >= bytes * SKIP_SHARE)
        mark = { at: performance.now(), bytes: event.loaded };
    };
    // ended at the server's answer: all of it got there (the browser's own
    // "sent" comes early, its buffers: 347 Mbps on a 300 Mbps upload)
    xhr.onload = () =>
      resolve(
        xhr.status === 200
          ? {
              bytes,
              startedAt,
              endedAt: performance.now(),
              mark,
            }
          : undefined,
      );
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => resolve(undefined);
    xhr.timeout = 15_000;
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    // (zeros: nothing in the way compresses an upload)
    xhr.send(new Uint8Array(bytes));
  });

/**
 * Measures the upload against our voice server (its /upload-test): a small
 * probe, then a send of about 2.5 s at the speed seen so far, bigger again
 * while a send ends too fast (a fast internet). Bits per second, or undefined
 */
export async function measureUpload(gateway: string, send = xhrSend) {
  const url = `${gateway}/upload-test`;
  const probe = await send(url, PROBE_BYTES);
  const probeBps = probe && sendSpeed(probe);
  if (!probeBps) return;
  if (probe.endedAt - probe.startedAt >= PROBE_ENOUGH_MS) return probeBps;
  let best: number | undefined;
  let speed = probeBps;
  for (let i = 0; i < MAX_SENDS; i++) {
    const bytes = sendSize(speed);
    const sent = await send(url, bytes);
    const bps = sent && sendSpeed(sent);
    if (!sent || !bps) break;
    // (the last, biggest send: a short one's numbers swing)
    best = bps;
    speed = bps;
    if (sent.endedAt - sent.startedAt >= LONG_ENOUGH_MS || bytes >= MAX_BYTES)
      break;
  }
  return best;
}

let measuring: Promise<number | undefined> | undefined;
let failedAt = -Infinity;

/**
 * The upload, measured now unless known from the last hour (one measure at a
 * time). Resolves undefined when it can't be measured: no limit then
 */
export function knownUpload(gateway: string | undefined, now = Date.now()) {
  const saved = savedUpload(now);
  if (saved !== undefined || !gateway || now - failedAt < FAILED_WAIT_MS)
    return Promise.resolve(saved);
  measuring ??= measureUpload(gateway)
    .then((bps) => {
      if (bps === undefined) failedAt = Date.now();
      if (bps !== undefined) saveUpload(bps);
      if (bps !== undefined)
        console.info(
          `[konkord] upload measured: ${(bps / 1e6).toFixed(1)} Mbps (a stream uses up to ${Math.round(UPLOAD_SHARE * 100)} %)`,
        );
      return bps;
    })
    .catch(() => undefined)
    .finally(() => (measuring = undefined));
  return measuring;
}
