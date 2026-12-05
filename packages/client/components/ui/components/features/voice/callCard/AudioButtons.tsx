import { For, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { ContextMenu, ContextMenuButton } from "@revolt/app/menus/ContextMenu";
import { canShareScreen } from "@revolt/common/lib/browserSupport";
import { useInstance } from "@revolt/instance";
import { useVoice } from "@revolt/rtc";
import { cameraWithin } from "@revolt/rtc/cameraLimit";
import { activeDeafenKey } from "@revolt/rtc/deafenKey";
import { activeNoiseEngine } from "@revolt/rtc/VoiceProcessor";
import { useState } from "@revolt/state";
import {
  type CameraHeight,
  type NoiseSuppresionState,
  CAMERA_HEIGHTS,
} from "@revolt/state/stores/Voice";
import {
  dismissFloatingElements,
  keepFloatingOpen,
} from "@revolt/ui/components/floating";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { pushToTalkKeyName } from "@revolt/app/interface/settings/user/voice/PushToTalkOptions";

import {
  AudioDeviceMenu,
  canPickAudioOutput,
  deviceName,
  useAudioDeviceName,
  useAudioDevices,
} from "./AudioDeviceMenu";
import { CallButton } from "./CallButton";
import { StreamQualityOptions } from "./StreamQualityMenu";

type Size = "mini" | "xs" | "sm";

/**
 * Konkord: microphone button, showing the device in use (the arrow or a right
 * click changes it)
 */
export function MicButton(props: { size: Size }) {
  const voice = useVoice();
  const state = useState();
  const { t } = useLingui();
  const device = useAudioDeviceName("audioinput");

  // Konkord: the microphone test mutes you in the call, so show it as muted
  const testing = () => !!voice.micTest();
  const live = () => voice.microphone() && !testing();

  const tooltip = () => {
    if (!voice.speakingPermission) return t`Missing permission`;
    if (testing())
      return t`Muted while testing the microphone · click to end the test`;
    const action = voice.microphone() ? t`Mute` : t`Unmute`;
    // Konkord: say which key talks when push to talk is on
    const key = state.voice.pushToTalk
      ? pushToTalkKeyName(state.voice.pushToTalkKey)
      : undefined;
    // Konkord: and which key mutes when push to mute is on
    const muteKey =
      !state.voice.pushToTalk && state.voice.pushToMute
        ? pushToTalkKeyName(state.voice.pushToMuteKey)
        : undefined;
    const parts = [
      action,
      key && t`Push to talk: ${key}`,
      muteKey && `Aperte para mutar: ${muteKey}`,
      device(),
    ];
    return parts.filter(Boolean).join(" · ");
  };

  return (
    <CallButton
      size={props.size}
      off={!live()}
      disabled={!voice.speakingPermission}
      tooltip={tooltip()}
      onPress={() => (testing() ? voice.stopMicTest() : voice.toggleMute())}
      menu={() => <AudioDeviceMenu kind="audioinput" />}
      menuLabel={t`Microphone`}
    >
      <Show when={live()} fallback={<Symbol>mic_off</Symbol>}>
        <Symbol>mic</Symbol>
      </Show>
    </CallButton>
  );
}

/**
 * Konkord: deafen button, showing the output device (the arrow or a right
 * click changes it)
 */
export function DeafenButton(props: { size: Size }) {
  const voice = useVoice();
  const state = useState();
  const { t } = useLingui();
  const device = useAudioDeviceName("audiooutput");
  // Konkord: no device menu where the call can't switch the output (Safari)
  const pickOutput = canPickAudioOutput();

  const tooltip = () => {
    if (!voice.listenPermission) return t`Missing permission`;
    const action = voice.deafen() ? t`Undeafen` : t`Deafen`;
    const name = device();
    // Konkord: and the key that does the same, when there is one
    const key = pushToTalkKeyName(activeDeafenKey(state.voice));
    return [action, key && `Tecla: ${key}`, name].filter(Boolean).join(" · ");
  };

  return (
    <CallButton
      size={props.size}
      off={voice.deafen() || !voice.listenPermission}
      disabled={!voice.listenPermission}
      tooltip={tooltip()}
      onPress={() => voice.toggleDeafen()}
      menu={
        pickOutput ? () => <AudioDeviceMenu kind="audiooutput" /> : undefined
      }
      menuLabel={t`Output device`}
    >
      <Show
        when={voice.deafen() || !voice.listenPermission}
        fallback={<Symbol>headset</Symbol>}
      >
        <Symbol>headset_off</Symbol>
      </Show>
    </CallButton>
  );
}

/**
 * Konkord: noise suppression on / off, the arrow or a right click picks the
 * engine and strength
 */
export function NoiseButton(props: { size: Size; wide?: boolean }) {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <CallButton
      size={props.size}
      wide={props.wide}
      // Konkord: highlighted while on, so the state is visible at a glance
      on={voice.noiseSuppression()}
      tooltip={
        voice.noiseSuppression()
          ? t`Noise suppression: on · click to turn off`
          : t`Noise suppression: off · click to turn on`
      }
      onPress={() => voice.toggleNoiseSuppression()}
      menu={() => <NoiseMenu />}
      menuLabel={t`Noise suppression`}
    >
      {/* Konkord: sparkles = the AI cleaning the sound (filled while on) */}
      <Symbol fill={voice.noiseSuppression()}>auto_awesome</Symbol>
    </CallButton>
  );
}

