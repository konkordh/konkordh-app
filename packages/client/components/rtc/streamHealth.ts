/**
 * Konkord: how a stream watched directly arrives, summed up in ranges so the
 * same situation reads the same for everyone (reports are grouped by text)
 */

export const HEALTH_FIRST_MS = 5000;
export const HEALTH_EVERY_MS = 60_000;

export type HealthSample = {
  at: number;
  frames: number;
  freezes: number;
  freezeSeconds: number;
  bufferDelay: number;
  bufferEmitted: number;
  received: number;
  /** video bytes received: little means a still screen, not a bad network */
  bytes: number;
  lost: number;
  height: number;
  rtt?: number;
  /** frames that arrived (before decoding): few = the streamer sent few */
  arrived?: number;
  /** frames that arrived and were thrown away: the viewer can't keep up */
  dropped?: number;
  /** seconds spent decoding */
  decodeTime?: number;
};

/**
 * @param source the direct link, or the receiver of a stream through Stoat's
 * voice server (stoatBackup.ts)
 */
export async function healthSample(source: {
  getStats(): Promise<RTCStatsReport>;
}) {
  const report = await source.getStats();
  const sample: HealthSample = {
    at: performance.now(),
    frames: 0,
    freezes: 0,
    freezeSeconds: 0,
    bufferDelay: 0,
    bufferEmitted: 0,
    received: 0,
    bytes: 0,
    lost: 0,
    height: 0,
  };
  report.forEach((s) => {
    if (s.type === "inbound-rtp" && s.kind === "video") {
      sample.frames = s.framesDecoded ?? 0;
      sample.freezes = s.freezeCount ?? 0;
      sample.freezeSeconds = s.totalFreezesDuration ?? 0;
      sample.bufferDelay = s.jitterBufferDelay ?? 0;
      sample.bufferEmitted = s.jitterBufferEmittedCount ?? 0;
      sample.received = s.packetsReceived ?? 0;
      sample.bytes = s.bytesReceived ?? 0;
      sample.lost = s.packetsLost ?? 0;
      sample.height = s.frameHeight ?? 0;
      sample.arrived = s.framesReceived ?? 0;
      sample.dropped = s.framesDropped ?? 0;
      sample.decodeTime = s.totalDecodeTime ?? 0;
    } else if (
      s.type === "candidate-pair" &&
      s.nominated &&
      s.state === "succeeded" &&
      typeof s.currentRoundTripTime === "number"
    ) {
      sample.rtt = s.currentRoundTripTime * 1000;
    }
  });
  return sample;
}

const range = (value: number, edges: number[], unit = "") => {
  for (let i = 0; i < edges.length; i++) {
    if (value < edges[i]) return `${i ? edges[i - 1] : 0}-${edges[i]}${unit}`;
  }
  return `${edges[edges.length - 1]}+${unit}`;
};

/**
 * The minute between two samples, e.g.
 * "fps 24-40 h720 buffer 100-200ms freezes 0 stopped 0s loss 0pct rtt 50-100ms"
 */
export function healthSummary(a: HealthSample, b: HealthSample) {
  const seconds = (b.at - a.at) / 1000;
  if (seconds < 5 || b.frames < a.frames) return;
  const fps = (b.frames - a.frames) / seconds;
  const emitted = b.bufferEmitted - a.bufferEmitted;
  const buffer =
    emitted > 0 ? ((b.bufferDelay - a.bufferDelay) / emitted) * 1000 : 0;
  const freezes = Math.max(0, b.freezes - a.freezes);
  const stopped = Math.max(0, b.freezeSeconds - a.freezeSeconds);
  const received = b.received - a.received;
  const kbps = (Math.max(0, b.bytes - a.bytes) * 8) / 1000 / seconds;
  const lost = Math.max(0, b.lost - a.lost);
  const loss = received + lost > 0 ? (lost / (received + lost)) * 100 : 0;
  const height = [360, 540, 720, 1080, 1440].reduce((best, h) =>
    Math.abs(h - b.height) < Math.abs(best - b.height) ? h : best,
  );
  // Konkord: whose side a freeze is on: few frames arriving = the streamer
  // (capture or encoder); frames thrown away or slow to decode = the viewer
  const decoded = b.frames - a.frames;
  const side =
    a.arrived === undefined || b.arrived === undefined
      ? []
      : [
          `got ${range(Math.max(0, b.arrived - a.arrived) / seconds, [5, 15, 24, 40])}`,
          `drop ${range(Math.max(0, (b.dropped ?? 0) - (a.dropped ?? 0)), [1, 10, 100])}`,
          `dec ${range(
            decoded > 0
              ? (Math.max(0, (b.decodeTime ?? 0) - (a.decodeTime ?? 0)) *
                  1000) /
                  decoded
              : 0,
            [5, 10, 20, 40],
            "ms",
          )}`,
        ];
  return [
    `fps ${range(fps, [5, 15, 24, 40])}`,
    `h${b.height ? height : 0}`,
    `buffer ${range(buffer, [100, 200, 400, 800], "ms")}`,
    `freezes ${freezes === 0 ? "0" : freezes === 1 ? "1" : freezes < 4 ? "2-3" : "4+"}`,
    `stopped ${stopped === 0 ? "0" : range(stopped, [1, 3, 10])}s`,
    `loss ${loss === 0 ? "0" : range(loss, [1, 5])}pct`,
    `rtt ${b.rtt === undefined ? "?" : range(b.rtt, [50, 100, 200, 400], "ms")}`,
    // Konkord: freezes at a few kbps are a still screen (pictures only when
    // it changes), not the network
    `kbps ${range(kbps, [100, 500, 2000, 6000])}`,
    ...side,
  ].join(" ");
}

