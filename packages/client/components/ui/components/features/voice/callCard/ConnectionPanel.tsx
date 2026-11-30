import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { styled } from "styled-system/jsx";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

import type { Quality } from "./CallQuality";
import { useDismiss } from "./StreamQualityMenu";
import { HISTORY_MS, pingPath, pingText, routeText } from "./qualityWindow";

const WIDTH = 300;
const CHART_W = 276;
const CHART_H = 72;

/**
 * Konkord: the call's connection in detail (like Discord's "connection
 * info"): the ping over the last minutes with the moments of loss, the
 * numbers now, which server and which way the call travels.
 */
export function ConnectionPanel(props: {
  anchor?: HTMLElement;
  quality?: Quality;
  label: string;
  /** the call is on Stoat's server (direct messages), far away */
  stoat: boolean;
  onClose: () => void;
}) {
  let panel: HTMLDivElement | undefined;
  useDismiss(
    () => panel,
    () => props.onClose(),
  );

  // above the bars, its left edge lined up, always on screen; below them
  // when there is no room above (the floating call window at the top)
  const [place, setPlace] = createSignal<{
    left: number;
    bottom?: number;
    top?: number;
  }>({ left: 8, bottom: 8 });
  const reposition = () => {
    const rect = props.anchor?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(
      8,
      Math.min(rect.left - 10, window.innerWidth - WIDTH - 8),
    );
    const height = panel?.offsetHeight ?? 0;
    if (
      rect.top - height - 18 < 8 &&
      rect.bottom + 8 + height < window.innerHeight
    )
      setPlace({ left, top: rect.bottom + 8 });
    else
      setPlace({
        left,
        bottom: Math.max(8, window.innerHeight - rect.top + 18),
      });
  };
  onMount(() => {
    reposition();
    window.addEventListener("resize", reposition);
    onCleanup(() => window.removeEventListener("resize", reposition));
  });

  // the chart's clock moves with each sample, not on its own
  const now = () => props.quality?.history?.at(-1)?.at ?? Date.now();
  const chart = () =>
    pingPath(props.quality?.history ?? [], CHART_W, CHART_H, now());
  const lossMarks = () =>
    (props.quality?.history ?? [])
      .filter((p) => (p.loss ?? 0) >= 0.01)
      .map((p) => CHART_W - ((now() - p.at) / HISTORY_MS) * CHART_W);

  const q = () => props.quality;
  const loss = () => q()?.loss;
  const hints = () => {
    const out: string[] = [];
    if ((loss() ?? 0) >= 0.01)
      out.push(
        "Perda quase sempre vem do Wi-Fi ou do provedor de internet, e afeta qualquer app de voz. Ligar o PC no cabo costuma ajudar.",
      );
    if (props.stoat && (q()?.ping ?? 0) > 150)
      out.push(
        "Esta chamada usa o servidor do Stoat, na Finlândia: o ping é maior por causa da distância.",
      );
    if (q()?.route?.candidateType === "relay" || q()?.route?.protocol === "tcp")
      out.push(
        "A sua rede não deixou a voz ir pelo caminho mais rápido (UDP). Em rede de empresa ou escola isso é comum.",
      );
    return out;
  };

  return (
    // Konkord: inside the call while it fills the screen (the bars are also
    // under the call there), else it would open behind it
    <Portal mount={document.fullscreenElement ?? document.body}>
      <Panel
        ref={panel}
        role="dialog"
        aria-label="Informações da conexão"
        data-konkord-connection-panel
        style={{
          left: `${place().left}px`,
          bottom:
            place().bottom !== undefined ? `${place().bottom}px` : undefined,
          top: place().top !== undefined ? `${place().top}px` : undefined,
        }}
      >
        <Header>
          <strong>Informações da conexão</strong>
          <Close
            type="button"
            aria-label="Fechar"
            onClick={() => props.onClose()}
          >
            <Symbol size={18}>close</Symbol>
          </Close>
        </Header>

        <Verdict>{props.label}</Verdict>
        <Muted>
          {props.stoat
            ? "Servidor do Stoat (Finlândia)"
            : "Servidor do Konkord (Brasil)"}
        </Muted>

        <Chart>
          <svg
            width={CHART_W}
            height={CHART_H + 14}
            viewBox={`0 0 ${CHART_W} ${CHART_H + 14}`}
            aria-hidden="true"
          >
            <line
              x1={0}
              x2={CHART_W}
              y1={0.5}
              y2={0.5}
              class="grid"
              stroke-dasharray="3 3"
            />
            <line
              x1={0}
              x2={CHART_W}
              y1={CHART_H / 2}
              y2={CHART_H / 2}
              class="grid"
              stroke-dasharray="3 3"
            />
            <line
              x1={0}
              x2={CHART_W}
              y1={CHART_H - 0.5}
              y2={CHART_H - 0.5}
              class="grid"
            />
            <For each={lossMarks()}>
              {(x) => (
                <rect
                  x={x - 1.5}
                  y={CHART_H + 4}
                  width={3}
                  height={8}
                  rx={1}
                  class="loss"
                />
              )}
            </For>
            <path d={chart().d} class="ping" />
          </svg>
          <ChartLabel style={{ top: "0" }}>
            {Math.round(chart().top)} ms
          </ChartLabel>
          <ChartLabel style={{ top: `${CHART_H / 2 - 7}px` }}>
            {Math.round(chart().top / 2)} ms
          </ChartLabel>
        </Chart>
        <Legend>
          <span>Ping nos últimos 5 minutos</span>
          <span>
            <i /> perda
          </span>
        </Legend>

        <Rows>
          <span>Ping</span>
          <span>
            {q()?.ping !== undefined
              ? pingText(q()!.ping!, q()!.pingRange)
              : "medindo…"}
          </span>
          <span>Perda (10 s)</span>
          <span>
            {loss() === undefined
              ? // Konkord: a silent call sends next to nothing to count
                q()?.lossQuiet
                ? "sem voz para medir"
                : "medindo…"
              : loss()! < 0.005
                ? "nenhuma"
                : `${(loss()! * 100).toFixed(1).replace(".", ",")} %`}
          </span>
          <span>Oscilação</span>
          <span>
            {q()?.jitter !== undefined
              ? `${Math.round(q()!.jitter!)} ms`
              : "medindo…"}
          </span>
          <span>Caminho</span>
          <span>{routeText(q()?.route) ?? "medindo…"}</span>
        </Rows>

        <Show when={hints().length}>
          <Hints>
            <For each={hints()}>{(hint) => <p>{hint}</p>}</For>
          </Hints>
        </Show>
      </Panel>
    </Portal>
  );
}

