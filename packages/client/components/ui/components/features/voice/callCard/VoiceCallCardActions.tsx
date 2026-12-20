import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { canShareScreen } from "@revolt/common/lib/browserSupport";
import { useInstance } from "@revolt/instance";
import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { KonkordVoiceBadge } from "../KonkordVoiceBadge";

import {
  CameraButton,
  DeafenButton,
  MicButton,
  MicTestButton,
  NoiseButton,
  ShareButton,
} from "./AudioButtons";
import { CallButton } from "./CallButton";

export function VoiceCallCardActions(props: { size: "mini" | "xs" | "sm" }) {
  /** the mini call window (over a chat): fewer, smaller buttons */
  const small = () => props.size !== "sm";
  const voice = useVoice();
  const state = useState();
  const navigate = useNavigate();
  const { t } = useLingui();
  const { limits } = useInstance();
  const device = useDevice();
  const phone = () => device.layout() === "phone";

  return (
    <Actions compact={small()} mini={props.size === "mini"}>
      {/* Konkord: no voice badge on the small card */}
      <Show when={props.size !== "mini"}>
        <KonkordVoiceBadge
          route={
            voice.provider() === "konkord"
              ? "konkord"
              : voice.onFallback()
                ? "fallback"
                : "stoat"
          }
          size={20}
        />
      </Show>
      <Show when={small()}>
        <CallButton
          size={props.size}
          ghost
          // Konkord: the small window says it opens it too
          tooltip={
            props.size === "mini"
              ? t`Back to the call (or double-click the window)`
              : t`Return to voice channel`
          }
          onPress={() => {
            navigate(voice.channel()?.path ?? "");
            state.appDrawer()?.setShown(true);
          }}
        >
          <Symbol>arrow_top_left</Symbol>
        </CallButton>
      </Show>
      <Show when={!small() && voice.layout() === "collapsed"}>
        <CallButton
          size={props.size}
          ghost
          tooltip={t`Restore call window`}
          onPress={() => voice.toggleLayout("collapsed")}
        >
          <Symbol>unfold_more</Symbol>
        </CallButton>
      </Show>
      {/* Konkord: device name in the tooltip, the arrow changes it */}
      <MicButton size={props.size} />
      <DeafenButton size={props.size} />
      {/* Konkord: the mini call window (in another channel) keeps only the
          essentials so the buttons fit inside it */}
      <Show when={!small()}>
        <NoiseButton size={props.size} />
        {/* Konkord: a phone's screen fits five buttons and the hang up in
            one row: the microphone test stays in Settings > Voice, and the
            share button goes when the phone can't share its screen anyway */}
        <Show when={!phone()}>
          <MicTestButton size={props.size} />
        </Show>
        <CameraButton size={props.size} />
        <Show when={!phone() || canShareScreen()}>
          <ShareButton size={props.size} disabled={!limits().video} />
        </Show>
      </Show>
      <CallButton
        size={props.size}
        danger
        tooltip={t`End call`}
        onPress={() => voice.disconnect()}
      >
        <Symbol fill>call_end</Symbol>
      </CallButton>
    </Actions>
  );
}

// Konkord: one dark bar holding square buttons (like Fluxer / Discord)
const Actions = styled("div", {
  base: {
    "--konkord-call-bar": "var(--md-sys-color-surface-container-low)",
    flexShrink: 0,
    gap: "8px",
    padding: "8px",
    zIndex: 2,

    display: "flex",
    alignItems: "center",
    width: "fit-content",
    justifyContent: "center",
    alignSelf: "center",

    borderRadius: "16px",
    background: "var(--konkord-call-bar)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
    boxShadow: "0 8px 24px #0008",

    // Konkord: never wider than a phone's screen (a very narrow one gets a
    // second row instead of buttons out of reach)
    _phone: {
      gap: "6px",
      padding: "6px",
      maxWidth: "100%",
      flexWrap: "wrap",
    },
    // (the buttons get smaller there too, see CallButton; 6 px above and
    // below, or the menu arrows reach the connection bars over the bar)
    "@media (max-width: 380px)": {
      gap: "4px",
      padding: "6px 4px",
    },
  },
  variants: {
    compact: {
      true: {
        gap: "6px",
        padding: "6px",
        maxWidth: "100%",
        borderRadius: "12px",
      },
    },
    mini: {
      true: {
        gap: "6px",
        padding: "3px 6px",
        borderRadius: "9px",
        boxShadow: "0 4px 12px #0006",
        // Konkord: see-through over the video
        background:
          "color-mix(in srgb, var(--konkord-call-bar) 55%, transparent)",
        backdropFilter: "blur(6px)",
      },
    },
  },
});
