import { For, Show, onCleanup, onMount } from "solid-js";

import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import type { StreamFormat } from "@revolt/rtc/state";
import { useState } from "@revolt/state";
import {
  STREAM_VIEWERS_ECONOMY,
  STREAM_VIEWERS_MAX,
  isEconomyStream,
  streamViewerLimit,
} from "@revolt/state/stores/Voice";
import { swallowNextClick } from "@revolt/ui/components/floating/clicks";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

export const HEIGHT_LABELS: Record<number, string> = {
  720: "720p",
  1080: "1080p",
  1440: "1440p (2K)",
};

/**
 * Konkord: who watches our stream directly and who waits, in words
 * @param viewers Watching directly
 * @param waiting In line for a place
 * @returns Text
 */
export function viewersText(viewers: number, waiting: number) {
  const watching =
    viewers === 0
      ? "Ninguém assistindo"
      : viewers === 1
        ? "1 assistindo"
        : `${viewers} assistindo`;
  return waiting ? `${watching} · ${waiting} na fila` : watching;
}

/**
 * Konkord: Esc or a click outside closes a stream menu (clicks on the button
 * that opens it, marked data-stream-menu-toggle, are left to that button)
 */
export function useDismiss(
  menu: () => HTMLElement | undefined,
  onClose: () => void,
) {
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (
        menu()?.contains(target) ||
        target?.closest?.("[data-stream-menu-toggle]")
      )
        return;
      onClose();
      // Konkord: the click only closes the menu (not the stream's focus)
      if (event.button === 0) swallowNextClick();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    onCleanup(() => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    });
  });
}

/**
 * Konkord: change resolution and frame rate of your own stream while it is running
 */
export function StreamQualityMenu(props: { onClose: () => void }) {
  let menu: HTMLDivElement | undefined;
  useDismiss(
    () => menu,
    () => props.onClose(),
  );

  return (
    <Menu ref={menu} onClick={(event) => event.stopPropagation()}>
      <Header>
        Qualidade da transmissão
        <Close onClick={() => props.onClose()}>
          <Symbol size={16}>close</Symbol>
        </Close>
      </Header>

      <StreamQualityOptions onClose={() => props.onClose()} />
    </Menu>
  );
}

/**
 * Konkord: switch window, resolution, frame rate and programs' sound of our
 * running stream (in the stream's ⚙ menu and the share button's menu)
 */