const Panel = styled("div", {
  base: {
    position: "fixed",
    zIndex: 100,
    width: `${WIDTH}px`,
    maxWidth: "calc(100vw - 16px)",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "12px",
    borderRadius: "12px",
    background: "var(--md-sys-color-surface-container-high)",
    color: "var(--md-sys-color-on-surface)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
    fontSize: "13px",
  },
});

const Header = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    fontSize: "14px",
  },
});

const Close = styled("button", {
  base: {
    display: "flex",
    padding: "2px",
    border: "none",
    borderRadius: "6px",
    background: "transparent",
    color: "inherit",
    cursor: "pointer",
    transition: "background .15s ease-out",
    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 10%, transparent)",
    },
  },
});

const Verdict = styled("div", {
  base: { fontWeight: 600 },
});

const Muted = styled("div", {
  base: { opacity: 0.7, marginTop: "-6px" },
});

const Chart = styled("div", {
  base: {
    position: "relative",
    "& .grid": {
      stroke: "var(--md-sys-color-outline-variant)",
      strokeWidth: 1,
    },
    "& .ping": {
      fill: "none",
      stroke: "#3ecf8e",
      strokeWidth: 1.5,
      strokeLinejoin: "round",
    },
    "& .loss": { fill: "#e5484d" },
  },
});

const ChartLabel = styled("span", {
  base: {
    position: "absolute",
    left: "2px",
    fontSize: "10px",
    lineHeight: "14px",
    opacity: 0.6,
  },
});

const Legend = styled("div", {
  base: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "11px",
    opacity: 0.7,
    marginTop: "-4px",
    "& i": {
      display: "inline-block",
      width: "3px",
      height: "8px",
      borderRadius: "1px",
      background: "#e5484d",
      marginRight: "4px",
    },
  },
});

const Rows = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    columnGap: "12px",
    rowGap: "4px",
    "& > span:nth-child(odd)": { opacity: 0.7 },
  },
});

const Hints = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "8px",
    borderRadius: "8px",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 6%, transparent)",
    fontSize: "12px",
    lineHeight: 1.35,
    "& p": { margin: 0 },
  },
});
