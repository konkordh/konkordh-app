import {
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  onCleanup,
} from "solid-js";
import { Motion, Presence } from "solid-motionone";

import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { Trans } from "@lingui/solid/macro";
import { useClientLifecycle } from "@revolt/client";
import { State, TransitionType } from "@revolt/client/Controller";

import { KonkordMark, Ripple, Symbol, typography } from "@revolt/ui";

import {
  pageOutdated,
  pendingUpdate,
  updating,
} from "../../../../src/serviceWorkerInterface";

const isMacOS = navigator.platform.startsWith("Mac");
const isNative = !!window.native;

export function Titlebar() {
  // Konkord: the desktop app sends its settings a moment after the page
  // starts; the first loading screen came before them and kept no title bar
  // (no minimise or close). Read them again until they arrive
  const [desktop, setDesktop] = createSignal(
    isNative ? window.desktopConfig?.get() : undefined,
  );
  if (isNative && !desktop()) {
    const started = Date.now();
    const wait = setInterval(() => {
      const got = window.desktopConfig?.get();
      if (got || Date.now() - started > 15_000) {
        clearInterval(wait);
        if (got) {
          setDesktop(got);
          setIsMaximised(got.windowState?.isMaximised ?? false);
        }
      }
    }, 50);
    onCleanup(() => clearInterval(wait));
  }
  const customFrame = () => isNative && !!desktop()?.customFrame;

  const [isMaximised, setIsMaximised] = createSignal(
    desktop()?.windowState?.isMaximised ?? false,
  );
  // Konkord: also on the loading screens before the app (no client yet):
  // only the window's buttons then
  const lifecycle = useClientLifecycle()?.lifecycle;

  function isDisconnected() {
    // Konkord: not during the first load, the loading screen covers it
    // (it painted the title bar blue for no reason)
    return (
      !!lifecycle &&
      lifecycle.loadedOnce() &&
      [
        State.Connecting,
        State.Disconnected,
        State.Reconnecting,
        State.Offline,
      ].includes(lifecycle.state())
    );
  }

  function maximise() {
    window.native.maximise();
    setIsMaximised((t) => !t);
  }

  // Konkord: the title bar shares the side columns' tone, and the content
  // pane gets a rounded corner under it (see Interface's Content); without
  // that the darker sidebar showed as a square block below the bar
  const frameBar = () => customFrame() && !isDisconnected();
  createEffect(() => {
    if (frameBar())
      document.documentElement.setAttribute("data-konkord-titlebar", "");
    else document.documentElement.removeAttribute("data-konkord-titlebar");
  });

  return (
    <Presence>
      <Show when={customFrame() || isDisconnected()}>
        <Motion.div
          initial={{ height: 0 }}
          animate={{ height: "29px" }}
          exit={{ height: 0 }}
        >
          <Base disconnected={isDisconnected()}>
            <Title
              macos={isMacOS}
              style={{
                "-webkit-user-select": "none",
                "-webkit-app-region": "drag",
              }}
            >
              {/* Konkord: our symbol and name instead of Stoat's wordmark */}
              <KonkordMark size={18} />
              <span class={css({ fontWeight: 600, fontSize: "14px" })}>
                Konkordh
              </span>{" "}
              <Show when={import.meta.env.DEV}>
                <Symbol size={16}>build</Symbol>
              </Show>
            </Title>
            <DragHandle
              macos={isMacOS && isNative}
              style={{
                "-webkit-user-select": "none",
                "-webkit-app-region": "drag",
              }}
            >
              <Switch>
                {/* Konkord: the loading screen says it on the first load */}
                <Match
                  when={
                    lifecycle?.state() === State.Connecting &&
                    lifecycle?.loadedOnce()
                  }
                >
                  <Trans>Connecting…</Trans>
                </Match>
                {/* <Match when={lifecycle?.state() === State.Connected}>Connected</Match> */}
                <Match when={lifecycle?.state() === State.Disconnected}>
                  <Trans>Disconnected</Trans>
                  <a
                    onClick={() =>
                      lifecycle?.transition({
                        type: TransitionType.Retry,
                      })
                    }
                  >
                    <strong>
                      {" "}
                      <Trans>(reconnect now)</Trans>
                    </strong>
                  </a>
                </Match>
                <Match when={lifecycle?.state() === State.Reconnecting}>
                  <Trans>Reconnecting</Trans>
                </Match>
                <Match when={lifecycle?.state() === State.Offline}>
                  <Trans>Device is offline</Trans>
                  <a
                    onClick={() =>
                      lifecycle?.transition({
                        type: TransitionType.Retry,
                      })
                    }
                    style={{
                      "-webkit-app-region": "no-drag",
                    }}
                  >
                    <strong>
                      {" "}
                      <Trans>(reconnect now)</Trans>
                    </strong>
                  </a>
                </Match>
              </Switch>
              <Show when={pendingUpdate() && pageOutdated()}>
                {" "}
                <div
                  style={{
                    "-webkit-app-region": "no-drag",
                  }}
                >
                  {/* Konkord: a button of the normal size stuck out of the
                      29 px bar and was cut by the window's top */}
                  {/* Konkord: says so at once; no-drag on the
                      button itself too, so a click is never a window drag */}
                  <UpdatePill
                    type="button"
                    disabled={updating()}
                    style={{ "-webkit-app-region": "no-drag" }}
                    onClick={() => pendingUpdate()?.()}
                  >
                    <Show when={updating()} fallback={<Trans>Update</Trans>}>
                      <Trans>Updating…</Trans>
                    </Show>
                  </UpdatePill>
                </div>
              </Show>
            </DragHandle>
            <Show when={isNative && !isMacOS}>
              <Action onClick={window.native.minimise}>
                <Ripple />
                <Symbol size={20}>minimize</Symbol>
              </Action>
              <Action onClick={maximise}>
                <Ripple />
                <Show
                  when={isMaximised()}
                  fallback={<Symbol size={20}>expand_content</Symbol>}
                >
                  <Symbol size={20}>collapse_content</Symbol>
                </Show>
              </Action>
              <Action onClick={window.native.close}>
                <Ripple />
                <Symbol size={20}>close</Symbol>
              </Action>
            </Show>
          </Base>
        </Motion.div>
      </Show>
    </Presence>
  );
}

