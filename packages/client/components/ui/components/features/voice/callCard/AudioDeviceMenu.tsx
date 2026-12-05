import { For, Show, createMemo, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { supportsAudioOutputSelection } from "livekit-client";
import { styled } from "styled-system/jsx";

import { ContextMenu, ContextMenuButton } from "@revolt/app/menus/ContextMenu";
// (the sounds alone: the client's index brings every modal and the whole app)
import { useSound } from "@revolt/client/Sounds";
import { isVirtualSource } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

type AudioKind = "audioinput" | "audiooutput";

/**
 * Konkord: whether the call's sound can be sent to another device here.
 * LiveKit switches it with setSinkId and turns that off on Safari (only
 * <audio> has it there, from 18.4, and Web Audio doesn't), where the switch
 * did nothing: the output choice is hidden there and follows the system
 */
export function canPickAudioOutput() {
  return supportsAudioOutputSelection();
}

/**
 * Konkord: one device list for the whole app, so a menu opens already filled
 * (opening empty and growing afterwards pushed it off screen)
 */
const [allDevices, setAllDevices] = createSignal<MediaDeviceInfo[]>([]);
let listening = false;

function refreshDevices() {
  navigator.mediaDevices
    ?.enumerateDevices()
    .then(setAllDevices)
    .catch(() => {});
}

/**
 * Konkord: devices of one kind (the cameras too), kept up to date as headsets
 * come and go (labels only show up once the permission was given, as in a
 * call)
 */
export function useAudioDevices(kind: MediaDeviceKind) {
  if (!listening && navigator.mediaDevices) {
    listening = true;
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
  }
  // labels appear once permission is given, re-read on every new user
  refreshDevices();

  return createMemo(() =>
    allDevices().filter(
      (device) =>
        device.kind === kind &&
        !isVirtualSource(device.label) &&
        // Windows' communications device is a second name for a real one
        device.deviceId !== "communications",
    ),
  );
}

/**
 * Konkord: "Default - Speakers (TX610 Headsets) (4c4a:4255)" → "Speakers (TX610 Headsets)"
 */
export function deviceName(label: string) {
  return label
    .replace(/^(Default|Padrão|Communications|Comunicações)\s+-\s+/i, "")
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "")
    .trim();
}

/**
 * Konkord: the device to show as picked. A saved one that isn't plugged in
 * (or whose id changed) is not in the list: the call uses the default one
 * meanwhile (Voice.applyDevice), so that is the one shown, or nothing showed
 * as picked at all. The saved one stays: plugged back, the
 * call returns to it.
 */
export function shownDeviceId(
  saved: string | undefined,
  devices: readonly { deviceId: string }[],
) {
  const id = saved ?? "default";
  return devices.length && !devices.some((device) => device.deviceId === id)
    ? "default"
    : id;
}

function preferredKey(kind: AudioKind) {
  return kind === "audioinput"
    ? "preferredAudioInputDevice"
    : "preferredAudioOutputDevice";
}

/**
 * Konkord: name of the device the call uses for this kind
 */
export function useAudioDeviceName(kind: AudioKind) {
  const state = useState();
  const devices = useAudioDevices(kind);

  return () => {
    const id = state.voice[preferredKey(kind)] ?? "default";
    const label =
      devices().find((device) => device.deviceId === id)?.label ||
      devices().find((device) => device.deviceId === "default")?.label;
    return label ? deviceName(label) : undefined;
  };
}

/**
 * Konkord: right click menu on the microphone / headphone buttons to pick the device
 */
export function AudioDeviceMenu(props: { kind: AudioKind }) {
  const state = useState();
  const sound = useSound();
  const { t } = useLingui();
  // eslint-disable-next-line solid/reactivity
  const devices = useAudioDevices(props.kind);
  const active = () =>
    shownDeviceId(state.voice[preferredKey(props.kind)], devices());

  const title = (device: MediaDeviceInfo) => {
    const name = deviceName(device.label || device.deviceId);
    return device.deviceId === "default" ? t`System default (${name})` : name;
  };

  return (
    <Menu>
      <MenuTitle>
        <Show
          when={props.kind === "audioinput"}
          fallback={<Trans>Output device</Trans>}
        >
          <Trans>Input device</Trans>
        </Show>
      </MenuTitle>
      <For each={devices()}>
        {(device) => (
          <ContextMenuButton
            icon={
              <Symbol size={16}>
                {device.deviceId === active()
                  ? "radio_button_checked"
                  : "radio_button_unchecked"}
              </Symbol>
            }
            _titleCase={false}
            title={title(device)}
            onClick={() => {
              const changed = device.deviceId !== active();
              state.voice[preferredKey(props.kind)] =
                device.deviceId === "default" ? undefined : device.deviceId;
              if (changed && props.kind === "audiooutput")
                sound?.playOutputSwitch();
            }}
          >
            {title(device)}
          </ContextMenuButton>
        )}
      </For>
    </Menu>
  );
}

const Menu = styled(ContextMenu, {
  base: {
    width: "max-content",
    maxWidth: "min(360px, calc(100vw - 32px))",

    // long device names are cut, the full name is in the item's tooltip
    "& a span": {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
      minWidth: 0,
    },
  },
});

const MenuTitle = styled("div", {
  base: {
    padding: "var(--gap-sm) var(--gap-lg)",
    fontSize: "11px",
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});