/** Konkord: one look (every 2 s) at a stream going out directly */
export type SendTick = {
  fps: number;
  height: number;
  encodeMs?: number;
  bitrate: number;
  /** why the encoder holds quality back: none, cpu, bandwidth, other */
  reason: string;
  hardware?: boolean;
  /** frames the shared encode threw away */
  dropped: number;
  restarts: number;
  /** longest wait between two frames from the capture / out of the encoder, ms */
  captureGap?: number;
  outputGap?: number;
  /** frames per second out of the capture, the rate asked for, their kind */
  captureFps?: number;
  targetFps?: number;
  frames?: string;
  /** Konkord: the most this stream may send, bps (70 % of the upload measured) */
  budget?: number;
  /**
   * viewers told "the stream is full" since the last look: their place taken
   * away (cut) or none free when they asked; how many watched, the places
   * there were and the most the streamer picked
   */
  full?: {
    cut: number;
    asked: number;
    viewers: number;
    places: number;
    picked: number;
  };
};

const GAPS = [50, 100, 250, 500, 1000, 3000];

/**
 * Konkord: a minute of a stream going out, the streamer's side of the
 * viewers' summaries, e.g.
 * "send fps 24-40 low 5-15 h1440 enc 5-10ms hw yes limit none drop 0 restarts 0 kbps 2000-6000"
 * ("low" is the worst 2 seconds; "limit" the reasons seen)
 */
export function sendSummary(ticks: SendTick[]) {
  if (ticks.length < 5) return;
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
  const fps = ticks.map((tick) => tick.fps);
  const encode = ticks.flatMap((tick) =>
    tick.encodeMs === undefined ? [] : [tick.encodeMs],
  );
  const hardware = ticks.find((tick) => tick.hardware !== undefined)?.hardware;
  const reasons = [...new Set(ticks.map((tick) => tick.reason))]
    .filter((reason) => reason !== "none")
    .sort();
  const last = ticks[ticks.length - 1].height;
  const height = [360, 540, 720, 1080, 1440].reduce((best, h) =>
    Math.abs(h - last) < Math.abs(best - last) ? h : best,
  );
  const sum = (pick: (tick: SendTick) => number) =>
    ticks.reduce((total, tick) => total + pick(tick), 0);
  const full = ticks.flatMap((tick) => (tick.full ? [tick.full] : []));
  return [
    `send fps ${range(average(fps), [5, 15, 24, 40])}`,
    `low ${range(Math.min(...fps), [5, 15, 24, 40])}`,
    `h${height}`,
    `enc ${encode.length ? range(Math.max(...encode), [5, 10, 20, 40], "ms") : "?"}`,
    `hw ${hardware === undefined ? "?" : hardware ? "yes" : "no"}`,
    `limit ${reasons.length ? reasons.join("+") : "none"}`,
    `drop ${range(
      sum((tick) => tick.dropped),
      [1, 10, 100],
    )}`,
    `restarts ${sum((tick) => tick.restarts)}`,
    `kbps ${range(average(ticks.map((tick) => tick.bitrate)) / 1000, [100, 500, 2000, 6000])}`,
    // Konkord: the streamer's upload budget, to tell a small picture
    // from a weak upload after the stream (here: the
    // report is cut at 200 characters)
    ...(ticks.some((tick) => tick.budget !== undefined)
      ? [
          `budget ${range(Math.min(...ticks.flatMap((tick) => (tick.budget === undefined ? [] : [tick.budget]))) / 1e6, [2, 5, 10, 20, 50], "Mbps")}`,
        ]
      : []),
    // the longest the picture stood still at the source: at the capture (a
    // still screen too) and out of the encoder
    ...(ticks.some((tick) => tick.captureGap !== undefined)
      ? [
          `cap ${range(Math.max(...ticks.map((tick) => tick.captureGap ?? 0)), GAPS, "ms")}`,
          `out ${range(Math.max(...ticks.map((tick) => tick.outputGap ?? 0)), GAPS, "ms")}`,
          `stalls ${ticks.filter((tick) => (tick.outputGap ?? 0) >= 250).length}`,
        ]
      : []),
    // whose side a low frame rate is on: what was asked for, what the capture
    // gave (before the encoder) and the frames' kind (BGRA: copied in memory,
    // the capture off the graphics card)
    ...(ticks.some((tick) => tick.captureFps !== undefined)
      ? [
          `want ${ticks[ticks.length - 1].targetFps ?? "?"}`,
          `got ${range(average(ticks.flatMap((tick) => (tick.captureFps === undefined ? [] : [tick.captureFps]))), [5, 15, 24, 40])}`,
          `src ${(ticks[ticks.length - 1].frames || "?").replace(/^\d+x/, "")}`,
        ]
      : []),
    // "Live cheia" seen by someone: fewer places than picked is the computer
    // or the upload taking them away, the same number is the streamer's limit
    ...(full.length
      ? [
          `full cut ${sum((tick) => tick.full?.cut ?? 0)} asked ${sum((tick) => tick.full?.asked ?? 0)}`,
          `viewers ${Math.max(...full.map((told) => told.viewers))}`,
          `places ${Math.min(...full.map((told) => told.places))}`,
          `picked ${full[full.length - 1].picked}`,
        ]
      : []),
  ].join(" ");
}