/**
 * Konkord: hear yourself through the noise suppression (muted in the call
 * meanwhile)
 */
export function MicTestButton(props: { size: Size; wide?: boolean }) {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <Show when={voice.speakingPermission}>
      <CallButton
        size={props.size}
        wide={props.wide}
        on={!!voice.micTest()}
        tooltip={voice.micTest() ? t`Stop microphone test` : t`Test microphone`}
        onPress={() =>
          voice.micTest()
            ? voice.stopMicTest()
            : voice.startMicTest().catch((err) => {
                console.error("[konkord] mic test failed", err);
              })
        }
      >
        <Symbol>graphic_eq</Symbol>
      </CallButton>
    </Show>
  );
}

/**
 * Konkord: camera on / off; the arrow picks its largest picture (720p to 2K)
 */
export function CameraButton(props: { size: Size; wide?: boolean }) {
  const voice = useVoice();
  const { t } = useLingui();
  const { limits } = useInstance();

  return (
    <CallButton
      size={props.size}
      wide={props.wide}
      on={limits().video && voice.video()}
      disabled={!limits().video}
      tooltip={
        limits().video
          ? voice.video()
            ? t`Stop camera`
            : t`Start camera`
          : t`Coming soon! 👀`
      }
      onPress={() => {
        if (limits().video) voice.toggleCamera();
      }}
      menu={limits().video ? () => <CameraMenu /> : undefined}
      menuLabel="Qualidade da câmera"
    >
      <Symbol>{voice.video() ? "videocam" : "videocam_off"}</Symbol>
    </CallButton>
  );
}

/** Konkord: the names of the camera sizes */
const CAMERA_NAMES: Record<CameraHeight, string> = {
  720: "720p",
  1080: "1080p (Full HD)",
  1440: "1440p (2K)",
};

/**
 * Konkord: the camera's largest picture
 */
function CameraMenu() {
  const voice = useVoice();
  const state = useState();

  return (
    <NoiseContextMenu>
      <CameraDevices />
      <MenuTitle>Qualidade máxima da câmera</MenuTitle>
      <For each={CAMERA_HEIGHTS}>
        {(height) => (
          <ContextMenuButton
            icon={
              <Symbol size={16}>
                {state.voice.cameraHeight === height
                  ? "radio_button_checked"
                  : "radio_button_unchecked"}
              </Symbol>
            }
            _titleCase={false}
            onClick={() => void voice.setCameraHeight(height)}
          >
            {CAMERA_NAMES[height]}
          </ContextMenuButton>
        )}
      </For>
      <EngineNote>
        <Show
          when={voice.room() && voice.provider() !== "konkord"}
          fallback="Vai até onde a sua câmera chega. 2K gasta mais internet para você e para quem assiste."
        >
          Nesta chamada o servidor do Stoat aceita até{" "}
          {cameraWithin(voice.stoatCameraLimit()).height}p.
        </Show>
      </EngineNote>
    </NoiseContextMenu>
  );
}

