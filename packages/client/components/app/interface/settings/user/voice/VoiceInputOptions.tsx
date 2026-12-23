import { createMemo, Show } from "solid-js";
import { useMediaDeviceSelect } from "solid-livekit-components";

import { Trans, useLingui } from "@lingui/solid/macro";

import { useSound } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { isVirtualSource } from "@revolt/rtc";
import { useState } from "@revolt/state";
import {
  CategoryButton,
  CategorySelectOption,
  Column,
  Slider,
  Symbol,
  Text,
} from "@revolt/ui";
import {
  canPickAudioOutput,
  shownDeviceId,
} from "@revolt/ui/components/features/voice/callCard/AudioDeviceMenu";

/**
 * Input options
 */
export function VoiceInputOptions() {
  const { limits } = useInstance();

  return (
    <Column>
      <CategoryButton.Group>
        <SelectInput kind="audioinput" />
        {/* Konkord: the call can't switch the output on Safari */}
        <Show when={canPickAudioOutput()}>
          <SelectInput kind="audiooutput" />
        </Show>
        <Show when={limits().video}>
          <SelectInput kind="videoinput" />
        </Show>
      </CategoryButton.Group>
      <VolumeSliders />
    </Column>
  );
}

/**
 * Select input device w/ type
 */
export function SelectInput(props: {
  kind: MediaDeviceKind;
  /** Konkord: called after the device changed */
  onChange?: (id: string) => void;
}) {
  const { t } = useLingui();
  const state = useState();
  const sound = useSound();
  const media = createMemo(() => useMediaDeviceSelect({ kind: props.kind }));

  const setKey = () =>
    props.kind === "videoinput"
      ? "preferredVideoDevice"
      : props.kind === "audioinput"
        ? "preferredAudioInputDevice"
        : "preferredAudioOutputDevice";

  const icon = () =>
    props.kind === "videoinput" ? (
      <Symbol>camera_video</Symbol>
    ) : props.kind === "audioinput" ? (
      <Symbol>mic</Symbol>
    ) : (
      <Symbol>speaker</Symbol>
    );

  const title = () =>
    props.kind === "videoinput" ? (
      <Trans>Select video input</Trans>
    ) : props.kind === "audioinput" ? (
      <Trans>Select audio input</Trans>
    ) : (
      <Trans>Select audio output</Trans>
    );

  // Konkord: a saved microphone / output that isn't in the list showed
  // nothing as picked; the call uses the default one then, shown as such
  const activeId = createMemo(() =>
    props.kind === "videoinput"
      ? (state.voice[setKey()] ?? "default")
      : shownDeviceId(state.voice[setKey()], media().devices()),
  );

  const devOpts = createMemo(() => {
    const opts: { [k in string]: CategorySelectOption } = {};
    const devs = media()
      .devices()
      // Filter out the virtual sink
      .filter((dev) => !isVirtualSource(dev.label))
      // Konkord: Windows' "communications" device is a second name for a
      // real one of the list (the menu of the call already leaves it out);
      // still shown to whoever picked it before, or the choice would show
      // nothing
      .filter(
        (dev) =>
          dev.deviceId !== "communications" || activeId() === "communications",
      );

    //Ensure default is at top
    let d = devs.find((d) => d.deviceId === "default");
    opts.default = { title: d?.label || t`Default` };

    for (d of devs)
      if (d.deviceId !== "default") opts[d.deviceId] = { title: d.label };
    return opts;
  });

  return (
    <CategoryButton.Select
      icon={icon()}
      title={title()}
      value={activeId()}
      options={devOpts()}
      onUpdate={(id) => {
        const mMedia = media();
        if (
          id === "default" ||
          mMedia.devices().find((d) => d.deviceId === id)
        ) {
          //Can't setActiveMediaDevice to "default" for video, only audio
          //But it can be applied on livekit init, so this choice will be remembered
          // Konkord: audio devices reach the call through Voice.applyDevice
          // (one switch at a time), switching here too restarted the mic twice
          if (props.kind === "videoinput" && id !== "default")
            mMedia.setActiveMediaDevice(id);
          const changed = id !== activeId();
          state.voice[setKey()] = id === "default" ? undefined : id;
          // Konkord: a soft "plim" on the output just picked
          if (changed && props.kind === "audiooutput")
            sound?.playOutputSwitch();
          props.onChange?.(id);
        }
      }}
    />
  );
}

/**
 * Select volume
 */
function VolumeSliders() {
  const state = useState();

  return (
    <Column>
      {/* Konkord: the sliders go to 300%, so the number says where 100% is */}
      <Text class="label">
        <Trans>Input Volume</Trans>
        {` · ${Math.round(state.voice.inputVolume * 100)}%`}
      </Text>
      <Slider
        min={0}
        max={3}
        step={0.1}
        value={state.voice.inputVolume}
        onInput={(event) =>
          (state.voice.inputVolume = event.currentTarget.value)
        }
        labelFormatter={(label) => (label * 100).toFixed(0) + "%"}
      />
      <Text class="label">
        <Trans>Output Volume</Trans>
        {` · ${Math.round(state.voice.outputVolume * 100)}%`}
      </Text>
      <Slider
        min={0}
        max={3}
        step={0.1}
        value={state.voice.outputVolume}
        onInput={(event) =>
          (state.voice.outputVolume = event.currentTarget.value)
        }
        labelFormatter={(label) => (label * 100).toFixed(0) + "%"}
      />
    </Column>
  );
}
