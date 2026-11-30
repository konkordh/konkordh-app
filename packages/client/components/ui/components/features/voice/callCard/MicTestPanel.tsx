import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { SelectInput } from "@revolt/app/interface/settings/user/voice/VoiceInputOptions";
import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Button, Text } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { canPickAudioOutput } from "./AudioDeviceMenu";

/**
 * Konkord: microphone test while in a call. Nobody in the call hears you while
 * it runs; your microphone plays back on the selected output so you can check
 * how you sound, and the meter shows what the microphone picks up.
 */
export function MicTestPanel() {
  const voice = useVoice();
  const state = useState();
  const { t } = useLingui();
  const [level, setLevel] = createSignal(0);
  let ref: HTMLDivElement | undefined;

  const audio = new Audio();
  audio.autoplay = true;
  let context: AudioContext | undefined;
  let frame = 0;

  createEffect(() => {
    const stream = voice.micTest();
    audio.srcObject = stream ?? null;

    cancelAnimationFrame(frame);
    void context?.close();
    context = undefined;
    if (!stream) return;

    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);

    const draw = () => {
      analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const sample of buffer) sum += sample * sample;
      // -60 dBFS .. 0 dBFS mapped to 0..1
      const db = 20 * Math.log10(Math.sqrt(sum / buffer.length) || 1e-6);
      setLevel(Math.min(1, Math.max(0, (db + 60) / 60)));
      frame = requestAnimationFrame(draw);
    };
    draw();
  });

  // play back on the chosen output device
  createEffect(() => {
    const sinkId = state.voice.preferredAudioOutputDevice ?? "";
    const element = audio as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    element.setSinkId?.(sinkId).catch(() => {});
  });

  // ESC or a click outside ends the test
  onMount(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && voice.stopMicTest();
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      // the call buttons (test / mute) handle the test themselves
      if (
        ref?.contains(target) ||
        (target as Element).closest?.("[data-call-controls]")
      )
        return;
      voice.stopMicTest();
    };
    document.addEventListener("keydown", onKey);
    // after the click that opened the panel
    setTimeout(() => document.addEventListener("pointerdown", onPointer));
    onCleanup(() => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    });
  });

  onCleanup(() => {
    cancelAnimationFrame(frame);
    void context?.close();
    audio.srcObject = null;
  });

  return (
    <Panel ref={ref} onClick={(e) => e.stopPropagation()}>
      <Header>
        <Symbol>graphic_eq</Symbol>
        <Text class="title" size="small">
          {t`Microphone test`}
        </Text>
      </Header>
      <Text class="body" size="small">
        {t`You are muted in the call while testing. Talk and listen to yourself.`}
      </Text>
      <Meter>
        <MeterFill style={{ width: `${Math.round(level() * 100)}%` }} />
      </Meter>
      <SelectInput
        kind="audioinput"
        onChange={() => void voice.restartMicTest()}
      />
      {/* Konkord: the call can't switch the output on Safari */}
      <Show when={canPickAudioOutput()}>
        <SelectInput kind="audiooutput" />
      </Show>
      <Button size="sm" variant="tonal" onPress={() => voice.stopMicTest()}>
        {t`Stop test`}
      </Button>
    </Panel>
  );
}

const Panel = styled("div", {
  base: {
    position: "absolute",
    bottom: "calc(100% + var(--gap-md))",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 10,
    width: "340px",
    maxWidth: "calc(100vw - 32px)",

    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-lg)",

    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-surface-container-high)",
    color: "var(--md-sys-color-on-surface)",
    boxShadow: "0 8px 24px #0006",
  },
});

const Header = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-sm)",
  },
});

const Meter = styled("div", {
  base: {
    height: "8px",
    borderRadius: "var(--borderRadius-full)",
    background: "var(--md-sys-color-surface-container-highest)",
    overflow: "hidden",
  },
});

const MeterFill = styled("div", {
  base: {
    height: "100%",
    borderRadius: "inherit",
    background: "var(--konkord-speaking, #23a55a)",
    transition: "width 50ms linear",
  },
});