/**
 * Konkord: the cameras, to pick one; a call moves to it at once (see
 * Voice.applyDevice). Nothing with a single camera, or before the camera was
 * allowed (they have no name until then)
 */
function CameraDevices() {
  const state = useState();
  const voice = useVoice();
  const cameras = useAudioDevices("videoinput");
  const named = () =>
    cameras().filter((camera) => camera.deviceId && camera.label);
  // (the first one is the system's: what is used when none was picked, or
  // when the one picked is not plugged in)
  const active = () => {
    const preferred = state.voice.preferredVideoDevice;
    return named().some((camera) => camera.deviceId === preferred)
      ? preferred
      : named()[0]?.deviceId;
  };

  return (
    <Show when={named().length > 1}>
      <MenuTitle>Câmera</MenuTitle>
      <CameraList>
        <For each={named()}>
          {(camera) => (
            <ContextMenuButton
              icon={
                <Symbol size={16}>
                  {camera.deviceId === active()
                    ? "radio_button_checked"
                    : "radio_button_unchecked"}
                </Symbol>
              }
              _titleCase={false}
              title={deviceName(camera.label)}
              onClick={() => {
                // picked again (it failed to start, taken by another
                // program): the call tries it again
                if (state.voice.preferredVideoDevice === camera.deviceId)
                  void voice.applyDevice("videoinput", camera.deviceId);
                else state.voice.preferredVideoDevice = camera.deviceId;
              }}
            >
              {deviceName(camera.label)}
            </ContextMenuButton>
          )}
        </For>
      </CameraList>
    </Show>
  );
}

const CameraList = styled("div", {
  base: {
    display: "contents",

    // long camera names are cut, the full name is in the item's tooltip
    "& a span": {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
      minWidth: 0,
    },
  },
});

/**
 * Konkord: start sharing; while sharing, a click opens the stream menu
 * (switch window, resolution and frame rate, programs' sound, stop)
 */
export function ShareButton(props: {
  size: Size;
  disabled?: boolean;
  wide?: boolean;
}) {
  const voice = useVoice();
  const { t } = useLingui();
  // Konkord: no screen capture in this browser (the iPhone and the iPad
  // before iOS 27, Android): the button stays off and says why
  const unsupported = !canShareScreen();

  return (
    <CallButton
      size={props.size}
      wide={props.wide}
      on={voice.screenshare()}
      disabled={props.disabled || unsupported}
      tooltip={
        unsupported
          ? "Este aparelho não transmite a tela: transmita pelo computador"
          : props.disabled
            ? t`Coming soon! 👀`
            : voice.screenshare()
              ? "Transmissão: trocar janela, qualidade ou encerrar"
              : t`Share screen`
      }
      onPress={() => void voice.toggleScreenshare()}
      menu={voice.screenshare() ? () => <ShareMenu /> : undefined}
      menuLabel="Opções da transmissão"
      menuOnPress
    >
      <Show when={voice.screenshare()} fallback={<Symbol>screen_share</Symbol>}>
        <Symbol>stop_screen_share</Symbol>
      </Show>
    </CallButton>
  );
}

/**
 * Konkord: our running stream's options, with stopping it last
 */
function ShareMenu() {
  const voice = useVoice();

  return (
    // stays open while picking, closes on a click outside / Esc
    <ShareContextMenu on:click={keepFloatingOpen}>
      <MenuTitle>Transmissão</MenuTitle>
      <ShareOptions>
        <StreamQualityOptions onClose={dismissFloatingElements} />
      </ShareOptions>
      <ContextMenuButton
        icon={<Symbol size={16}>stop_screen_share</Symbol>}
        _titleCase={false}
        destructive
        onClick={() => {
          dismissFloatingElements();
          void voice.toggleScreenshare();
        }}
      >
        Encerrar transmissão
      </ContextMenuButton>
    </ShareContextMenu>
  );
}

