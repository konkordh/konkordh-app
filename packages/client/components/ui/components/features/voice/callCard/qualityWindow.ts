/**
 * Konkord: the call's ping and loss over the last seconds, not one sample.
 *
 * A user saw the ping and the loss jump around. Each 2 s sample
 * was read on its own: one round trip (noisy), and the loss over ~100
 * packets, so each lost packet read as 1 % and a normal connection's
 * occasional loss went 0 → 4 → 0 %. Now: the typical ping (median) and its
 * range over 10 s, and the loss only once enough packets went by.
 */

/**
 * Konkord: how many of the call's 4 signal bars light up (0: connection lost).
 *
 * From our own numbers (10 s of ping and voice loss) whenever there are any.
 * The voice server's estimate (LiveKit's connection quality) only counts
 * before there are numbers, or when it says the connection is lost: it also
 * scores the video sent, so a stream held back by a busy PC read "Conexão
 * ruim" with 4 ms and nothing lost. The voice carries a spare copy of
 * each packet (RED), so a few percent lost isn't heard: poor is a fifth of
 * the voice lost or half a second of delay.
 */
export function qualityBars(
  q:
    | {
        ping?: number;
        loss?: number;
        server?: "excellent" | "good" | "poor" | "lost" | "unknown";
      }
    | undefined,
) {
  if (!q) return 0;
  if (q.server === "lost") return 0;
  if (q.ping === undefined && q.loss === undefined)
    return q.server === "good" ? 3 : q.server === "poor" ? 1 : 4;
  const loss = q.loss ?? 0;
  const ping = q.ping ?? 0;
  if (loss > 0.12 || ping > 400) return 1;
  if (loss > 0.05 || ping > 200) return 2;
  if (loss > 0.02 || ping > 100) return 3;
  return 4;
}

/** How far back the numbers look */
export const WINDOW_MS = 10_000;
/** Fewer packets than this say nothing about loss (50 per second of voice) */
export const MIN_PACKETS = 150;

/**
 * Without a loss number for this long, there is no voice to measure it on
 * (a silent call sends next to nothing): the panel says so instead of
 * "medindo…" for ever. Longer than the window, so a call that just began
 * still reads "medindo…" while its first 10 s go by
 */
export const QUIET_AFTER_MS = WINDOW_MS + 4_000;

/**
 * Whether the loss can't be measured because nobody is talking
 * @param loss the window's loss now
 * @param at now
 * @param since when the measuring began, or when there last was a number
 */
export function lossQuiet(loss: number | undefined, at: number, since: number) {
  return loss === undefined && at - since >= QUIET_AFTER_MS;
}

export type QualitySample = {
  at: number;
  /** round trip in ms, when measured */
  rtt?: number;
  /** packets lost so far (counter) */
  lost?: number;
  /** packets sent or expected so far (counter) */
  total?: number;
  /** what the counters belong to: a change starts them over */
  key?: string;
};

export class QualityWindow {
  #samples: QualitySample[] = [];

  add(sample: QualitySample) {
    // compared with the last one that had counters (one read that failed
    // in between doesn't hide a reset)
    const last =
      this.#samples.findLast((s) => s.total !== undefined) ??
      this.#samples[this.#samples.length - 1];
    // other tracks, or counters that went back (a new connection): start over
    if (
      last &&
      (last.key !== sample.key ||
        (sample.total !== undefined &&
          last.total !== undefined &&
          sample.total < last.total) ||
        (sample.lost !== undefined &&
          last.lost !== undefined &&
          sample.lost < last.lost))
    )
      this.#samples = [];
    this.#samples.push(sample);
    // keep one sample older than the window, as the starting point
    while (
      this.#samples.length > 2 &&
      sample.at - this.#samples[1].at >= WINDOW_MS
    )
      this.#samples.shift();
  }

