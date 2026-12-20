import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { createFlipGuard } from "./flipGuard";

import { createResizeObserver } from "@solid-primitives/resize-observer";

import { LocalVideoTrack, RemoteVideoTrack, Track } from "livekit-client";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useVoice } from "@revolt/rtc";
import {
  captureFps,
  directReceiverStats,
  senderEncoder,
} from "@revolt/rtc/directStream";
import type { StreamInfo } from "@revolt/rtc/state";
import { BACKUP_FPS } from "@revolt/rtc/stoatBackup";
import { cardBusy } from "@revolt/rtc/streamInfo";
import { useState } from "@revolt/state";

/**
 * Konkord: whether the stream stats overlay is shown (shared by all tiles)
 */
const [statsVisible, setStatsVisible] = createSignal(false);
export { setStatsVisible, statsVisible };

const POLL_MS = 1000;

const LIMITS: Record<string, string> = {
  cpu: "processador",
  bandwidth: "internet",
  other: "outro",
};

const QUALITY_NAMES: Record<string, string> = {
  low: "720p 30",
  high: "1080p 30",
  hd60: "1080p 60",
  ultra: "1440p 60",
  low60: "720p 60",
  ultra30: "1440p 30",
  text: "texto 5 FPS",
};

/**
 * Konkord: processor / memory of the desktop app (undefined in the browser)
 */
type AppMetrics = {
  byType: Record<string, { cpu: number; memoryMb: number }>;
  cores: number;
  memoryUsedPercent: number;
};

const nativeMetrics = () =>
  (window as { native?: { metrics?: () => Promise<AppMetrics> } }).native
    ?.metrics;

/**
 * Konkord: where the encoding runs, from the browser's encoder report
 */
const encoderName = (hardware?: boolean) =>
  hardware === undefined
    ? "?"
    : hardware
      ? "placa de vídeo"
      : "processador (mais pesado)";

const rate = (bitsPerSecond: number) =>
  bitsPerSecond >= 1_000_000
    ? `${(bitsPerSecond / 1_000_000).toFixed(1)} Mbps`
    : `${Math.round(bitsPerSecond / 1000)} kbps`;

const resolution = (height: number) => (height ? `${height}p` : "?");

/**
 * Konkord: under this capture rate the screen is just still (a document, a
 * menu): the capture only delivers a frame when something changes
 */
const STILL_FPS = 5;

type Level = "good" | "fair" | "bad";

const LEVEL_TEXT: Record<Level, string> = {
  good: "Imagem boa",
  fair: "Imagem instável",
  bad: "Imagem travando",
};

/**
 * Konkord: tiles narrower than this get a one line summary (the full panel
 * would cover the whole picture)
 */
const COMPACT_WIDTH = 480;

const LEVEL_COLOUR: Record<Level, string> = {
  good: "#4caf50",
  fair: "#ffc107",
  bad: "#f44336",
};

/**
 * Konkord: how smooth a stream is, from the frames per second reaching the
 * screen against the chosen rate and the data lost on the way
 */
export function level(
  fps: number,
  target: number | undefined,
  loss: number,
): Level {
  const ratio = target ? fps / target : 1;
  if (ratio < 0.5 || loss > 0.05) return "bad";
  if (ratio < 0.85 || loss > 0.02) return "fair";
  return "good";
}

/**
 * Konkord: the source delivers fewer frames than chosen (but isn't still)
 */
const sourceLow = (info: StreamInfo | undefined) =>
  info?.captureFps !== undefined &&
  info.targetFps !== undefined &&
  info.captureFps >= STILL_FPS &&
  info.captureFps < info.targetFps * 0.8;

/**
 * Konkord: how smooth a stream is for the viewer, judged against what the
 * source delivers (frames the streamer's screen never made aren't lost on
 * the way). `source` = the way is fine but the source itself has few FPS.
 */