export function StreamQualityOptions(props: { onClose: () => void }) {
  const voice = useVoice();
  const state = useState();

  const current = () => {
    const format = voice.streamFormat();
    return format && format !== "text" ? format : undefined;
  };

  // Konkord: 720p 30, the lightest stream (one press). On only by this
  // button: 720p 30 is also what everyone starts with, and economy
  // mode holds fewer viewers
  const economy = () => state.voice.streamEconomy && isEconomyStream(current());

  // Konkord: 1440p and 60 FPS shown to everyone, with a VIP mark; without
  // VIP a click leads to the VIP screen to buy it
  const locked = () =>
    voice.provider() === "konkord" &&
    !voice.streamFormatOptions().fps.includes(60);
  const heights = (): StreamFormat["height"][] =>
    locked()
      ? [...voice.streamFormatOptions().heights, 1440]
      : voice.streamFormatOptions().heights;
  const fpsList = (): StreamFormat["fps"][] =>
    locked()
      ? [...voice.streamFormatOptions().fps, 60]
      : voice.streamFormatOptions().fps;
  function goVip() {
    props.onClose();
    openVipScreen();
  }
  const vipTip = {
    tooltip: {
      placement: "top" as const,
      content:
        "Do VIP: clique para ver os planos. Quem assiste não precisa ter.",
    },
  };

  function pick(change: Partial<StreamFormat>) {
    const options = voice.streamFormatOptions();
    const base = current() ?? {
      height: options.heights[options.heights.length - 1],
      fps: options.fps[options.fps.length - 1],
    };
    const next = { ...base, ...change };
    // (another quality picked by hand: economy mode is over)
    if (!isEconomyStream(next)) state.voice.streamEconomy = false;
    void voice.setStreamFormat(next);
  }

  return (
    <>
      {/* Konkord: another screen / window, without stopping the stream */}
      <button
        type="button"
        class={chip()}
        onClick={() => {
          props.onClose();
          void voice.switchScreenshare();
        }}
      >
        <Symbol size={16}>swap_horiz</Symbol> Trocar tela ou janela
      </button>

      {/* Konkord desktop: each program's sound goes on its own, viewers mix them
          (applied right away, above the picture options that wait for OK) */}
      <Show when={voice.appAudio.mode()}>
        <Label>Som dos programas</Label>
        <Show
          when={voice.appAudio.apps().length}
          fallback={
            <Hint>
              {voice.appAudio.mode() === "window"
                ? "Procurando o som desta janela…"
                : "Nenhum programa tocando som agora. Quem tocar entra sozinho."}
            </Hint>
          }
        >
          <Wrap>
            <For each={voice.appAudio.apps()}>
              {(app) => (
                <button
                  type="button"
                  class={chip({ active: app.on })}
                  onClick={() => voice.setStreamAppOn(app.key, !app.on)}
                  use:floating={{
                    tooltip: {
                      placement: "top",
                      content: app.on
                        ? `${app.label}: no ar (clique para tirar)`
                        : `${app.label}: fora da transmissão (clique para pôr)`,
                    },
                  }}
                >
                  <Symbol size={14}>
                    {app.on ? "volume_up" : "volume_off"}
                  </Symbol>
                  <AppName>{app.label}</AppName>
                  <Show when={app.on && app.playing}>
                    <Playing />
                  </Show>
                </button>
              )}
            </For>
          </Wrap>
        </Show>
      </Show>

      {/* Konkord: one press for the lightest stream */}
      <button
        type="button"
        class={chip({ active: economy() })}
        onClick={() => {
          // (pressed again: out of economy mode, the quality stays)
          if (economy()) return void (state.voice.streamEconomy = false);
          state.voice.streamEconomy = true;
          pick({ height: 720, fps: 30 });
        }}
        use:floating={{
          tooltip: {
            placement: "top",
            content: `720p a 30 FPS e no máximo ${STREAM_VIEWERS_ECONOMY} pessoas assistindo: um quarto do trabalho de 1440p60 para capturar e codificar. Para PCs mais fracos ou quando o jogo travar.`,
          },
        }}
      >
        <Symbol size={16}>eco</Symbol> Modo economia
      </button>

      {/* Konkord: the streamer picks how many watch, live,
          so the stream doesn't weigh on their PC: up to 8, and 5 in economy
          mode; the last to start watching beyond it wait in line */}
      <Label>Máximo de pessoas assistindo</Label>
      <Row>
        <For
          each={Array.from(
            { length: economy() ? STREAM_VIEWERS_ECONOMY : STREAM_VIEWERS_MAX },
            (_, i) => i + 1,
          )}
        >
          {(n) => (
            <button
              type="button"
              class={chip({
                active:
                  streamViewerLimit(
                    state.voice.streamViewers,
                    state.voice.streamEconomy,
                    current(),
                  ) === n,
              })}
              onClick={() => {
                // (economy mode shows "5" lit for an 8 kept: pressing it
                // isn't a new choice, the 8 comes back out of economy mode)
                if (
                  economy() &&
                  n === STREAM_VIEWERS_ECONOMY &&
                  state.voice.streamViewers > n
                )
                  return;
                state.voice.streamViewers = n;
              }}
              use:floating={{
                tooltip: {
                  placement: "top",
                  content: `${
                    n === 1
                      ? "Só 1 pessoa assiste"
                      : `Até ${n} pessoas assistem`
                  } a sua live. Se baixar, quem entrou por último vai para a fila e volta quando abrir vaga.`,
                },
              }}
            >
              {n}
            </button>
          )}
        </For>
      </Row>
      <Hint>
        {economy()
          ? `No modo economia, até ${STREAM_VIEWERS_ECONOMY}. Quem passar disso espera na fila.`
          : `Até ${STREAM_VIEWERS_MAX} (${STREAM_VIEWERS_ECONOMY} no modo economia). Quem passar disso espera na fila.`}
      </Hint>
      <Show when={voice.directSending()}>
        {(sending) => (
          <Hint>{viewersText(sending().viewers, sending().waiting)}</Hint>
        )}
      </Show>

      <Label>Resolução</Label>
      <Row>
        <For each={heights()}>
          {(height) =>
            locked() && height === 1440 ? (
              <button
                type="button"
                class={chip()}
                onClick={goVip}
                use:floating={vipTip}
              >
                {HEIGHT_LABELS[height]} <VipMark>VIP</VipMark>
              </button>
            ) : (
              <button
                type="button"
                class={chip({ active: current()?.height === height })}
                onClick={() => pick({ height })}
              >
                {HEIGHT_LABELS[height]}
              </button>
            )
          }
        </For>
      </Row>

      <Label>Quadros por segundo</Label>
      <Row>
        <For each={fpsList()}>
          {(fps) =>
            locked() && fps === 60 ? (
              <button
                type="button"
                class={chip()}
                onClick={goVip}
                use:floating={vipTip}
              >
                {fps} FPS <VipMark>VIP</VipMark>
              </button>
            ) : (
              <button
                type="button"
                class={chip({ active: current()?.fps === fps })}
                onClick={() => pick({ fps })}
              >
                {fps} FPS
              </button>
            )
          }
        </For>
      </Row>

      {/* Konkord: what VIP adds (only the streamer needs it) */}
      <Show when={locked()}>
        <Hint>
          1440p e 60 FPS são do VIP (clique neles para ver os planos). Quem
          assiste não precisa ter.
        </Hint>
      </Show>

      {/* Konkord: the browser copies every frame to memory, the desktop app
          captures on the graphics card */}
      <Show
        when={
          !(window as { native?: unknown }).native &&
          voice.streamFormatOptions().fps.includes(60)
        }
      >
        <Hint>
          No navegador, 1440p e 60 FPS pesam mais no PC. Se engasgar, use 1080p
          ou o app desktop (captura mais leve).
        </Hint>
      </Show>

      <Show when={voice.getEnabledScreenShareQualities().text}>
        <button
          type="button"
          class={chip({ active: voice.streamFormat() === "text" })}
          onClick={() => void voice.setStreamQuality("text")}
        >
          Modo texto (5 FPS, mais nítido para documentos)
        </button>
      </Show>

      {/* Konkord: changes apply right away, this just closes the menu */}
      <Actions>
        <button
          type="button"
          class={action({ primary: true })}
          onClick={() => props.onClose()}
        >
          Voltar
        </button>
      </Actions>
    </>
  );
}

