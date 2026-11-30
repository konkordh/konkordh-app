// Konkord (voice message): records a voice message with the
// microphone; the file goes out as a normal attachment (the draft's upload).
import { Show, createSignal, onCleanup } from "solid-js";

import { css } from "styled-system/css";

import { Button } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import {
  VOICE_MAX_MS,
  formatElapsed,
  pickVoiceMime,
  voiceFileName,
} from "./voiceMessage";

/**
 * The recorder's state and controls. The microphone is let go on send,
 * cancel, error and when the owner goes away.
 * @param onFile Gets the finished recording and the target given to start
 * (the file comes a moment after Send: by then the page may show another
 * conversation, so it goes where the recording began)
 */
export function createVoiceRecorder<T>(
  onFile: (file: File, target: T) => void,
) {
  const [startedAt, setStartedAt] = createSignal<number>();
  const [now, setNow] = createSignal(0);
  const [error, setError] = createSignal<string>();
  /** ends the current recording (true: hand the file over) */
  let finish: ((send: boolean) => void) | undefined;
  /** asking for the microphone: a second click waits */
  let asking = false;
  let errorTimer: ReturnType<typeof setTimeout> | undefined;
  /** the owner went away (a recording can't start any more) */
  let disposed = false;
  /** goes up on every start and cancel: a cancel while the browser asked
   * for the microphone (another conversation opened) stops that start */
  let round = 0;

  function fail(text: string) {
    setError(text);
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => setError(undefined), 6000);
  }

  /**
   * @param target Where the recording goes (handed back with the file)
   * @param deviceId The microphone chosen in the app's settings (ideal: a
   * missing one still records with the system's)
   */
  async function start(target: T, deviceId?: string) {
    if (finish || asking) return;
    setError(undefined);
    const mime =
      typeof MediaRecorder === "function"
        ? pickVoiceMime((type) => MediaRecorder.isTypeSupported(type))
        : undefined;
    if (!mime) return fail("Este navegador não grava áudio.");

    asking = true;
    const mine = ++round;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
      });
    } catch {
      return fail(
        "Sem acesso ao microfone. Libere o microfone e tente de novo.",
      );
    } finally {
      asking = false;
    }
    // (cancelled or gone while the browser asked)
    if (disposed || mine !== round)
      return stream.getTracks().forEach((track) => track.stop());

    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    let send = false;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - startedAt()! >= VOICE_MAX_MS) finish?.(true);
    }, 250);

    finish = (keep) => {
      finish = undefined;
      send = keep;
      clearInterval(timer);
      setStartedAt(undefined);
      if (recorder.state !== "inactive") recorder.stop();
      stream.getTracks().forEach((track) => track.stop());
    };
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      // stopped without Send/Cancel: the microphone went away (headset
      // switched, unplugged)
      if (finish) {
        finish(false);
        return fail("O microfone parou. Grave de novo.");
      }
      if (!send || !chunks.length) return;
      const type = recorder.mimeType || mime;
      onFile(
        new File(chunks, voiceFileName(type, new Date()), {
          type: type.split(";")[0],
        }),
        target,
      );
    };
    recorder.onerror = () => {
      finish?.(false);
      fail("A gravação parou por um erro. Tente de novo.");
    };

    recorder.start(1000);
    setNow(Date.now());
    setStartedAt(Date.now());
  }

  /** Escape cancels while recording */
  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape" && finish) {
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  }
  document.addEventListener("keydown", onKey, true);

  onCleanup(() => {
    disposed = true;
    finish?.(false);
    clearTimeout(errorTimer);
    document.removeEventListener("keydown", onKey, true);
  });

  return {
    recording: () => startedAt() !== undefined,
    elapsed: () => formatElapsed(now() - (startedAt() ?? now())),
    error,
    start,
    cancel: () => {
      round++;
      finish?.(false);
    },
    send: () => finish?.(true),
  };
}

/**
 * The bar shown while recording (and the short message when it can't)
 */
export function VoiceRecordingBar(props: {
  recorder: Omit<ReturnType<typeof createVoiceRecorder>, "start">;
}) {
  return (
    <Show when={props.recorder.recording() || props.recorder.error()}>
      <div class={bar} data-voice-recording role="status">
        <Show
          when={props.recorder.recording()}
          fallback={<span>{props.recorder.error()}</span>}
        >
          <span class={dot} />
          {/* (short: on a phone the longer text pushed Enviar to a second row) */}
          <span class={label}>Gravando {props.recorder.elapsed()}</span>
          <Button size="sm" variant="tonal" onPress={props.recorder.cancel}>
            Cancelar
          </Button>
          <Button size="sm" onPress={props.recorder.send}>
            <Symbol size={18}>send</Symbol> Enviar
          </Button>
        </Show>
      </div>
    </Show>
  );
}

const bar = css({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "var(--gap-md)",
  padding: "var(--gap-md)",
  margin: "var(--gap-md) 0",
  borderRadius: "var(--borderRadius-lg)",
  background: "var(--md-sys-color-primary-container)",
  color: "var(--md-sys-color-on-primary-container)",
});

const dot = css({
  width: "10px",
  height: "10px",
  flexShrink: 0,
  borderRadius: "50%",
  background: "var(--md-sys-color-error)",
});

const label = css({
  flexGrow: 1,
  minWidth: 0,
  fontVariantNumeric: "tabular-nums",
});