export function viewerLevel(
  received: Pick<Received, "fps" | "loss">,
  info: StreamInfo | undefined,
): { level: Level; source: boolean } {
  const still = info?.captureFps !== undefined && info.captureFps < STILL_FPS;
  // (a busy graphics card loses frames the screen did make: that counts)
  const low = sourceLow(info) && !info?.busy;
  const expected = still ? undefined : low ? info!.captureFps : info?.targetFps;
  const delivery = level(received.fps, expected, received.loss);
  // Konkord: a screen that changes little or a game under
  // the chosen rate makes fewer frames on its own: all of them arriving is
  // a good picture, not a warning
  return { level: delivery, source: low && delivery === "good" };
}

export type Received = {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  loss: number;
  dropped: number;
};

/**
 * Konkord: the most likely reason a stream isn't smooth, in plain words,
 * checked from the source (the capture) to the viewer's screen
 */
export function cause(
  info: StreamInfo | undefined,
  received: Received,
  direct: boolean,
) {
  // a still screen sends few frames on purpose: no rate is "too low" then
  const still = info?.captureFps !== undefined && info.captureFps < STILL_FPS;
  const target = still ? undefined : info?.targetFps;
  const low = (fps: number | undefined) =>
    target !== undefined && fps !== undefined && fps < target * 0.8;

  if (info?.busy && low(info.captureFps))
    return `A placa de vídeo de quem transmite está ocupada (um jogo pesado?): saem só ${info.captureFps} FPS`;
  if (info && low(info.captureFps))
    return `A tela de quem transmite gera só ${info.captureFps} FPS. Normal em navegador ou vídeo (a imagem muda menos vezes); num jogo, o PC dele não está dando conta da captura`;
  if (info?.limit === "cpu")
    return "O PC de quem transmite não está dando conta de codificar a imagem";
  if (info?.limit === "bandwidth" || (info?.loss ?? 0) > 0.02)
    return "A internet (envio) de quem transmite está no limite";
  if (info && low(info.fps) && info.fps > 0)
    return `Quem transmite está enviando só ${info.fps} FPS`;
  if (received.loss > 0.02) return "Sua internet está perdendo dados da imagem";
  if (received.dropped > 2)
    return "Seu PC está descartando quadros (decodificação pesada)";
  if (info && info.fps > 0 && received.fps < info.fps * 0.8)
    return "Quadros estão se perdendo no caminho até você";
  if (
    !direct &&
    info?.height &&
    received.height &&
    received.height < info.height
  )
    return "O servidor está mandando uma versão menor para a sua conexão";
}

/** Heights a direct viewer's size is rounded up to (directStream.ts) */
const SHOWN_STEPS = [360, 540, 720, 1080, 1440];

/**
 * Konkord (a 4K screen streamed at 1440p came at 1080 to him,
 * with no word why): a stream coming straight from the streamer smaller than
 * the screen they take it from, and why
 * @param capture the streamer's capture, "2560x1440@60"
 * @param asked what we asked for: the size we show it at (device pixels)
 *   and our decoder's cap
 * @param sent the biggest picture the streamer sends (StreamInfo.height)
 */
export function directSmallerCause(
  received: number,
  capture: string | undefined,
  asked: { shown?: number; cap?: number } | undefined,
  sent?: number,
) {
  const from = Number(capture?.match(/x(\d+)@/)?.[1] ?? 0);
  // (encodes round to even pixels)
  if (!received || !from || received >= from - 8) return;
  if (asked?.cap && Math.abs(received - asked.cap) <= 8)
    return `Chegando em ${received}p: seu PC não deu conta de mostrar a imagem maior (um jogo ou outro programa usando a placa?). Ele tenta de novo sozinho em alguns minutos`;
  const shown = asked?.shown
    ? (SHOWN_STEPS.find((step) => step >= asked.shown!) ?? Infinity)
    : Infinity;
  if (shown <= received + 8)
    return `Chegando em ${received}p porque a live aparece menor na sua tela. Em tela cheia ela vem em ${from}p`;
  // (others get it bigger: only this link carries less, or our download)
  if (sent && sent >= from - 8)
    return `Chegando em ${received}p de ${from}p só para você: a ligação entre vocês (ou a sua internet) não carrega a imagem maior agora`;
  return `Chegando em ${received}p de ${from}p: a internet de envio de quem transmite não dá conta de mandar ${from}p para todos (o app baixa sozinho para caber)`;
}

