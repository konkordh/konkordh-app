import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { CallQualityBars } from "./CallQuality";

export function VoiceCallCardStatus(props: { pip?: boolean }) {
  const voice = useVoice();
  const { t } = useLingui();

  const symbol = () => {
    switch (voice.state()) {
      case "CONNECTED":
        return "wifi_tethering";
      case "CONNECTING":
        return "wifi_tethering";
      case "DISCONNECTED":
        return "wifi_tethering_error";
      case "RECONNECTING":
        return "wifi_tethering";
      default:
        return "";
    }
  };

  const text = () => {
    switch (voice.state()) {
      case "CONNECTED":
        return t`Connected`;
      case "CONNECTING":
        return t`Connecting`;
      case "DISCONNECTED":
        return t`Disconnected`;
      case "RECONNECTING":
        return t`Reconnecting`;
      default:
        return "";
    }
  };

  // Konkord: "connected" said nothing while in the call:
  // the signal bars then (a click opens the connection panel); the status
  // only while connecting, reconnecting or disconnected
  return (
    <Show
      when={voice.state() !== "CONNECTED"}
      fallback={
        <div class={status({ status: "CONNECTED", pip: props.pip })}>
          <CallQualityBars size={20} />
        </div>
      }
    >
      <Status pip={props.pip} symbol={symbol()} text={text()} />
    </Show>
  );
}

function Status(props: { pip?: boolean; symbol: string; text: string }) {
  const voice = useVoice();
  return (
    // Konkord: a plain element, the tooltip directive doesn't run on styled ones
    <div
      class={status({ status: voice.state(), pip: props.pip })}
      use:floating={{ tooltip: { placement: "top", content: props.text } }}
    >
      <Symbol>{props.symbol}</Symbol>
      {/* Konkord: only while it is not connected (then the signal bars) */}
      <Label>{props.text}</Label>
    </div>
  );
}

const Label = styled("div", {
  base: {
    paddingLeft: "var(--gap-md)",
  },
});

const status = cva({
  base: {
    flexShrink: 0,

    display: "flex",
    justifyContent: "center",
    zIndex: 1,

    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
  },
  variants: {
    status: {
      READY: {},
      CONNECTED: {
        color: "var(--md-sys-color-primary)",
        // Konkord: only the signal bars here, no text to cut short; hidden
        // overflow cut the button's edge off (20px for a finger on a phone)
        overflow: "visible",
      },
      CONNECTING: {
        color: "var(--md-sys-color-outline)",
      },
      DISCONNECTED: {
        color: "var(--md-sys-color-error)",
      },
      RECONNECTING: {
        color: "var(--md-sys-color-outline)",
      },
    },
    pip: {
      true: {
        position: "absolute",
        left: "var(--gap-md)",
        top: "var(--gap-md)",
      },
    },
  },
});
