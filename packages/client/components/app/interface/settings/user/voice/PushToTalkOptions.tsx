import { Show, createSignal, onCleanup } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";

import { activeDeafenKey } from "@revolt/rtc/deafenKey";
import { pushToTalkReachNote } from "@revolt/rtc/pushToTalkReach";
import {
  pushToTalkReach,
  recordingPushToTalkKey,
  setRecordingPushToTalkKey,
} from "@revolt/rtc/state";
import { useState } from "@revolt/state";
import { CategoryButton, Checkbox, Column, Text } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: readable name of a push to talk key ("KeyV" → "V")
 */
export function pushToTalkKeyName(code?: string) {
  if (!code) return undefined;
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num " + code.slice(6);
  if (code.startsWith("Mouse")) return "Mouse " + code.slice(5);
  return code
    .replace(/(Left|Right)$/, " $1")
    .replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * Konkord: push to talk switch and key; with push to talk off, push to mute
 * (hold a key to talk in a game without being heard here)
 */
export function PushToTalkOptions() {
  const { voice } = useState();
  const { t } = useLingui();

  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());

  /**
   * Take the next key / extra mouse button as the push to talk (or push to
   * mute) key (Esc cancels)
   */
  // Konkord: which key is being chosen (the deafen row says so on its own)
  const [recording, setRecording] = createSignal<"talk" | "mute" | "deafen">();
  // a deafen key equal to the key that talks or mutes does nothing
  const deafenClash = () =>
    !!voice.deafenKey &&
    !activeDeafenKey({
      deafenKey: voice.deafenKey,
      pushToTalk: voice.pushToTalk,
      pushToTalkKey: voice.pushToTalkKey,
      pushToMute: voice.pushToMute,
      pushToMuteKey: voice.pushToMuteKey,
    });

  function record(mode: "talk" | "mute" | "deafen" = "talk") {
    stop?.();
    setRecording(mode);
    setRecordingPushToTalkKey(true);

    const finish = (code?: string) => {
      if (code && mode === "talk") voice.pushToTalkKey = code;
      if (code && mode === "mute") voice.pushToMuteKey = code;
      if (code && mode === "deafen") voice.deafenKey = code;
      stop?.();
    };
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish(e.code === "Escape" ? undefined : e.code);
    };
    const onMouse = (e: MouseEvent) => {
      // left / right click keep working (to cancel by clicking elsewhere)
      const code =
        e.button === 1
          ? "Mouse3"
          : e.button === 3
            ? "Mouse4"
            : e.button === 4
              ? "Mouse5"
              : undefined;
      if (!code) return;
      e.preventDefault();
      // the press that picks the key isn't also a press of it (the deafen
      // key would toggle at once)
      e.stopPropagation();
      finish(code);
    };

    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onMouse, true);
    stop = () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouse, true);
      setRecordingPushToTalkKey(false);
      stop = undefined;
    };
  }

  const reachNote = () =>
    voice.pushToTalk || voice.pushToMute
      ? pushToTalkReachNote(pushToTalkReach())
      : undefined;

  return (
    <Column>
      <Text class="title">
        <Trans>Push to talk</Trans>
      </Text>
      <Show when={reachNote()}>
        <Text class="label">{reachNote()}</Text>
      </Show>
      <CategoryButton.Group>
        <CategoryButton
          icon="blank"
          action={<Checkbox checked={voice.pushToTalk} />}
          onClick={() => {
            voice.pushToTalk = !voice.pushToTalk;
            if (voice.pushToTalk && !voice.pushToTalkKey) record();
          }}
          description={
            <Trans>
              Your microphone only sends while you hold the key. In the desktop
              app it also works while another window (a game) has focus.
            </Trans>
          }
        >
          <Trans>Use push to talk</Trans>
        </CategoryButton>
        <Show when={voice.pushToTalk}>
          <CategoryButton
            icon="blank"
            action="edit"
            onClick={() => record("talk")}
            description={
              recordingPushToTalkKey()
                ? t`Press a key or an extra mouse button… (Esc cancels)`
                : t`Click to choose another key`
            }
          >
            <Trans>
              Key:{" "}
              {pushToTalkKeyName(voice.pushToTalkKey) ?? t`none, click to set`}
            </Trans>
          </CategoryButton>
        </Show>
      </CategoryButton.Group>
      {/* Konkord: push to mute only in the desktop app (Voice.pushToMuteHere) */}
      <Show when={!voice.pushToTalk && window.native?.setPushToTalkKey}>
        <CategoryButton.Group>
          <CategoryButton
            icon="blank"
            action={<Checkbox checked={voice.pushToMute} />}
            onClick={() => {
              voice.pushToMute = !voice.pushToMute;
              if (voice.pushToMute && !voice.pushToMuteKey) record("mute");
            }}
            description="Segure a tecla para fechar o microfone aqui: fale no chat de voz do jogo sem ser ouvido na chamada. No app do desktop funciona com o jogo em primeiro plano."
          >
            Usar aperte para mutar
          </CategoryButton>
          <Show when={voice.pushToMute}>
            <CategoryButton
              icon="blank"
              action="edit"
              onClick={() => record("mute")}
              description={
                recordingPushToTalkKey()
                  ? t`Press a key or an extra mouse button… (Esc cancels)`
                  : t`Click to choose another key`
              }
            >
              Tecla:{" "}
              {pushToTalkKeyName(voice.pushToMuteKey) ??
                "nenhuma, clique para escolher"}
            </CategoryButton>
          </Show>
        </CategoryButton.Group>
      </Show>
      <CategoryButton.Group>
        <CategoryButton
          icon="blank"
          action="edit"
          onClick={() => record("deafen")}
          description={
            recordingPushToTalkKey() && recording() === "deafen"
              ? t`Press a key or an extra mouse button… (Esc cancels)`
              : deafenClash()
                ? "Essa tecla já fala ou muta: escolha outra para ensurdecer."
                : "Um toque ensurdece, outro volta a ouvir (não precisa segurar). No app do desktop funciona com o jogo em primeiro plano."
          }
        >
          Tecla para ensurdecer:{" "}
          {pushToTalkKeyName(voice.deafenKey) ??
            "nenhuma, clique para escolher"}
        </CategoryButton>
        <Show when={voice.deafenKey}>
          <CategoryButton
            icon="blank"
            action={<Symbol>close</Symbol>}
            onClick={() => (voice.deafenKey = undefined)}
            description="O botão de ensurdecer da chamada continua funcionando."
          >
            Tirar a tecla de ensurdecer
          </CategoryButton>
        </Show>
      </CategoryButton.Group>
    </Column>
  );
}