/**
 * Konkord: how our own stream is doing, from what the capture delivers
 * against the chosen frame rate and why the encoder holds back (if it does)
 */
export function ownStatus(
  target: number,
  capture: number | undefined,
  limit: string,
  watched = true,
  busy = false,
): { still: boolean; problem?: string; level: Level } {
  const still = capture !== undefined && capture < STILL_FPS;
  // Konkord: with nobody watching nothing is sent on purpose,
  // and the paused copy reads as "limited by the internet" in Chrome: not a
  // problem of anyone's. A window or browser capture often gives ~45 of 60:
  // only well under that is worth a word
  if (!watched) return { still, level: "good" };
  // (a screen that changes little or a game under the chosen
  // rate captures fewer frames on its own; that alone isn't a problem. With
  // the graphics card busy it is)
  const problem =
    busy && !still && capture !== undefined && capture < target * 0.7
      ? `Sua placa de vídeo está ocupada (um jogo pesado?): a live sai com ${capture} de ${target} FPS. Limitar o FPS do jogo resolve`
      : limit === "cpu"
        ? "Seu PC não está dando conta de codificar (baixe a resolução ou o FPS)"
        : limit === "bandwidth"
          ? "Sua internet (envio) está no limite"
          : undefined;
  return {
    still,
    problem,
    level: problem ? "bad" : "good",
  };
}

/**
 * Konkord: live stats for a video tile, in plain words. With the developer
 * mode on (advanced settings) it also shows the technical numbers and, on our
 * own stream, how heavy it is on this computer.
 */
