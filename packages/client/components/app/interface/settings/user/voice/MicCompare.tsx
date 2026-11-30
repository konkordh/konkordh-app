import { For, Show, createSignal, onCleanup } from "solid-js";

import { RNNoiseNode } from "livekit-rnnoise-processor";
import { css, cva } from "styled-system/css";

import { CONFIGURATION } from "@revolt/common";
import { createDpdfnetNode } from "@revolt/rtc/dpdfnet/node";
import { useState } from "@revolt/state";
import { defaultNoiseSuppression } from "@revolt/state/stores/Voice";
import { Button } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/** Konkord: how long the test recording is */
const RECORD_SECONDS = 5;
const SAMPLE_RATE = 48_000;

type Option = {
  id: "disabled" | "enhanced" | "dpdfnet";
  name: string;
  weight: string;
  removes: string;
};

const OPTIONS: Option[] = [
  {
    id: "disabled",
    name: "Sem supressor",
    weight: "Nenhum peso",
    removes: "Passa todo o barulho do ambiente",
  },
  {
    id: "enhanced",
    name: "Leve",
    weight: "Muito leve (~1% do processador)",
    removes: "Tira ruído constante: ventilador, chiado, ar-condicionado",
  },
  {
    id: "dpdfnet",
    name: "IA",
    weight: "Mais pesado (até ~1/3 de um núcleo enquanto você fala)",
    removes: "Tira quase tudo: teclado, cachorro, conversa ao fundo",
  },
];

/**
 * Konkord: record a few seconds of the microphone and hear them again
 * without noise suppression, with the light one and with the AI one, to
 * pick the one that sounds best (and know which is lighter on this
 * computer)
 */
export function MicCompare() {
  const { voice } = useState();
  const [phase, setPhase] = createSignal<"idle" | "recording" | "ready">(
    "idle",
  );
  const [left, setLeft] = createSignal(RECORD_SECONDS);
  const [level, setLevel] = createSignal(0);
  const [playing, setPlaying] = createSignal<Option["id"]>();
  const [loading, setLoading] = createSignal<Option["id"]>();
  const [error, setError] = createSignal("");
  let recording: AudioBuffer | undefined;
  let stopPlayback: (() => void) | undefined;
  let stopRecording: (() => void) | undefined;

  onCleanup(() => {
    stopPlayback?.();
    stopRecording?.();
  });

  async function record() {
    stopPlayback?.();
    setError("");
    let stream: MediaStream;
    const open = (deviceId?: ConstrainDOMString) =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId,
          echoCancellation: true,
          // the comparison does the suppression itself
          noiseSuppression: false,
          autoGainControl: voice.autoGainControl,
        },
      });
    try {
      const picked = voice.preferredAudioInputDevice;
      // (the microphone picked is unplugged: the system's one, as in a call;
      // it used to say "check the permission")
      stream = await (picked
        ? open({ exact: picked }).catch(() => open())
        : open());
    } catch {
      setError("Não deu para abrir o microfone. Confira a permissão.");
      return;
    }

    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    const total = RECORD_SECONDS * context.sampleRate;
    let length = 0;
    setPhase("recording");
    setLeft(RECORD_SECONDS);

    // eslint-disable-next-line prefer-const -- set once the end is known, below
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(deadline);
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      stopRecording = undefined;
    };
    stopRecording = finish;

    // what was recorded becomes the test clip (also if the microphone
    // stops early: unplugged, or the recording runs late)
    const done = () => {
      // once (the deadline, the track ending and the last chunk race)
      if (!stopRecording) return;
      finish();
      const size = Math.min(total, length);
      if (size < context.sampleRate) {
        setLevel(0);
        setPhase("idle");
        setError("O microfone parou antes de gravar. Tente de novo.");
        return;
      }
      const buffer = new AudioBuffer({
        length: size,
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 1,
      });
      const data = buffer.getChannelData(0);
      let at = 0;
      for (const chunk of chunks) {
        data.set(chunk.subarray(0, Math.min(chunk.length, size - at)), at);
        at += chunk.length;
        if (at >= size) break;
      }
      recording = buffer;
      setLevel(0);
      setPhase("ready");
    };
    deadline = setTimeout(done, (RECORD_SECONDS + 2) * 1000);
    stream.getAudioTracks()[0]?.addEventListener("ended", done, { once: true });

    processor.onaudioprocess = (event) => {
      if (!stopRecording) return;
      const input = event.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));
      length += input.length;
      let sum = 0;
      for (const sample of input) sum += sample * sample;
      const db = 20 * Math.log10(Math.sqrt(sum / input.length) || 1e-6);
      setLevel(Math.min(1, Math.max(0, (db + 60) / 60)));
      setLeft(Math.max(0, Math.ceil((total - length) / context.sampleRate)));
      if (length >= total) done();
    };
    source.connect(processor);
    // the processor only runs while connected to the output (it writes
    // silence there)
    processor.connect(context.destination);
  }

  async function play(option: Option["id"]) {
    stopPlayback?.();
    if (!recording) return;
    setError("");
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const sinkId = voice.preferredAudioOutputDevice;
    const withSink = context as AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (sinkId) await withSink.setSinkId?.(sinkId).catch(() => {});

    let dispose = () => {};
    let input: AudioNode = context.destination;
    try {
      if (option !== "disabled") {
        setLoading(option);
        let engine: AudioNode;
        if (option === "dpdfnet") {
          const created = await createDpdfnetNode(context, () =>
            setError("A IA não deu conta neste aparelho: use o leve."),
          );
          engine = created.node;
          dispose = created.dispose;
        } else {
          await RNNoiseNode.loadModule(
            context,
            CONFIGURATION.RNNOISE_WORKLET_CDN_URL,
          );
          engine = new RNNoiseNode(context);
        }
        // same low cut as the call (rumble and handling noise)
        // (the call's: VoiceProcessor.ts; it was 80 Hz here, so the
        // comparison sounded thinner than the call does)
        const highpass = new BiquadFilterNode(context, {
          type: "highpass",
          frequency: 50,
          Q: Math.SQRT1_2,
        });
        highpass.connect(engine);
        engine.connect(context.destination);
        input = highpass;
      }
    } catch {
      setLoading();
      dispose();
      void context.close();
      setError("Não deu para carregar esse supressor agora.");
      return;
    }
    setLoading();

    const source = new AudioBufferSourceNode(context, { buffer: recording });
    source.connect(input);
    const stop = () => {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // already ended
      }
      dispose();
      void context.close();
      setPlaying();
      stopPlayback = undefined;
    };
    stopPlayback = stop;
    source.onended = stop;
    setPlaying(option);
    source.start();
  }

  // Konkord: the same one a new user starts with (light on Safari, untested)
  const recommended = () => defaultNoiseSuppression();
  const current = () =>
    voice.noiseSupression === "deepfilter" ? "dpdfnet" : voice.noiseSupression;

  return (
    <div class={layout}>
      <p class={note}>
        Grave {RECORD_SECONDS} segundos falando normalmente (de preferência com
        algum barulho por perto) e ouça como fica com cada supressor.
      </p>
      <div class={row}>
        <Button
          size="sm"
          variant={phase() === "recording" ? "tonal" : "filled"}
          isDisabled={phase() === "recording"}
          onPress={() => void record()}
        >
          <Symbol>mic</Symbol>
          {phase() === "recording"
            ? `Gravando… ${left()} s`
            : phase() === "ready"
              ? "Gravar de novo"
              : `Gravar ${RECORD_SECONDS} segundos`}
        </Button>
        <Show when={phase() === "recording"}>
          <div class={meter}>
            <div
              class={meterFill}
              style={{ width: `${Math.round(level() * 100)}%` }}
            />
          </div>
        </Show>
      </div>

      <Show when={phase() === "ready"}>
        <div class={list}>
          <For each={OPTIONS}>
            {(option) => (
              <div class={card({ active: current() === option.id })}>
                <div class={info}>
                  <strong>
                    {option.name}
                    <Show when={recommended() === option.id}>
                      <span class={badge}>recomendado para este aparelho</span>
                    </Show>
                    <Show when={current() === option.id}>
                      <span class={badge}>em uso</span>
                    </Show>
                  </strong>
                  <span>{option.removes}</span>
                  <span class={weight}>{option.weight}</span>
                </div>
                <Button
                  size="sm"
                  variant="tonal"
                  onPress={() =>
                    playing() === option.id
                      ? stopPlayback?.()
                      : void play(option.id)
                  }
                >
                  <Symbol>
                    {playing() === option.id ? "stop" : "play_arrow"}
                  </Symbol>
                  {loading() === option.id
                    ? "Carregando…"
                    : playing() === option.id
                      ? "Parar"
                      : "Ouvir"}
                </Button>
                <Show when={current() !== option.id}>
                  <Button
                    size="sm"
                    variant="text"
                    onPress={() => (voice.noiseSupression = option.id)}
                  >
                    Usar este
                  </Button>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={error()}>
        <p class={errorText}>{error()}</p>
      </Show>
    </div>
  );
}

const layout = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-md)",
});