const Base = styled("div", {
  base: {
    flexShrink: 0,
    height: "29px",
    userSelect: "none",

    display: "flex",
    alignItems: "center",

    fill: "var(--md-sys-color-on-surface)",
  },
  variants: {
    disconnected: {
      true: {
        color: "var(--md-sys-color-on-primary-container)",
        background: "var(--md-sys-color-primary-container)",
      },
      // Konkord: the side columns' tone, so bar and sidebar read as one frame
      // around the content
      false: {
        color: "var(--md-sys-color-outline)",
        background: "var(--konkord-pane-low)",
      },
    },
  },
});

const Title = styled("div", {
  base: {
    display: "flex",
    // Konkord: the theme's sizes come in a second stylesheet,
    // a moment after the bar shows: until then the symbol sat on the edge
    gap: "var(--gap-md, 8px)",
    alignItems: "center",
    paddingInlineStart: "var(--gap-md, 8px)",

    color: "var(--md-sys-color-on-surface)",
    ...typography.raw({ class: "title", size: "small" }),
  },
  variants: {
    macos: {
      true: {
        order: 1,
        paddingInlineEnd: "var(--gap-md)",
      },
    },
  },
});

const UpdatePill = styled("button", {
  base: {
    height: "21px",
    padding: "0 10px",
    border: "none",
    borderRadius: "11px",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "12px",
    fontWeight: 600,
    lineHeight: 1,
    color: "var(--md-sys-color-on-primary)",
    background: "var(--md-sys-color-primary)",
    transition: "filter .12s ease-out, transform .2s ease-out",
    // Konkord: a few soft pulses when it shows up, one more
    // on hover. The hover's is on its own layer, so leaving the button
    // doesn't start the first ones over
    position: "relative",
    animation: "konkordPulseRing 1.5s ease-out 0.4s 4",
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: "inherit",
      pointerEvents: "none",
    },
    "&:hover:not(:disabled)": {
      filter: "brightness(1.1)",
      transform: "scale(1.04)",
    },
    "&:hover:not(:disabled)::after": {
      animation: "konkordPulseRing .7s ease-out",
    },
    "&:disabled": { cursor: "progress", filter: "none", opacity: 0.85, animation: "none" },
    "@media (prefers-reduced-motion: reduce)": {
      animation: "none",
      "&:hover:not(:disabled)": { transform: "none" },
      "&:hover:not(:disabled)::after": { animation: "none" },
    },
  },
});

const DragHandle = styled("div", {
  base: {
    flexGrow: 1,
    height: "100%",

    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "center",
    paddingInlineStart: "var(--gap-md)",

    ...typography.raw({ class: "label", size: "large" }),
  },
  variants: {
    macos: {
      true: {
        marginInlineStart: "70px",
      },
    },
  },
});

const Action = styled("a", {
  base: {
    cursor: "pointer",
    position: "relative",

    display: "grid",
    placeItems: "center",

    height: "100%",
    aspectRatio: "3/2",
  },
});