export function StreamStats(props: { track?: Track; identity: string }) {
  const voice = useVoice();
  const state = useState();
  const client = useClient();
  const dev = () => !!state.settings.getValue("advanced:konkord_dev");

  const [summary, setSummary] = createSignal<{
    level: Level;
    headline: string;
    /** the one line shown on small tiles */
    short: string;
    lines: string[];
    cause?: string;
  }>();
  const [compact, setCompact] = createSignal(false);
  const [details, setDetails] = createSignal<string[]>([]);

  const nameOf = (id: string) => client().users.get(id)?.displayName ?? id;

  let previous:
    | {
        /** receiver or track sampled: counters restart when it changes */
        source: object;
        timestamp: number;
        bytes: number;
        frames: number;
        lost: number;
        received: number;
        dropped: number;
      }
    | undefined;

  async function sampleOwn(track: LocalVideoTrack) {
    const layers = await track.getSenderStats();
    const top = [...layers].sort(
      (a, b) => (b.frameWidth ?? 0) - (a.frameWidth ?? 0),
    )[0];
    const limit = top?.qualityLimitationReason ?? "none";
    const encoder = await senderEncoder(track.sender);
    const capture = await captureFps(track.sender);
    const metrics = dev()
      ? await nativeMetrics()?.().catch(() => undefined)
      : undefined;
    const direct = voice.directSending();
    const format = voice.streamFormat();
    const target = Math.round(
      format === "text"
        ? 5
        : (format?.fps ?? track.mediaStreamTrack.getSettings().frameRate ?? 0),
    );

    const server = layers.some((layer) => (layer.framesPerSecond ?? 0) > 0);
    const copies = direct?.copies ?? [];
    const sentFps = Math.max(
      Math.round(top?.framesPerSecond ?? 0),
      ...copies.map((copy) => copy.fps),
    );
    // Konkord: the server copy's reason only while it carries the stream
    // (paused, Chrome calls it "bandwidth"); else the direct links' reason
    const watched = server || !!direct?.viewers;
    const worstLimit =
      server && limit !== "none"
        ? limit
        : direct?.viewers && direct.reason !== "none"
          ? direct.reason
          : "none";
    const captureRounded =
      capture === undefined
        ? undefined
        : // (what goes out was captured, whatever the page's own track says)
          Math.round(Math.max(capture, sentFps));

    const {
      still,
      problem,
      level: ownLevel,
    } = ownStatus(
      target,
      captureRounded,
      worstLimit,
      watched,
      copies.some((copy) => cardBusy(copy.encodeMs)),
    );

    setSummary({
      level: ownLevel,
      headline: !watched
        ? "Transmissão pronta"
        : ownLevel === "good"
          ? "Transmissão boa"
          : "Transmissão com problema",
      short:
        (still ? "Tela parada" : `${captureRounded ?? "?"}/${target} FPS`) +
        (direct?.viewers ? ` · ${direct.viewers} direto` : ""),
      lines: [
        still
          ? "Tela parada (só envia quadro quando algo muda)"
          : watched
            ? `Capturando ${captureRounded ?? "?"} FPS · enviando ${sentFps} FPS`
            : `Capturando ${captureRounded ?? "?"} FPS · nada enviado até alguém assistir (economia)`,
        direct?.viewers
          ? `Direto para ${direct.viewers} ${direct.viewers === 1 ? "pessoa" : "pessoas"}` +
            (server ? " · servidor também" : "")
          : server
            ? "Pelo servidor"
            : "Ninguém assistindo",
      ],
      cause: problem,
    });

    if (!dev()) return setDetails([]);

    const totalUpload =
      layers.reduce(
        (sum, layer) => sum + (server ? (layer.targetBitrate ?? 0) : 0),
        0,
      ) + copies.reduce((sum, copy) => sum + copy.bitrate, 0);
    const encodeLoad = copies.reduce(
      (sum, copy) => sum + ((copy.encodeMs ?? 0) * copy.fps) / 10,
      0,
    );
    const cpu = metrics
      ? Object.entries(metrics.byType)
          .sort((a, b) => b[1].cpu - a[1].cpu)
          .map(([type, entry]) => `${type} ${entry.cpu.toFixed(1)}%`)
          .join(" · ")
      : undefined;
    const cpuTotal = metrics
      ? Object.values(metrics.byType).reduce((sum, entry) => sum + entry.cpu, 0)
      : undefined;
    const memory = metrics
      ? Object.values(metrics.byType).reduce(
          (sum, entry) => sum + entry.memoryMb,
          0,
        )
      : undefined;

    setDetails(
      [
        "— peso da live neste PC —",
        cpuTotal !== undefined
          ? `processador (app todo): ${cpuTotal.toFixed(1)}% de ${metrics!.cores} núcleos`
          : "processador: só no app desktop",
        ...(cpu ? [`  ${cpu}`] : []),
        ...(memory !== undefined
          ? [
              `memória do app: ${Math.round(memory)} MB · PC ${Math.round(metrics!.memoryUsedPercent)}% usado`,
            ]
          : []),
        `envio total (vídeo): ${rate(totalUpload)}`,
        `encoder: ${encoderName(encoder?.hardware ?? direct?.hardware)}` +
          (direct?.encoder ? ` (${direct.encoder})` : "") +
          (copies.length ? ` · ocupação ~${Math.round(encodeLoad)}%` : ""),
        `opção: ${format === "text" ? "texto" : format ? `${format.height}p ${format.fps}` : "?"} · captura ${(() => {
          const settings = track.mediaStreamTrack.getSettings();
          return `${settings.width ?? 0}x${settings.height ?? 0}`;
        })()} @ ${captureRounded ?? "?"} FPS`,
        ...copies.map(
          (copy) =>
            `→ ${nameOf(copy.identity)}: ${copy.width}x${copy.height} ${copy.fps}fps ${rate(copy.bitrate)}` +
            (copy.encodeMs !== undefined
              ? ` · ${copy.encodeMs.toFixed(1)} ms/quadro`
              : "") +
            (copy.limit !== "none"
              ? ` · limitado por ${LIMITS[copy.limit] ?? copy.limit}`
              : ""),
        ),
        ...(direct
          ? [`vagas diretas: ${direct.viewers} de ${direct.limit}`]
          : []),
        ...layers
          .sort((a, b) => (b.frameWidth ?? 0) - (a.frameWidth ?? 0))
          .map(
            (layer) =>
              `servidor ${layer.rid || "-"}: ${layer.frameWidth ?? 0}x${layer.frameHeight ?? 0} ${Math.round(layer.framesPerSecond ?? 0)}fps alvo ${rate(layer.targetBitrate ?? 0)}` +
              ((layer.framesPerSecond ?? 0) > 0
                ? ""
                : " (pausado: ninguém pelo servidor)"),
          ),
        limit !== "none"
          ? `servidor limitado por: ${LIMITS[limit] ?? limit}`
          : "",
      ].filter(Boolean),
    );
  }

  async function sample() {
    const track = props.track;

    if (track instanceof LocalVideoTrack) return sampleOwn(track);

    // Konkord: a stream coming straight from the streamer has its own
    // receiver; so has its copy through Stoat's server (stoatBackup.ts)
    const direct = voice.directReceiver(props.identity);
    const stoat = direct ? undefined : voice.stoatReceiver(props.identity);
    const receiver = direct ?? stoat;
    if (!receiver && !(track instanceof RemoteVideoTrack)) return;

    const stats = receiver
      ? await directReceiverStats(receiver)
      : await (track as RemoteVideoTrack).getReceiverStats();
    if (!stats) return;

    const now = {
      source: (receiver ?? track) as object,
      timestamp: stats.timestamp,
      bytes: stats.bytesReceived ?? 0,
      frames: stats.framesDecoded ?? 0,
      lost: stats.packetsLost ?? 0,
      received: stats.packetsReceived ?? 0,
      dropped: stats.framesDropped ?? 0,
    };

    // switched between the direct copy and the server: start over
    if (previous && previous.source !== now.source) previous = undefined;

    if (previous) {
      const seconds = (now.timestamp - previous.timestamp) / 1000 || 1;
      const lost = Math.max(0, now.lost - previous.lost);
      const total = lost + (now.received - previous.received);
      const received: Received = {
        width: stats.frameWidth ?? 0,
        height: stats.frameHeight ?? 0,
        fps: Math.max(0, Math.round((now.frames - previous.frames) / seconds)),
        bitrate: Math.max(0, ((now.bytes - previous.bytes) * 8) / seconds),
        loss: total > 0 ? lost / total : 0,
        dropped: Math.max(
          0,
          Math.round((now.dropped - previous.dropped) / seconds),
        ),
      };

      const sent = voice.streamInfo(props.identity);
      // (the copy through Stoat: at most 30 FPS, its own size; the
      // streamer's own numbers on rate and size are of the main stream)
      const info =
        stoat && sent
          ? {
              ...sent,
              fps: 0,
              height: 0,
              targetFps: Math.min(sent.targetFps ?? BACKUP_FPS, BACKUP_FPS),
            }
          : sent;
      const target = info?.targetFps;
      // a still screen sends few frames on purpose, that's not stuttering
      const smooth = viewerLevel(received, info);
      setSummary({
        level: smooth.level,
        headline: LEVEL_TEXT[smooth.level],
        // (a source making fewer frames: no "of 60" to read as a fault)
        short:
          `${received.fps}${target && !smooth.source ? `/${target}` : ""} FPS · ` +
          (direct ? "direto" : stoat ? "Stoat" : "servidor"),
        lines: [
          `${resolution(received.height)} · ${received.fps}` +
            (smooth.source
              ? " FPS (tudo o que a tela gera)"
              : target
                ? ` de ${target} FPS`
                : " FPS"),
          direct
            ? `Direto do PC de ${nameOf(props.identity)}`
            : stoat
              ? "Pelo servidor do Stoat (a ligação direta não deu)"
              : "Pelo servidor",
        ],
        cause:
          (smooth.source ? undefined : cause(info, received, !!receiver)) ??
          (direct
            ? directSmallerCause(
                received.height,
                info?.capture,
                voice.directAsked(props.identity),
                info?.height,
              )
            : undefined),
      });

      setDetails(
        dev()
          ? [
              ...(info
                ? [
                    `transmissor: ${info.width}x${info.height} ${info.fps}fps ${rate(info.bitrate)}` +
                      ` · perda ${(info.loss * 100).toFixed(1)}%` +
                      (info.limit !== "none"
                        ? ` · limitado por ${LIMITS[info.limit] ?? info.limit}`
                        : ""),
                    `captura: ${info.capture ?? "?"} · entrega ${info.captureFps ?? "?"} FPS · opção ${QUALITY_NAMES[info.quality ?? ""] ?? info.quality ?? "?"}`,
                    `encoder: ${encoderName(info.hardware)} · direto para ${info.direct ?? 0}` +
                      (info.server === false ? " · servidor pausado" : "") +
                      (info.upload ? ` · envio ${rate(info.upload)}` : ""),
                  ]
                : ["transmissor: sem dados (app desatualizado?)"]),
              `você: ${received.width}x${received.height} ${received.fps}fps ${rate(received.bitrate)}` +
                ` · perda ${(received.loss * 100).toFixed(1)}% · descartados ${received.dropped}/s`,
              `${stats.mimeType?.replace("video/", "") ?? ""} ${stats.decoderImplementation ?? ""}`.trim(),
            ]
          : [],
      );
    }
    previous = now;
  }

  onMount(() => {
    // Two quick samples so rates are available right away
    void sample();
    const first = setTimeout(() => void sample(), 300);
    const timer = setInterval(() => void sample(), POLL_MS);
    onCleanup(() => {
      clearTimeout(first);
      clearInterval(timer);
    });
  });

  // Konkord: small tiles get one line (the full panel would cover them)
  let anchor: HTMLSpanElement | undefined;
  onMount(() => {
    const tile = anchor?.parentElement;
    if (!tile) return;
    const useSize = createFlipGuard();
    createResizeObserver(tile, ({ width }) => {
      if (useSize({ width, height: 0 })) setCompact(width < COMPACT_WIDTH);
    });
  });

  return (
    <>
      <span ref={anchor} style={{ display: "none" }} />
      <Show when={summary()}>
        {(current) => (
          <Show
            when={!compact()}
            fallback={
              <Panel compact>
                <Headline compact>
                  <Dot style={{ background: LEVEL_COLOUR[current().level] }} />
                  {current().short}
                </Headline>
              </Panel>
            }
          >
            <Panel>
              <Headline>
                <Dot style={{ background: LEVEL_COLOUR[current().level] }} />
                {current().headline}
              </Headline>
              <For each={current().lines}>{(line) => <div>{line}</div>}</For>
              <Show when={current().cause}>
                <Cause>{current().cause}</Cause>
              </Show>
              <Show when={details().length}>
                <Details>
                  <For each={details()}>{(line) => <div>{line}</div>}</For>
                </Details>
              </Show>
            </Panel>
          </Show>
        )}
      </Show>
    </>
  );
}

