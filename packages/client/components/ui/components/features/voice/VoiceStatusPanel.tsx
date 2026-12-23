import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, Match, on, Show, Switch } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { KonkordVoiceBadge } from "./KonkordVoiceBadge";
import {
  CameraButton,
  MicTestButton,
  NoiseButton,
  ShareButton,
} from "./callCard/AudioButtons";
import { CallButton } from "./callCard/CallButton";
import { CallQualityBars } from "./callCard/CallQuality";
import { useStatusPanelPresence } from "./statusPanelPresence";

/**
 * Konkord: call status and controls at the bottom of the channel sidebar,
 * always reachable while in a call (the floating window only shows for streams)
 */
export function VoiceStatusPanel() {
  const voice = useVoice();
  const state = useState();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLingui();

  useStatusPanelPresence();

  // Konkord: in another group, the messages or the friends,
  // nothing said a click on these lines goes back to the call: there they
  // become a button that says so
  const away = () => {
    const path = voice.channel()?.path;
    return !!path && !location.pathname.startsWith(path);
  };

  // Konkord: looking at the call and moved to another one (or moving), the
  // page goes along; it stayed on the old call, empty, offering to join it
  let lastPath: string | undefined;
  createEffect(
    on(
      () => voice.channel()?.path,
      (path) => {
        // (between two calls there is a moment in none)
        if (!path) return;
        if (lastPath && lastPath !== path && location.pathname === lastPath)
          navigate(path);
        lastPath = path;
      },
    ),
  );

  const openCall = () => {
    navigate(voice.channel()?.path ?? "");
    state.appDrawer()?.setShown(true);
  };

  return (
    <Show when={voice.channel()}>
      {(channel) => (
        <Panel>
          <Card>
            <Row>
              <CallQualityBars />
              <button
                type="button"
                class={info({ away: away() })}
                onClick={openCall}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: t`Return to voice channel`,
                  },
                }}
              >
                <span class={lines}>
                  <Status connected={voice.state() === "CONNECTED"}>
                    <Switch fallback={<Trans>Connecting…</Trans>}>
                      <Match when={voice.state() === "CONNECTED" && away()}>
                        <Trans>Back to the call</Trans>
                      </Match>
                      <Match when={voice.state() === "CONNECTED"}>
                        <Trans>Voice connected</Trans>
                      </Match>
                      <Match when={voice.state() === "RECONNECTING"}>
                        <Trans>Reconnecting</Trans>
                      </Match>
                    </Switch>
                  </Status>
                  <span class={where}>
                    {channel().name}
                    <Show when={channel().server?.name}>
                      {(server) => <> / {server()}</>}
                    </Show>
                  </span>
                </span>
                <Show when={away()}>
                  <Symbol size={20}>arrow_forward</Symbol>
                </Show>
              </button>
              <KonkordVoiceBadge
                route={
                  voice.provider() === "konkord"
                    ? "konkord"
                    : voice.onFallback()
                      ? "fallback"
                      : "stoat"
                }
                size={18}
              />
              <CallButton
                size="xs"
                ghost
                tooltip={t`End call`}
                onPress={() => voice.disconnect()}
              >
                <Symbol>call_end</Symbol>
              </CallButton>
            </Row>
            {/* Konkord: mic and headphones live in the user bar below */}
            <Controls>
              <NoiseButton size="xs" wide />
              <MicTestButton size="xs" wide />
              <CameraButton size="xs" wide />
              <ShareButton size="xs" wide />
            </Controls>
          </Card>
        </Panel>
      )}
    </Show>
  );
}

// Konkord: a slightly lifted box on the sidebar (Fluxer's "in voice chat")
const Panel = styled("div", {
  base: {
    flexShrink: 0,
    // Konkord: spans the server list and the channel list (see Sidebar); the
    // right edge lines up with the channel list's card (8px), and no own
    // background (it showed as a dark box over the theme's gradient)
    padding: "0 8px var(--gap-sm) var(--gap-sm)",

    _phone: {
      width: "auto",
      paddingRight: "var(--gap-sm)",
    },
  },
});

const Card = styled("div", {
  base: {
    "--konkord-call-bar": "var(--md-sys-color-surface-container)",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    padding: "10px",
    borderRadius: "10px",
    background: "var(--md-sys-color-surface-container)",
    // Konkord: same edge as the user bar below
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent)",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Controls = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    minWidth: 0,
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    minWidth: 0,
  },
});

// Konkord: classes on plain elements, the tooltip directive doesn't run on
// styled components
const info = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
    flexGrow: 1,
    minWidth: 0,
    // (the lines stay where they were, the box grows around them)
    margin: "-5px 0",
    padding: "5px 8px",
    borderRadius: "8px",
    border: "1px solid transparent",
    color: "inherit",
    textAlign: "start",
    lineHeight: 1.2,
    cursor: "pointer",
    transition: "background 120ms ease-out, border-color 120ms ease-out",

    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
    },
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "1px",
    },
  },
  variants: {
    away: {
      true: {
        background: "color-mix(in srgb, #3ecf8e 14%, transparent)",
        borderColor: "color-mix(in srgb, #3ecf8e 40%, transparent)",

        "& .material-symbols-outlined": { color: "#3ecf8e" },
        "&:hover": {
          background: "color-mix(in srgb, #3ecf8e 24%, transparent)",
        },
      },
    },
  },
});

const lines = css({
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  minWidth: 0,
});

const Status = styled("span", {
  base: {
    fontSize: "13px",
    fontWeight: 600,
    color: "var(--md-sys-color-tertiary)",
  },
  variants: {
    connected: {
      true: { color: "#3ecf8e" },
    },
  },
});

const where = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