const ShareContextMenu = styled(ContextMenu, {
  base: {
    width: "320px",
    maxWidth: "calc(100vw - 32px)",
  },
});

const ShareOptions = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "0 var(--gap-lg) var(--gap-md)",
  },
});

const ENGINES: NoiseSuppresionState[] = [
  "dpdfnet",
  "enhanced",
  "browser",
  "disabled",
];

/**
 * Konkord: noise suppression engine and strength, changed live in the call
 */
function NoiseMenu() {
  const { voice } = useState();

  const name = (engine: NoiseSuppresionState) =>
    engine === "dpdfnet" ? (
      <Trans>AI max (DPDFNet2)</Trans>
    ) : engine === "enhanced" ? (
      <Trans>Light (RNNoise)</Trans>
    ) : engine === "browser" ? (
      <Trans>Browser</Trans>
    ) : (
      <Trans>Disabled</Trans>
    );

  return (
    // stays open while picking and dragging, closes on a click outside / Esc
    <NoiseContextMenu on:click={keepFloatingOpen}>
      <MenuTitle>
        <Trans>Noise suppression</Trans>
      </MenuTitle>
      <For each={ENGINES}>
        {(engine) => (
          <ContextMenuButton
            icon={
              <Symbol size={16}>
                {voice.noiseSupression === engine ||
                (engine === "dpdfnet" && voice.noiseSupression === "deepfilter")
                  ? "radio_button_checked"
                  : "radio_button_unchecked"}
              </Symbol>
            }
            _titleCase={false}
            onClick={() => (voice.noiseSupression = engine)}
          >
            {name(engine)}
          </ContextMenuButton>
        )}
      </For>
      {/* Konkord: the level picked didn't load here (it used to
          leave the call without suppression, telling nobody) */}
      <Show
        when={
          voice.noiseSupression !== "disabled" && activeNoiseEngine().failed
        }
      >
        <EngineNote>
          O supressor não carregou neste aparelho: sua voz vai sem supressão.
          Tente o do navegador.
        </EngineNote>
      </Show>
      {/* Konkord: say when the AI isn't the one running yet / here */}
      <Show
        when={
          (voice.noiseSupression === "dpdfnet" ||
            voice.noiseSupression === "deepfilter") &&
          activeNoiseEngine().engine !== "dpdfnet" &&
          activeNoiseEngine().engine
        }
      >
        <EngineNote>
          <Show
            when={activeNoiseEngine().loadingDpdfnet}
            fallback={
              <Trans>
                This computer couldn't keep up with the AI, using Lightweight
              </Trans>
            }
          >
            <Trans>Loading the AI… using Lightweight meanwhile</Trans>
          </Show>
        </EngineNote>
      </Show>
      <Show
        when={
          voice.noiseSupression === "dpdfnet" ||
          voice.noiseSupression === "deepfilter" ||
          voice.noiseSupression === "enhanced"
        }
      >
        <ContextMenuButton
          icon={
            <Symbol size={16}>
              {voice.noiseGate ? "check_box" : "check_box_outline_blank"}
            </Symbol>
          }
          _titleCase={false}
          onClick={() => (voice.noiseGate = !voice.noiseGate)}
        >
          <Trans>Silence between words (noise gate)</Trans>
        </ContextMenuButton>
      </Show>
    </NoiseContextMenu>
  );
}

const NoiseContextMenu = styled(ContextMenu, {
  base: {
    width: "280px",
    maxWidth: "calc(100vw - 32px)",
  },
});

const EngineNote = styled("div", {
  base: {
    padding: "0 var(--gap-lg) var(--gap-sm)",
    fontSize: "12px",
    color: "var(--md-sys-color-on-surface-variant)",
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
