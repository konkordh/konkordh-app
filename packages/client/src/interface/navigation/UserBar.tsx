import { Match, Show, Switch, createSignal } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { pushToTalkKeyName } from "@revolt/app/interface/settings/user/voice/PushToTalkOptions";
import { useUser } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useVoice } from "@revolt/rtc";
import { cosmeticsOf } from "@revolt/rtc/cosmetics";
import { activeDeafenKey } from "@revolt/rtc/deafenKey";
import { useState } from "@revolt/state";
import { Avatar, UserStatus } from "@revolt/ui";
import {
  AudioDeviceMenu,
  canPickAudioOutput,
} from "@revolt/ui/components/features/voice/callCard/AudioDeviceMenu";
import { CallButton } from "@revolt/ui/components/features/voice/callCard/CallButton";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { UserMenu } from "./servers/UserMenu";

/**
 * Konkord: you at the bottom of the sidebar (like Fluxer / Discord): your
 * status (click for the status menu), mic and headphones (also before
 * joining a call) and the settings
 */
export function UserBar() {
  const user = useUser();
  const voice = useVoice();
  const state = useState();
  const { openModal } = useModals();
  const { t } = useLingui();
  const [anchor, setAnchor] = createSignal<HTMLDivElement>();

  const inCall = () => !!voice.room();
  // Konkord: in a call whose channel takes away "Falar" nothing goes out: the
  // button showed the microphone open all the same
  const noSpeak = () => inCall() && !voice.speakingPermission;
  const light = () => !!state.settings.getValue("konkord:cosmetics_hover_only");
  const deafenKeyName = () => pushToTalkKeyName(activeDeafenKey(state.voice));
  // Konkord: no output menu where the call can't switch it (Safari)
  const pickOutput = canPickAudioOutput();

  function toggleMic() {
    if (inCall()) return void voice.toggleMute();
    // before a call: what the call starts with
    if (state.voice.deafen) {
      state.voice.deafen = false;
      state.voice.micOn = true;
    } else {
      state.voice.micOn = !state.voice.micOn;
    }
  }

  function toggleDeafen() {
    if (inCall()) return void voice.toggleDeafen();
    state.voice.deafen = !state.voice.deafen;
  }

  return (
    <Show when={user()}>
      {(me) => (
        <Bar>
          <Me ref={setAnchor}>
            <Avatar
              size={32}
              // Konkord: standing still (animated photos play
              // in the call and on a hovered member, not everywhere)
              src={me().avatarURL}
              fallback={me().username}
              holepunch="bottom-right"
              overlay={<UserStatus.Graphic status={me().presence} />}
              // Konkord: my own decoration (still; plays with the pointer on it)
              decoration={cosmeticsOf(me().id)?.decoration}
              interactive
            />
            <Names>
              <Name>{me().displayName ?? me().username}</Name>
              <Sub>
                <Show
                  when={me().status?.text}
                  fallback={
                    <Switch fallback={<Trans>Online</Trans>}>
                      <Match when={me().presence === "Idle"}>
                        <Trans>Idle</Trans>
                      </Match>
                      <Match when={me().presence === "Focus"}>
                        <Trans>Focus</Trans>
                      </Match>
                      <Match when={me().presence === "Busy"}>
                        <Trans>Do Not Disturb</Trans>
                      </Match>
                      <Match when={me().presence === "Invisible"}>
                        <Trans>Invisible</Trans>
                      </Match>
                    </Switch>
                  }
                >
                  {me().status!.text}
                </Show>
              </Sub>
            </Names>
          </Me>
          <UserMenu anchor={anchor} placement="top-start" />
          <CallButton
            size="xs"
            ghost
            off={noSpeak() || !voice.microphone()}
            disabled={noSpeak()}
            tooltip={
              noSpeak()
                ? "Sem permissão para falar neste canal"
                : voice.microphone()
                  ? t`Mute`
                  : t`Unmute`
            }
            onPress={toggleMic}
            contextMenu={() => <AudioDeviceMenu kind="audioinput" />}
          >
            <Symbol>
              {!noSpeak() && voice.microphone() ? "mic" : "mic_off"}
            </Symbol>
          </CallButton>
          <CallButton
            size="xs"
            ghost
            off={voice.deafen()}
            tooltip={[
              voice.deafen() ? t`Undeafen` : t`Deafen`,
              // Konkord: and the key that does the same, when there is one
              deafenKeyName() && `Tecla: ${deafenKeyName()}`,
            ]
              .filter(Boolean)
              .join(" · ")}
            onPress={toggleDeafen}
            contextMenu={
              pickOutput
                ? () => <AudioDeviceMenu kind="audiooutput" />
                : undefined
            }
          >
            <Symbol>{voice.deafen() ? "headset_off" : "headset"}</Symbol>
          </CallButton>
          {/* Konkord: light mode at hand, for weaker PCs */}
          <CallButton
            size="xs"
            ghost={!light()}
            on={light()}
            tooltip={
              light()
                ? t`Light mode on: animations move only under the mouse`
                : t`Light mode: animations move only under the mouse`
            }
            onPress={() =>
              state.settings.setValue("konkord:cosmetics_hover_only", !light())
            }
          >
            <Symbol>eco</Symbol>
          </CallButton>
          <CallButton
            size="xs"
            ghost
            tooltip={t`Settings`}
            onPress={() => openModal({ type: "settings", config: "user" })}
          >
            <Symbol>settings</Symbol>
          </CallButton>
        </Bar>
      )}
    </Show>
  );
}

const Bar = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "2px",
    height: "52px",
    // Konkord: right edge lines up with the channel list's card (8px)
    margin: "0 8px var(--gap-sm) var(--gap-sm)",
    padding: "0 6px",
    borderRadius: "10px",
    background: "var(--md-sys-color-surface-container)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent)",
    // Konkord: spans the server list and the channel list (see Sidebar)

    _phone: {
      marginRight: "var(--gap-sm)",
    },
  },
});

const Me = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexGrow: 1,
    minWidth: 0,
    padding: "4px",
    borderRadius: "8px",
    cursor: "pointer",
    transition: "background-color .12s ease-out",

    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
    },
  },
});

const Names = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    lineHeight: 1.25,
  },
});

const Name = styled("span", {
  base: {
    fontSize: "14px",
    fontWeight: 600,
    color: "var(--md-sys-color-on-surface)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});

const Sub = styled("span", {
  base: {
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});