/** Konkord: what a viewer's decoder did so far (see decoderCap) */
export type DecodeReading = {
  at: number;
  /** frames that arrived, decoded, thrown away; seconds spent decoding */
  arrived: number;
  decoded: number;
  dropped: number;
  decodeTime: number;
  height: number;
  /** packets that arrived and that were lost on the way, when known */
  packets?: number;
  lost?: number;
};

/** Below this share of frames thrown away the decoder is keeping up */
const DECODER_DROPPED = 0.1;
/**
 * More packets lost than this and the frames thrown away are the link's
 * (a card's decoder counts the time a frame waits in line as decoding, so
 * "slow" alone doesn't tell a weak computer from a lossy link)
 */
const DECODER_LINK_LOSS = 0.01;
/** Decoding a frame takes this share of the time between frames, or more */
const DECODER_BUSY = 0.8;

/**
 * Konkord: a viewer whose computer can't decode the picture as fast as it
 * comes (an old processor decoding 1440p60 without help from the graphics
 * card) throws frames away: the picture stutters however good the link. It
 * asks for a smaller picture instead (1080, then 720; never below 720).
 * Both must hold between the two readings: many frames thrown away (not a
 * slow streamer: those frames never arrive) and decoding as slow as the
 * frames come (not a lossy link: the decoder would be idle).
 * @returns the height to ask for at most, or undefined
 */
export function decoderCap(a: DecodeReading, b: DecodeReading) {
  const seconds = (b.at - a.at) / 1000;
  const arrived = b.arrived - a.arrived;
  const decoded = b.decoded - a.decoded;
  if (seconds <= 0 || arrived < 20 || decoded <= 0) return;
  const lost = Math.max(0, (b.lost ?? 0) - (a.lost ?? 0));
  const packets = Math.max(0, (b.packets ?? 0) - (a.packets ?? 0));
  if (lost > (packets + lost) * DECODER_LINK_LOSS) return;
  // (frames that came and weren't decoded count as thrown away: for the
  // first half minute the browser keeps them in line instead, the picture
  // falling further and further behind, and throws them all away at once)
  const dropped = Math.max(0, b.dropped - a.dropped, arrived - decoded);
  const decodeMs = (Math.max(0, b.decodeTime - a.decodeTime) * 1000) / decoded;
  const betweenMs = (seconds * 1000) / arrived;
  if (
    dropped / arrived < DECODER_DROPPED ||
    decodeMs < betweenMs * DECODER_BUSY
  )
    return;
  return b.height > 1080 ? 1080 : b.height > 720 ? 720 : undefined;
}

/**
 * Konkord (a 1440p stream stayed at 1080 for him, for good):
 * a computer busy for a moment (a game loading, a window dragged) asked for
 * less and never asked for the full size again. The full size is tried again
 * after this long; failing again soon after, twice as long each time
 */
