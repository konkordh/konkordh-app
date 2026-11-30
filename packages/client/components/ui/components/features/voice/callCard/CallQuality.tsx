import { For, Show, createEffect, createSignal, onCleanup } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import {
  ConnectionQuality,
  LocalAudioTrack,
  ParticipantEvent,
  RemoteAudioTrack,
  Track,
} from "livekit-client";
import { css } from "styled-system/css";

import { useVoice } from "@revolt/rtc";

import { ConnectionPanel } from "./ConnectionPanel";
import {
  type ConnectionRoute,
  type HistoryPoint,
  QualityWindow,
  lossQuiet,
  pingText,
  pushHistory,
  qualityBars,
  selectedRoute,
} from "./qualityWindow";

export type Quality = {
  /** the connection in use (UDP, TCP, through a relay) */
  route?: ConnectionRoute;
  /** the last minutes, for the chart */
  history?: HistoryPoint[];
  quality: ConnectionQuality;
  /** round trip to the voice server, ms (typical over the last 10 s) */
  ping?: number;
  /** lowest and highest round trip over the last 10 s */
  pingRange?: [number, number];
  /** share of packets lost over the last 10 s, 0..1 */
  loss?: number;
  /** no loss number because nobody talks (nothing to measure it on) */
  lossQuiet?: boolean;
  /** ms */
  jitter?: number;
};

const SAMPLE_MS = 2000;

/**
 * Konkord: connection quality of the call, sampled from LiveKit while in one
 */
export function useCallQuality() {
  const voice = useVoice();
  const [quality, setQuality] = createSignal<Quality>();

  createEffect(() => {
    const room = voice.room();
    if (!room) {
      setQuality();
      return;
    }

    // Konkord: over the last 10 s, not each sample on its own (qualityWindow.ts);
    // what we send and what we receive apart: silent or muted, the mic sends
    // almost nothing (silence is skipped) and its loss said nothing
    const pings = new QualityWindow();
    const sent = new QualityWindow();
    const received = new QualityWindow();
    const history: HistoryPoint[] = [];
    // when the measuring began, then when there last was a loss number
    let lossSince = Date.now();

    const update = async () => {
      const local = room.localParticipant;
      const mic = local.getTrackPublication(Track.Source.Microphone)?.track;
      const at = Date.now();

      let rtt: number | undefined,
        route: ConnectionRoute | undefined,
        jitter: number | undefined;

      /** the connection in use (its round trip comes from steady ICE checks) */
      const readRoute = (report?: RTCStatsReport) => {
        route ??= selectedRoute(report);
      };

      if (mic instanceof LocalAudioTrack && mic.sender) {
        // round trip, jitter and loss come from what the server reports back
        // (remote-inbound-rtp), LiveKit's getSenderStats only reads outbound-rtp
        const report = await mic.sender.getStats().catch(() => undefined);
        let lost: number | undefined, total: number | undefined;
        report?.forEach((entry) => {
          if (entry.type === "remote-inbound-rtp") {
            if (typeof entry.roundTripTime === "number")
              rtt = entry.roundTripTime * 1000;
            if (typeof entry.jitter === "number") jitter = entry.jitter * 1000;
            if (typeof entry.packetsLost === "number") lost = entry.packetsLost;
          } else if (entry.type === "outbound-rtp") {
            if (typeof entry.packetsSent === "number")
              total = entry.packetsSent;
          }
        });
        sent.add({ at, lost, total, key: `mic:${mic.mediaStreamTrack?.id}` });
        readRoute(report);
      }

      // everything received from the people in the call (the first one alone
      // could be muted, and then nothing was measured)
      const remotes = [...room.remoteParticipants.values()]
        .map(
          (participant) =>
            participant.getTrackPublication(Track.Source.Microphone)?.track,
        )
        .filter((track) => track instanceof RemoteAudioTrack);
      let lost: number | undefined, total: number | undefined;
      const read: string[] = [];
      for (const remote of remotes) {
        const stats = await remote.getReceiverStats().catch(() => undefined);
        if (stats?.packetsReceived === undefined) continue;
        // only the tracks read now: one that failed this time changes the
        // sum, and the window starts over instead of reading a jump
        read.push(remote.sid ?? "");
        if (stats.jitter !== undefined)
          jitter = Math.max(jitter ?? 0, stats.jitter * 1000);
        lost = (lost ?? 0) + (stats.packetsLost ?? 0);
        total = (total ?? 0) + stats.packetsReceived + (stats.packetsLost ?? 0);
        if (!route)
          readRoute(await remote.receiver?.getStats().catch(() => undefined));
      }
      received.add({ at, lost, total, key: `in:${read.join(",")}` });

      // the connection's own round trip first (measured all the time), then
      // the voice's, then the signalling's when there's no media yet
      const ping = route?.rtt ?? rtt ?? (room.engine?.client?.rtt || undefined);
      pings.add({ at, rtt: ping, key: "ping" });
      // what we send counts first; muted or listening, what we hear
      const loss = sent.loss() ?? received.loss();
      if (loss !== undefined) lossSince = at;
      pushHistory(history, { at, ping, loss });

      if (voice.room() !== room) return;
      setQuality({
        quality: local.connectionQuality,
        ping: pings.ping(),
        pingRange: pings.pingRange(),
        loss,
        lossQuiet: lossQuiet(loss, at, lossSince),
        jitter,
        route,
        history: [...history],
      });
    };

    void update();
    // Konkord: nobody reads it with the app hidden (playing, for instance)
    const timer = setInterval(() => {
      if (!document.hidden) void update();
    }, SAMPLE_MS);
    const onChange = () => void update();
    room.localParticipant.on(
      ParticipantEvent.ConnectionQualityChanged,
      onChange,
    );

    onCleanup(() => {
      clearInterval(timer);
      room.localParticipant.off(
        ParticipantEvent.ConnectionQualityChanged,
        onChange,
      );
    });
  });

  return quality;
}

