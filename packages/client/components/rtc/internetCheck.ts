/**
 * Konkord: what an internet means for
 * a stream, in people, and a short check of this one (the upload, as the
 * stream measures it, and the delay at rest and while sending).
 */
import { STREAM_VIEWERS_MAX } from "../state/stores/Voice";

import { konkordVoice } from "./konkordVoice";
import { measureNat, natLabel } from "./natGuess";
import { type NetworkResult, testNetwork } from "./networkTest";
import { HIGH_SHARE, STREAM_BITRATES } from "./streamBitrates";
import { UPLOAD_SHARE, measureUpload, saveUpload } from "./uploadSpeed";

export type Format = { height: number; fps: number };

/** The ways a stream is shown on the page, best first */
export const FORMATS: (Format & { name: string })[] = [
  { height: 1080, fps: 60, name: "Full HD 60" },
  { height: 1080, fps: 30, name: "Full HD 30" },
  { height: 720, fps: 30, name: "HD 30" },
];

/**
 * How many people watch this format directly on this upload (bits a second):
 * the stream uses at most UPLOAD_SHARE of it, each person costs the table's
 * bitrate in High, never over the most a stream takes
 */
export function viewersFor(uploadBps: number, format: Format) {
  const each =
    (STREAM_BITRATES[`${format.height}-${format.fps}`] ?? Infinity) *
    HIGH_SHARE;
  return Math.max(
    0,
    Math.min(STREAM_VIEWERS_MAX, Math.floor((uploadBps * UPLOAD_SHARE) / each)),
  );
}

/** Usual internets in Brazil, by what they send (bits a second) */
export const EXAMPLES = [
  { name: "Fibra 500 Mega", upload: 250_000_000 },
  { name: "Fibra 100 Mega", upload: 50_000_000 },
  { name: "Cabo 100 Mega", upload: 10_000_000 },
  { name: "Celular 4G", upload: 5_000_000 },
  { name: "Rádio ou ADSL 10 Mega", upload: 1_000_000 },
];

/** The middle of some delays, in ms (undefined: none) */
export function middle(samples: number[]) {
  if (!samples.length) return;
  const sorted = [...samples].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/**
 * How much the delay swings from one reading to the next, in ms (the middle
 * of the differences; undefined: too few)
 */
export function swing(samples: number[]) {
  if (samples.length < 3) return;
  return middle(samples.slice(1).map((ms, i) => Math.abs(ms - samples[i])));
}

/** The delay in words: what it means for talking and playing */
export function delayWord(ms: number) {
  if (ms < 40) return "ótimo";
  if (ms < 80) return "bom";
  if (ms < 150) return "um pouco alto";
  return "alto";
}

/** A short wait (the test spaces its readings) */
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * One delay reading, in ms: a tiny file from our site, never from a cache
 * (the query keeps the app's offline copy out of it too)
 */
export async function pingOnce(n: number) {
  const started = performance.now();
  try {
    const response = await fetch(`/manifest.webmanifest?ping=${n}`, {
      cache: "no-store",
    });
    await response.arrayBuffer();
    return response.ok ? performance.now() - started : undefined;
  } catch {
    return undefined;
  }
}

/** Readings every `everyMs` until stop() (the first one, opening, left out) */
export function pingWhile(everyMs: number, ping = pingOnce) {
  const samples: number[] = [];
  let going = true;
  let n = 0;
  const done = (async () => {
    while (going) {
      const ms = await ping(n++);
      if (ms !== undefined && n > 1) samples.push(ms);
      await wait(everyMs);
    }
  })();
  return {
    samples,
    stop: async () => {
      going = false;
      await done;
      return samples;
    },
  };
}

export type Checked = {
  /** bits a second (undefined: couldn't measure) */
  upload?: number;
  /** delay at rest and while sending, in ms */
  rest?: number;
  busy?: number;
  /** how much the delay swings at rest, in ms */
  swing?: number;
  direct?: NetworkResult;
  /** a closed network's NAT: easy, block or random */
  nat?: string;
};

/**
 * Konkord: the check of this internet (about 10 s, a few MB): the delay at
 * rest and while sending, the upload (kept for the next stream) and whether
 * direct links work. `onStep` says what is being measured
 */
export async function checkInternet(
  onStep: (step: string) => void,
): Promise<Checked> {
  onStep("Medindo o atraso…");
  const direct = testNetwork().catch(() => undefined);
  const nat = measureNat().catch(() => undefined);
  const resting = pingWhile(200);
  await new Promise((done) => setTimeout(done, 2500));
  const rest = await resting.stop();

  onStep("Medindo o envio…");
  const busy = pingWhile(200);
  const gateway = konkordVoice.url;
  const upload = gateway
    ? await measureUpload(gateway).catch(() => undefined)
    : undefined;
  const sending = await busy.stop();
  if (upload !== undefined) saveUpload(upload);

  onStep("Testando a ligação direta…");
  const network = await direct;
  if (network) void konkordVoice.reportNetwork(network.verdict);
  return {
    upload,
    rest: middle(rest),
    busy: middle(sending),
    swing: swing(rest),
    direct: network,
    nat: natLabel(await nat),
  };
}

/**
 * Konkord:
 * the check before buying VIP, a few seconds: only whether this internet
 * lets direct links in (no upload: the stream fits itself to it)
 */
export async function checkDirect(
  onStep: (step: string) => void,
): Promise<Pick<Checked, "direct" | "nat">> {
  onStep("Testando a ligação direta…");
  const [direct, nat] = await Promise.all([
    testNetwork().catch(() => undefined),
    measureNat().catch(() => undefined),
  ]);
  if (direct) void konkordVoice.reportNetwork(direct.verdict);
  return { direct, nat: natLabel(nat) };
}

/**
 * Konkord (no relay server): VIP streams go straight from this computer to each
 * friend, so it is sold only where direct links reach other closed networks
 */
export function vipFit(checked: Pick<Checked, "direct" | "nat">): {
  ok: boolean;
  why: string;
} {
  const { direct, nat } = checked;
  if (!direct)
    return {
      ok: false,
      why: "Não deu para testar agora (VPN, rede de empresa ou internet instável atrapalham). Tente de novo ou em outra rede.",
    };
  if (direct.verdict === "blocked")
    return {
      ok: false,
      why: "O teste da ligação direta não respondeu. Desligue VPN ou bloqueador de WebRTC (ou use o app de PC) e teste de novo.",
    };
  if (direct.verdict === "limited" && nat !== "easy")
    return {
      ok: false,
      why: "Sua internet não deixa a live ir direto para os amigos (a operadora fecha a ligação de fora). O VIP não funcionaria bem aqui, então a compra fica fechada para esta internet.",
    };
  return {
    ok: true,
    why: "Sua internet faz ligação direta: a live do VIP chega direto aos amigos.",
  };
}