export const DECODE_CAP_RETRY_MS = 2 * 60_000;
const DECODE_CAP_RETRY_MAX_MS = 16 * 60_000;
/** capped again within this long after trying the full size: it failed again */
const DECODE_CAP_PROVED_MS = 60_000;

/**
 * Konkord: how long a new cap on our decoder lasts before the full size is
 * tried again
 * @param lastWait the last cap's wait (none: the first cap)
 * @param liftedAt when the last cap was lifted
 */
export function decodeCapWait(
  lastWait: number | undefined,
  liftedAt: number | undefined,
  now: number,
) {
  if (
    lastWait === undefined ||
    liftedAt === undefined ||
    now - liftedAt >= DECODE_CAP_PROVED_MS
  )
    return DECODE_CAP_RETRY_MS;
  return Math.min(lastWait * 2, DECODE_CAP_RETRY_MAX_MS);
}

/** A decoder behind decodes less than this share of what came, each second */
const DECODER_BEHIND = 0.95;

/**
 * Konkord: decoderCap over a row of readings (one a second, oldest first).
 * Frames kept in line (none counted as thrown away yet) only count when the
 * decoder fell behind in every second of the row: half a second stopped (a
 * window dragged, the card busy) puts as many frames in line and is caught
 * up with right after. Asking for less costs the streamer an encode when
 * others watch it bigger, and lasts a while (see decodeCapWait).
 */
export function decoderCapOver(readings: DecodeReading[]) {
  if (readings.length < 2) return;
  const first = readings[0];
  const last = readings[readings.length - 1];
  const cap = decoderCap(first, last);
  if (!cap) return;
  const arrived = last.arrived - first.arrived;
  if (Math.max(0, last.dropped - first.dropped) >= arrived * DECODER_DROPPED)
    return cap;
  for (let i = 1; i < readings.length; i++) {
    const came = readings[i].arrived - readings[i - 1].arrived;
    const done = readings[i].decoded - readings[i - 1].decoded;
    if (done >= came * DECODER_BEHIND) return;
  }
  return cap;
}

/**
 * Konkord: a direct link connected but no picture showed in time: what did
 * arrive, in ranges, e.g.
 * "rx 50-500kB frames 0 decoded 0 keys 0 loss 1-5pct pli 1-3 nack 20+ rtt 50-100ms"
 * (nothing at all: the streamer sent nothing; frames but no keys: the first
 * key frame got lost; keys but nothing decoded: the decoder)
 */
/**
 * Konkord: the picture's data arrives and none of it decodes: what the stream
 * is made of is the trouble, not the link
 */
export async function arrivesUndecoded(pc: RTCPeerConnection) {
  let decodable = true;
  (await pc.getStats()).forEach((stat) => {
    if (stat.type === "inbound-rtp" && stat.kind === "video")
      decodable =
        (stat.bytesReceived ?? 0) < UNDECODED_BYTES ||
        (stat.framesDecoded ?? 0) > 0;
  });
  return !decodable;
}
/** What arrives before "none of it decodes" means anything (bytes) */
const UNDECODED_BYTES = 100_000;

export async function stuckSummary(pc: RTCPeerConnection) {
  const report = await pc.getStats();
  let video: Record<string, number> | undefined;
  let rtt: number | undefined;
  report.forEach((stat) => {
    if (stat.type === "inbound-rtp" && stat.kind === "video") video = stat;
    if (
      stat.type === "candidate-pair" &&
      stat.nominated &&
      stat.state === "succeeded" &&
      typeof stat.currentRoundTripTime === "number"
    )
      rtt = stat.currentRoundTripTime * 1000;
  });
  if (!video) return "no video yet";
  // some but under the first step: "1-4", not "0-4"
  const count = (n: number | undefined, steps: number[]) =>
    !n ? "0" : range(n, steps).replace(/^0-/, "1-");
  const received = video.packetsReceived ?? 0;
  const lost = Math.max(0, video.packetsLost ?? 0);
  const loss = received + lost > 0 ? (lost / (received + lost)) * 100 : 0;
  return [
    `rx ${count((video.bytesReceived ?? 0) / 1024, [50, 500, 2000])}kB`,
    `frames ${count(video.framesReceived, [5, 30])}`,
    `decoded ${count(video.framesDecoded, [5])}`,
    `keys ${count(video.keyFramesDecoded, [2])}`,
    `loss ${loss === 0 ? "0" : range(loss, [1, 5])}pct`,
    `pli ${count(video.pliCount, [4])}`,
    `nack ${count(video.nackCount, [20])}`,
    `rtt ${rtt === undefined ? "?" : range(rtt, [50, 100, 200, 400], "ms")}`,
  ].join(" ");
}
