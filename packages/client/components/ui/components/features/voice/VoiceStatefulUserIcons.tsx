import { Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";

import { callGames } from "@revolt/rtc/games/session";
import { useState } from "@revolt/state";

import { Symbol } from "../../utils/Symbol";

/**
 * Component that shows user voice status icons populated with client state
 */
export function VoiceStatefulUserIcons(props: {
  userId: string;
  muted?: boolean;
  deafened?: boolean;
  camera?: boolean;
  screenshare?: boolean;
}) {
  const { t } = useLingui();
  const state = useState();

  const isMuted = () =>
    state.voice.getUserMuted(props.userId) ? "by-user" : props.muted || false;

  return (
    <>
      <Show when={isMuted()}>
        <Symbol
          size={16}
          color={
            isMuted() === "by-user" ? "var(--md-sys-color-error)" : undefined
          }
          use:floating={{
            tooltip:
              isMuted() === "by-user"
                ? {
                    placement: "top",
                    content: t`You muted this user.`,
                  }
                : undefined,
          }}
        >
          mic_off
        </Symbol>
      </Show>
      {/* Konkord: their
          sound effects silenced. (A volume changed showed a speaker here
          too; night: not needed, it looked like a sound state) */}
      <Show when={state.voice.getUserEffectsMuted(props.userId)}>
        <Symbol
          size={16}
          color="var(--md-sys-color-error)"
          use:floating={{
            tooltip: {
              placement: "top",
              content: "Você silenciou os efeitos sonoros desta pessoa.",
            },
          }}
        >
          music_off
        </Symbol>
      </Show>
      <Show when={props.deafened}>
        <Symbol size={16}>headset_off</Symbol>
      </Show>
      {/* Konkord: this viewer left the person's video out (camera and stream) */}
      <Show when={state.voice.getUserVideoHidden(props.userId)}>
        <Symbol
          size={16}
          color="var(--md-sys-color-error)"
          use:floating={{
            tooltip: {
              placement: "top",
              content: "Você ocultou a câmera e a tela desta pessoa.",
            },
          }}
        >
          videocam_off
        </Symbol>
      </Show>
      <Show when={props.camera}>
        <Symbol size={16}>camera_video</Symbol>
      </Show>
      <Show when={props.screenshare}>
        <Symbol size={16}>screen_share</Symbol>
      </Show>
      {/* Konkord: playing a game in our call */}
      <Show when={callGames.playing(props.userId)}>
        <Symbol
          size={16}
          use:floating={{
            tooltip: { placement: "top", content: t`Playing Minesweeper` },
          }}
        >
          sports_esports
        </Symbol>
      </Show>
    </>
  );
}