  /** Lost share (0 to 1) over the window, when enough packets went by */
  loss(): number | undefined {
    const counted = this.#samples.filter(
      (s) => s.lost !== undefined && s.total !== undefined,
    );
    if (counted.length < 2) return undefined;
    const first = counted[0];
    const last = counted[counted.length - 1];
    const total = last.total! - first.total!;
    if (total < MIN_PACKETS) return undefined;
    return Math.min(1, Math.max(0, (last.lost! - first.lost!) / total));
  }

  #rtts() {
    const latest = this.#samples[this.#samples.length - 1]?.at ?? 0;
    return this.#samples
      .filter((s) => s.rtt !== undefined && latest - s.at < WINDOW_MS)
      .map((s) => s.rtt!)
      .sort((a, b) => a - b);
  }

  /** The typical round trip (median) over the window */
  ping(): number | undefined {
    const rtts = this.#rtts();
    if (!rtts.length) return undefined;
    const middle = Math.floor(rtts.length / 2);
    return rtts.length % 2
      ? rtts[middle]
      : (rtts[middle - 1] + rtts[middle]) / 2;
  }

  /** Lowest and highest round trip over the window */
  pingRange(): [number, number] | undefined {
    const rtts = this.#rtts();
    return rtts.length ? [rtts[0], rtts[rtts.length - 1]] : undefined;
  }
}

/** The ping varies this much or more: say its range */
export const PING_SPREAD_MS = 40;

/** "54 ms" or "54 ms (48–130)" */
export function pingText(ping: number, range?: [number, number]) {
  const text = `${Math.round(ping)} ms`;
  if (!range || range[1] - range[0] < PING_SPREAD_MS) return text;
  return `${text} (${Math.round(range[0])}–${Math.round(range[1])})`;
}

/** How far back the connection panel's chart goes */
export const HISTORY_MS = 5 * 60_000;

export type HistoryPoint = {
  at: number;
  /** that moment's round trip, ms */
  ping?: number;
  /** loss over the 10 s up to that moment, 0..1 */
  loss?: number;
};

/** Adds a point and drops those older than the chart shows */
export function pushHistory(list: HistoryPoint[], point: HistoryPoint) {
  list.push(point);
  while (list.length && point.at - list[0].at > HISTORY_MS) list.shift();
}

export type ConnectionRoute = {
  /** "host" (same network), "srflx"/"prflx" (through the router), "relay" */
  candidateType?: string;
  /** "udp" or "tcp" */
  protocol?: string;
  /** the relay's own protocol when relayed: "udp", "tcp", "tls" */
  relayProtocol?: string;
  rtt?: number;
};

type StatsLike = Pick<RTCStatsReport, "get" | "forEach">;

/**
 * The connection in use: the pair the browser itself says it picked
 * (transport.selectedCandidatePairId), else the last nominated one that
 * works (after a network change an old pair could stay "succeeded")
 */
export function selectedRoute(report?: StatsLike): ConnectionRoute | undefined {
  if (!report) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pair: any;
  report.forEach((entry) => {
    if (entry.type === "transport" && entry.selectedCandidatePairId)
      pair ??= report.get(entry.selectedCandidatePairId);
  });
  if (!pair)
    report.forEach((entry) => {
      if (
        entry.type === "candidate-pair" &&
        entry.nominated &&
        entry.state === "succeeded"
      )
        pair = entry;
    });
  if (!pair) return;
  const local = pair.localCandidateId
    ? report.get(pair.localCandidateId)
    : undefined;
  return {
    candidateType: local?.candidateType,
    protocol: local?.protocol,
    relayProtocol: local?.relayProtocol,
    rtt:
      typeof pair.currentRoundTripTime === "number"
        ? pair.currentRoundTripTime * 1000
        : undefined,
  };
}

/** The way the call travels, in words */
export function routeText(route?: ConnectionRoute) {
  if (!route?.protocol) return undefined;
  if (route.candidateType === "relay")
    return `Por um intermediário (${(route.relayProtocol ?? route.protocol).toUpperCase()}): a rede não deixou ir direto`;
  if (route.protocol === "tcp")
    return "TCP: a rede bloqueia UDP, a voz pode atrasar em perdas";
  return "UDP direto (o melhor caminho)";
}

/**
 * The chart's line: one point per sample, the time across, the ping up
 * (the top is the highest ping shown, at least 100 ms)
 */
export function pingPath(
  points: HistoryPoint[],
  width: number,
  height: number,
  now: number,
) {
  // some room above the highest ping (the line stayed on the scale's
  // label), rounded to 50 ms so the scale reads easily
  const highest = Math.max(
    0,
    ...points.map((p) => p.ping ?? 0).filter(Number.isFinite),
  );
  const top = Math.max(100, Math.ceil((highest * 1.25) / 50) * 50);
  let d = "";
  let open = false;
  for (const p of points) {
    if (p.ping === undefined) {
      open = false;
      continue;
    }
    const x = width - ((now - p.at) / HISTORY_MS) * width;
    const y = height - (p.ping / top) * height;
    d += `${open ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    open = true;
  }
  return { d, top };
}