/**
 * How many of the 4 bars to light up
 */
function bars(q?: Quality) {
  if (!q) return 0;
  // Konkord: our own numbers decide; LiveKit's estimate only before there
  // are any, or when the connection is lost (qualityBars)
  return qualityBars({
    ping: q.ping,
    loss: q.loss,
    server:
      q.quality === ConnectionQuality.Excellent
        ? "excellent"
        : q.quality === ConnectionQuality.Good
          ? "good"
          : q.quality === ConnectionQuality.Poor
            ? "poor"
            : q.quality === ConnectionQuality.Lost
              ? "lost"
              : "unknown",
  });
}

const COLOURS = ["#e5484d", "#e5484d", "#f5a524", "#3ecf8e", "#3ecf8e"];

/** Konkord: delay varying more than this between packets reads as unsteady */
const JITTER_UNSTEADY_MS = 30;

const tooltipText = css({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  textAlign: "left",
  "& span": { opacity: 0.85 },
});

/**
 * Konkord: signal bars for the call, details in the tooltip
 */
export function CallQualityBars(props: { size?: number }) {
  const { t } = useLingui();
  const quality = useCallQuality();
  const voice = useVoice();
  const size = () => props.size ?? 18;
  const lit = () => bars(quality());

  const label = () => {
    const level = lit();
    const q = quality();
    // Konkord: nothing lost, only slow: it isn't unstable, and the numbers below say so
    if (
      level >= 1 &&
      level <= 2 &&
      (q?.ping ?? 0) > 200 &&
      (q?.loss ?? 0) < 0.01
    ) {
      return t`High delay`;
    }
    return level >= 4
      ? t`Excellent connection`
      : level === 3
        ? t`Good connection`
        : level === 2
          ? t`Unstable connection`
          : level === 1
            ? t`Poor connection`
            : t`Connection lost`;
  };

  // Konkord: short, in two lines: the verdict, then only what matters
  // (ping; loss only when there is some; whether the delay holds steady)
  const summary = () => {
    const q = quality();
    const parts: string[] = [];
    if (q?.ping !== undefined) parts.push(pingText(q.ping, q.pingRange));
    if (q?.loss !== undefined)
      parts.push(
        q.loss >= 0.005 ? `perda ${(q.loss * 100).toFixed(1)}%` : "sem perda",
      );
    if (q?.jitter !== undefined)
      parts.push(q.jitter > JITTER_UNSTEADY_MS ? "oscilando" : "estável");
    // Konkord: this ping is the way to the server; the voice may not take it
    if (voice.directVoices().length) {
      const delays = voice
        .directVoiceInfo()
        .filter((link) => link.usable && link.directRtt !== undefined)
        .map((link) => Math.round(link.directRtt!));
      parts.push(
        delays.length
          ? `voz direta: ${Math.max(...delays)} ms`
          : "voz direta ligada",
      );
    }
    return parts.join(" · ");
  };
  const details = () => [label(), summary()].filter(Boolean).join(": ");
  // Konkord: a click opens the details (Discord's "connection info")
  const [open, setOpen] = createSignal(false);
  let anchor: HTMLButtonElement | undefined;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        class={barsButton}
        data-stream-menu-toggle
        aria-label={details()}
        aria-expanded={open()}
        onClick={() => setOpen((shown) => !shown)}
        use:floating={{
          tooltip: open()
            ? undefined
            : {
                placement: "top",
                aria: details(),
                content: () => (
                  <span class={tooltipText}>
                    <strong>{label()}</strong>
                    <Show when={summary()}>
                      <span>{summary()}</span>
                    </Show>
                    <span>Clique para ver os detalhes</span>
                  </span>
                ),
              },
        }}
      >
        <Bars size={size()} lit={lit()} />
      </button>
      <Show when={open()}>
        <ConnectionPanel
          anchor={anchor}
          quality={quality()}
          label={label()}
          stoat={voice.provider() === "stoat"}
          onClose={() => setOpen(false)}
        />
      </Show>
    </>
  );
}

const barsButton = css({
  display: "flex",
  padding: "2px",
  margin: "-2px",
  // Konkord: a finger needs 24px (it was 22 in the list's call panel); the
  // margin takes the padding back, so nothing around it moves
  _phone: { padding: "4px", margin: "-4px" },
  border: "none",
  borderRadius: "6px",
  background: "transparent",
  cursor: "pointer",
  transition: "background .15s ease-out",
  "&:hover, &[aria-expanded=true]": {
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
  },
});

/** The 4 bars, lit up to `lit` */
function Bars(props: { size: number; lit: number }) {
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <For each={[0, 1, 2, 3]}>
        {(i) => (
          <rect
            x={1 + i * 4}
            y={12 - i * 3}
            width={3}
            height={3 + i * 3}
            rx={1}
            style={{
              fill:
                i < props.lit
                  ? COLOURS[props.lit]
                  : "var(--md-sys-color-outline-variant)",
              transition: "fill .3s ease-out",
            }}
          />
        )}
      </For>
    </svg>
  );
}