const note = css({
  fontSize: "13px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const row = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  // Konkord: a finger's size on a phone
  _phone: { flexWrap: "wrap", "& > button": { minHeight: "44px" } },
});

const meter = css({
  flex: 1,
  height: "8px",
  borderRadius: "var(--borderRadius-full)",
  background: "var(--md-sys-color-surface-container-highest)",
  overflow: "hidden",
});

const meterFill = css({
  height: "100%",
  background: "var(--md-sys-color-primary)",
  transition: "width .08s linear",
});

const list = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-sm)",
});

const card = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",
    border: "1px solid var(--md-sys-color-outline-variant)",
    // Konkord: on a phone the text takes the whole line and the buttons go
    // below it, side by side (beside the text, it was squeezed one word per
    // line, one letter per line at 320 px)
    _phone: {
      flexWrap: "wrap",
      gap: "var(--gap-sm)",
      // (too narrow for both, at 320 px: "Usar este" gets its own line)
      "& > button": {
        flex: "1 1 auto",
        whiteSpace: "nowrap",
        minHeight: "44px",
      },
    },
  },
  variants: {
    active: {
      true: {
        borderColor: "var(--md-sys-color-primary)",
        background: "var(--md-sys-color-primary-container)",
      },
    },
  },
});

const info = css({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  fontSize: "13px",
  "& strong": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--gap-sm)",
    fontSize: "14px",
  },
  _phone: { flexBasis: "100%" },
});

const weight = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const badge = css({
  fontSize: "11px",
  fontWeight: 500,
  padding: "1px 8px",
  whiteSpace: "nowrap",
  borderRadius: "var(--borderRadius-full)",
  background: "var(--md-sys-color-surface-container-highest)",
});

const errorText = css({
  fontSize: "13px",
  color: "var(--md-sys-color-error)",
});