const Panel = styled("div", {
  base: {
    gridArea: "1/1",
    alignSelf: "start",
    justifySelf: "start",
    zIndex: 1,
    margin: "var(--gap-md)",
    padding: "var(--gap-sm) var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",
    background: "#000c",
    color: "#fff",
    fontSize: "12px",
    lineHeight: 1.5,
    pointerEvents: "none",
    maxWidth: "min(420px, calc(100% - 2 * var(--gap-md)))",
  },
  variants: {
    compact: {
      true: {
        margin: "var(--gap-sm)",
        padding: "2px 8px",
        fontSize: "11px",
        maxWidth: "calc(100% - 2 * var(--gap-sm))",
      },
    },
  },
});

const Headline = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "13px",
    fontWeight: 600,
  },
  variants: {
    compact: {
      true: {
        fontSize: "11px",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      },
    },
  },
});

const Dot = styled("span", {
  base: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    flexShrink: 0,
  },
});

const Cause = styled("div", {
  base: {
    marginTop: "2px",
    color: "#ffd166",
  },
});

const Details = styled("div", {
  base: {
    marginTop: "6px",
    paddingTop: "6px",
    borderTop: "1px solid #ffffff26",
    fontFamily: "monospace",
    fontSize: "11px",
    lineHeight: 1.4,
    whiteSpace: "nowrap",
    color: "#ffffffcc",
  },
});
