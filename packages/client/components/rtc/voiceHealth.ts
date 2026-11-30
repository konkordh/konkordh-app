/**
 * Konkord: when the voice in a call goes bad, a short note to our server, in
 * ranges, like the stream reports (streamHealth.ts). A user heard another user's
 * voice choppy while another user heard it fine, and nothing
 * anywhere said whose side it was. Each note says what this app lost sending
 * (its upload), what it lost receiving (its download), and the worst person
 * it received from against the others: one person bad and the rest fine is
 * that person's upload. Nothing about the person (errorReports.ts).
 */

/** How long each look covers */
export const VOICE_WINDOW_MS = 30_000;
/** At most one note this often, and this many per call */
export const VOICE_REPORT_GAP_MS = 5 * 60_000;
export const VOICE_REPORTS_PER_CALL = 6;
/** Fewer packets than this in a window say nothing about loss (50 a second while talking) */
const MIN_PACKETS = 300;
/** Our voice sent at least this much in a window for its round trip and jitter to be of now */
const FRESH_PACKETS = 100;

/** Counters read from the call at one moment */
export type VoiceCounters = {
  at: number;
  /** our microphone: packets sent, and lost on the way (the server says) */
  sent?: number;
  sentLost?: number;
  /** round trip and jitter of our voice, ms */
  rtt?: number;
  jitter?: number;
  /** round trip of the connection the call is run over, ms: always of now */
  signalRtt?: number;
  /** each person we hear: packets that arrived and that were lost */
  remotes: Record<string, { got: number; lost: number }>;
};

export type VoiceWindow = {
  sendLoss?: number;
  recvLoss?: number;
  /** the person whose voice arrived worst, and everyone else together */
  worstLoss?: number;
  othersLoss?: number;
  rtt?: number;
  jitter?: number;
  people: number;
  /** the voice goes straight between people (directVoice.ts), not via the server */
  direct?: boolean;
};

const share = (lost: number, total: number) =>
  total >= MIN_PACKETS ? Math.min(1, Math.max(0, lost / total)) : undefined;

/**
 * What happened between two reads (counters that went back, a new
 * connection, start over: nothing is said about them)
 */
export function voiceWindow(a: VoiceCounters, b: VoiceCounters): VoiceWindow {
  let sendLoss: number | undefined;
  if (
    a.sent !== undefined &&
    b.sent !== undefined &&
    a.sentLost !== undefined &&
    b.sentLost !== undefined &&
    b.sent >= a.sent &&
    b.sentLost >= a.sentLost
  ) {
    const lost = b.sentLost - a.sentLost;
    sendLoss = share(lost, b.sent - a.sent + lost);
  }

  const people: { got: number; lost: number }[] = [];
  for (const [id, now] of Object.entries(b.remotes)) {
    const before = a.remotes[id];
    if (!before || now.got < before.got || now.lost < before.lost) continue;
    people.push({ got: now.got - before.got, lost: now.lost - before.lost });
  }
  const sum = (list: typeof people) =>
    list.reduce(
      (total, p) => ({ got: total.got + p.got, lost: total.lost + p.lost }),
      { got: 0, lost: 0 },
    );
  const all = sum(people);
  const recvLoss = share(all.lost, all.got + all.lost);
  const measured = people.filter((p) => p.got + p.lost >= MIN_PACKETS);
  let worstLoss: number | undefined, othersLoss: number | undefined;
  if (measured.length >= 2) {
    const worst = measured.reduce((top, p) =>
      p.lost / (p.got + p.lost) > top.lost / (top.got + top.lost) ? p : top,
    );
    worstLoss = share(worst.lost, worst.got + worst.lost);
    const rest = sum(measured.filter((p) => p !== worst));
    othersLoss = share(rest.lost, rest.got + rest.lost);
  }

  // The server's word on our voice (round trip, jitter) is as old as the
  // last packets we sent: muted or silent, the numbers of minutes ago stayed
  // and a quiet call was reported as a bad one
  const fresh =
    a.sent !== undefined &&
    b.sent !== undefined &&
    b.sent - a.sent >= FRESH_PACKETS;

  return {
    sendLoss,
    recvLoss,
    worstLoss,
    othersLoss,
    // (someone muted, or only listening, still has a round trip: the
    // connection's own)
    rtt: fresh ? (b.rtt ?? b.signalRtt) : b.signalRtt,
    jitter: fresh ? b.jitter : undefined,
    people: Object.keys(b.remotes).length,
  };
}

/** Bad enough to be heard: the voice carries a spare copy of each packet */
export function voiceBad(w: VoiceWindow) {
  return (
    (w.sendLoss ?? 0) > 0.05 ||
    (w.recvLoss ?? 0) > 0.05 ||
    (w.worstLoss ?? 0) > 0.08 ||
    (!w.direct && (w.rtt ?? 0) > 300) ||
    (w.jitter ?? 0) > 60
  );
}

const range = (value: number, edges: number[], unit = "") => {
  for (let i = 0; i < edges.length; i++) {
    if (value < edges[i]) return `${i ? edges[i - 1] : 0}-${edges[i]}${unit}`;
  }
  return `${edges[edges.length - 1]}+${unit}`;
};
const pct = (value?: number) =>
  value === undefined
    ? "?"
    : value === 0
      ? "0"
      : range(value * 100, [1, 5, 12, 25], "pct");

/**
 * E.g. "voice send 0 recv 5-12pct worst 12-25pct others 0-1pct ping 100-200ms
 * jitter 30-60ms people 2 server konkord hidden yes"
 */
export function voiceSummary(
  w: VoiceWindow,
  extra: { server?: string; hidden?: boolean; route?: string },
) {
  return [
    `voice send ${pct(w.sendLoss)}`,
    `recv ${pct(w.recvLoss)}`,
    ...(w.worstLoss !== undefined
      ? [`worst ${pct(w.worstLoss)}`, `others ${pct(w.othersLoss)}`]
      : []),
    `ping ${w.rtt === undefined ? "?" : range(w.rtt, [50, 100, 200, 400], "ms")}`,
    `jitter ${w.jitter === undefined ? "?" : range(w.jitter, [10, 30, 60, 120], "ms")}`,
    `people ${w.people >= 5 ? "5+" : w.people}`,
    ...(w.direct ? ["direct yes"] : []),
    `server ${extra.server ?? "?"}`,
    ...(extra.route ? [`route ${extra.route}`] : []),
    // the app hidden (a game in front): the PC busy elsewhere
    `hidden ${extra.hidden ? "yes" : "no"}`,
  ].join(" ");
}

/**
 * Konkord: one per call; says when a window's note should go
 */
export class VoiceReports {
  #last = -Infinity;
  #sent = 0;

  /** @returns whether to send a note about this window */
  shouldSend(w: VoiceWindow, now: number) {
    if (!voiceBad(w)) return false;
    if (this.#sent >= VOICE_REPORTS_PER_CALL) return false;
    if (now - this.#last < VOICE_REPORT_GAP_MS) return false;
    this.#last = now;
    this.#sent++;
    return true;
  }
}