export const Menu = styled("div", {
  base: {
    gridArea: "1/1",
    alignSelf: "end",
    justifySelf: "end",
    zIndex: 2,
    margin: "0 var(--gap-md) 44px 0",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",
    background: "var(--md-sys-color-surface-container-highest)",
    color: "var(--md-sys-color-on-surface)",
    boxShadow: "0 4px 16px #0008",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    minWidth: "260px",
    maxWidth: "min(360px, calc(100% - 2 * var(--gap-md)))",
    cursor: "default",
  },
});

export const Header = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    fontSize: "13px",
    fontWeight: 600,
  },
});

export const Close = styled("button", {
  base: {
    display: "inline-flex",
    border: "none",
    background: "transparent",
    color: "inherit",
    cursor: "pointer",
  },
});

export const Label = styled("div", {
  base: {
    marginTop: "var(--gap-sm)",
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

export const Hint = styled("div", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

/**
 * Konkord: opens Settings → VIP (ModalRenderer listens: importing the
 * modals here would load every one of them into the call's menu)
 */
export function openVipScreen() {
  window.dispatchEvent(new Event("konkord-open-vip"));
}

/** Konkord: the small mark on what VIP adds (1440p, 60 FPS) */
export const VipMark = styled("span", {
  base: {
    padding: "0 5px",
    borderRadius: "var(--borderRadius-full)",
    fontSize: "9px",
    fontWeight: 700,
    letterSpacing: ".04em",
    lineHeight: "15px",
    color: "#2a1a00",
    background: "linear-gradient(90deg, #ffd56a, #ffb02e)",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    // (8 numbers don't fit one line of the narrowest menu)
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
  },
});

const Actions = styled("div", {
  base: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "var(--gap-sm)",
    marginTop: "var(--gap-sm)",
  },
});

const action = cva({
  base: {
    minWidth: "72px",
    padding: "6px 14px",
    border: "none",
    borderRadius: "var(--borderRadius-md)",
    background: "transparent",
    color: "inherit",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color .15s ease-out",
    "&:hover": {
      background: "var(--md-sys-color-surface-container-high)",
    },
  },
  variants: {
    primary: {
      true: {
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover": {
          background:
            "color-mix(in srgb, var(--md-sys-color-primary) 85%, white)",
        },
      },
    },
  },
});

const Wrap = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
  },
});

const AppName = styled("span", {
  base: {
    maxWidth: "140px",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

/**
 * Konkord: the program is making sound right now
 */
const Playing = styled("span", {
  base: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    background: "currentColor",
    flexShrink: 0,
  },
});

// Konkord: a class on a plain button, the tooltip directive doesn't run on
// styled components (also the stream pickers' choices)
export const chip = cva({
  base: {
    flex: 1,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "4px",
    padding: "6px 10px",
    border: "1px solid var(--md-sys-color-outline-variant)",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    fontSize: "12px",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "background-color .15s ease-out",
    "&:hover": {
      background: "var(--md-sys-color-surface-container-high)",
    },
  },
  variants: {
    active: {
      true: {
        borderColor: "transparent",
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover": { background: "var(--md-sys-color-primary)" },
      },
    },
  },
});
