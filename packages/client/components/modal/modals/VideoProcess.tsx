import { type JSX, Show, createSignal, onCleanup } from "solid-js";

import { css } from "styled-system/css";

import { Dialog, humanFileSize } from "@revolt/ui";
import { Slider } from "@revolt/ui/components/design/Slider";

import { onEscape } from "..";
import type { CropProcessOptions } from "./CropProcess";
import { PLANS, maxSeconds, outputSize } from "./videoGif/encode";
import { cropBox, encodeInWorker, grabFrames } from "./videoGif/frames";

/**
 * Konkord: a video picked for an avatar, banner, icon or emoji becomes an
 * animated GIF: choose the stretch (up to 6 s, 4 s for emojis), drag and
 * zoom the framing, and it is made to fit the upload limit on its own
 */
export function videoProcess(options: CropProcessOptions) {
  return (
    files: File[],
    resolve: (files: File[] | null) => void,
    maxSize: number | undefined,
  ): JSX.Element => {
    const objectUrl = URL.createObjectURL(files[0]);
    const limit = maxSize ?? 4_000_000;
    const longest = maxSeconds(maxSize);
    const size = outputSize(options.ratio, maxSize);

    const [duration, setDuration] = createSignal(0);
    const [videoSize, setVideoSize] = createSignal({ width: 16, height: 9 });
    const [start, setStart] = createSignal(0);
    const [length, setLength] = createSignal(3);
    const [zoom, setZoom] = createSignal(1);
    const [center, setCenter] = createSignal({ x: 0.5, y: 0.5 });
    const [step, setStep] = createSignal<"edit" | "working" | "done">("edit");
    const [status, setStatus] = createSignal("");
    const [result, setResult] = createSignal<{
      file: File;
      url: string;
      fits: boolean;
    }>();
    const [error, setError] = createSignal("");

    let video!: HTMLVideoElement;
    let frame!: HTMLDivElement;

    onCleanup(() => {
      URL.revokeObjectURL(objectUrl);
      const made = result();
      if (made) URL.revokeObjectURL(made.url);
    });

    const box = () =>
      cropBox(
        videoSize().width,
        videoSize().height,
        options.ratio,
        zoom(),
        center().x,
        center().y,
      );

    // the preview loops over the chosen stretch
    function keepInStretch() {
      if (step() !== "edit") return;
      if (
        video.currentTime < start() ||
        video.currentTime > start() + length()
      ) {
        video.currentTime = start();
      }
    }

    function onLoaded() {
      setDuration(video.duration);
      setVideoSize({ width: video.videoWidth, height: video.videoHeight });
      setLength(Math.min(3, longest, video.duration));
      video.play().catch(() => {});
    }

    // dragging the frame moves the framing
    function onPointerDown(event: PointerEvent) {
      if (step() !== "edit") return;
      frame.setPointerCapture(event.pointerId);
      const rect = frame.getBoundingClientRect();
      const from = { x: event.clientX, y: event.clientY };
      const startBox = box();
      const startCenter = {
        x: startBox.x + startBox.width / 2,
        y: startBox.y + startBox.height / 2,
      };
      const move = (moveEvent: PointerEvent) =>
        setCenter({
          x: startCenter.x + (moveEvent.clientX - from.x) / rect.width,
          y: startCenter.y + (moveEvent.clientY - from.y) / rect.height,
        });
      const up = () => {
        frame.removeEventListener("pointermove", move);
        frame.removeEventListener("pointerup", up);
        // keep the centre where the box really is (it stops at the edges)
        const placed = box();
        setCenter({
          x: placed.x + placed.width / 2,
          y: placed.y + placed.height / 2,
        });
      };
      frame.addEventListener("pointermove", move);
      frame.addEventListener("pointerup", up);
    }

    async function make() {
      setStep("working");
      setError("");
      try {
        const frames = await grabFrames(
          video,
          box(),
          size,
          start(),
          length(),
          (done) => setStatus(`Lendo o vídeo… ${Math.round(done * 100)}%`),
        );
        setStatus("Gerando a animação…");
        const made = await encodeInWorker(frames, limit, (index) =>
          setStatus(
            index === 0
              ? "Gerando a animação…"
              : `Diminuindo para caber no limite… (tentativa ${index + 1} de ${PLANS.length})`,
          ),
        );
        const previous = result();
        if (previous) URL.revokeObjectURL(previous.url);
        const file = new File([made.bytes as BlobPart], "animado.gif", {
          type: "image/gif",
        });
        setResult({ file, url: URL.createObjectURL(file), fits: made.fits });
        setStep("done");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStep("edit");
      }
      video.currentTime = start();
      video.play().catch(() => {});
    }

    onEscape(() => (step() === "done" ? setStep("edit") : resolve(null)));

    const actions = () =>
      step() === "done"
        ? [
            {
              text: "Voltar",
              onClick: () => {
                setStep("edit");
                return false;
              },
            },
            {
              text: "Usar",
              isDisabled: !result()?.fits,
              onClick: () => resolve([result()!.file]),
            },
          ]
        : [
            { text: "Cancelar" },
            {
              text: step() === "working" ? "Gerando…" : "Gerar animação",
              isDisabled: step() === "working" || !duration(),
              onClick: () => {
                make();
                return false;
              },
            },
          ];

    return (
      <Dialog
        show
        onClose={() => resolve(null)}
        title="Animação a partir de vídeo"
        minWidth={360}
        actions={actions()}
      >
        <div class={layout}>
          {/* the video stays mounted while the result shows, to come back to */}
          <div
            ref={frame}
            class={frameArea}
            onPointerDown={onPointerDown}
            style={{
              "aspect-ratio": `${videoSize().width} / ${videoSize().height}`,
              display: step() === "done" ? "none" : undefined,
            }}
          >
            <video
              ref={video}
              src={objectUrl}
              muted
              playsinline
              loop
              class={videoStyle}
              onLoadedMetadata={onLoaded}
              onTimeUpdate={keepInStretch}
            />
            <div
              class={cropStyle}
              style={{
                left: `${box().x * 100}%`,
                top: `${box().y * 100}%`,
                width: `${box().width * 100}%`,
                height: `${box().height * 100}%`,
                "border-radius": options.circularMask ? "50%" : "8px",
              }}
            />
          </div>

          <Show when={step() !== "done"}>
            <label class={row}>
              <span>Início</span>
              <Slider
                style={{ flex: 1 }}
                min={0}
                max={Math.max(0, duration() - length())}
                step={0.1}
                value={start()}
                labelFormatter={(value) => `${value.toFixed(1)} s`}
                onInput={(event) => {
                  setStart(event.currentTarget.value);
                  video.currentTime = event.currentTarget.value;
                }}
              />
              <span class={value}>{start().toFixed(1)} s</span>
            </label>
            <label class={row}>
              <span>Duração</span>
              <Slider
                style={{ flex: 1 }}
                min={0.5}
                max={Math.max(0.5, Math.min(longest, duration()))}
                step={0.1}
                value={length()}
                labelFormatter={(value) => `${value.toFixed(1)} s`}
                onInput={(event) => {
                  setLength(event.currentTarget.value);
                  setStart((current) =>
                    Math.min(current, Math.max(0, duration() - length())),
                  );
                }}
              />
              <span class={value}>{length().toFixed(1)} s</span>
            </label>
            <label class={row}>
              <span>Zoom</span>
              <Slider
                style={{ flex: 1 }}
                min={1}
                max={4}
                step={0.05}
                value={zoom()}
                labelFormatter={(value) => `${value.toFixed(1)}×`}
                onInput={(event) => setZoom(event.currentTarget.value)}
              />
              <span class={value}>{zoom().toFixed(1)}×</span>
            </label>
            <p class={hint}>
              Arraste o vídeo para enquadrar. Sai em {size.width}×{size.height}{" "}
              e é ajustado para caber em {humanFileSize(limit)}.
            </p>
          </Show>

          <Show when={step() === "working"}>
            <p class={hint}>{status()}</p>
          </Show>

          <Show when={step() === "done" && result()}>
            {(made) => (
              <>
                <img
                  src={made().url}
                  class={resultStyle}
                  style={{
                    "aspect-ratio": `${options.ratio}`,
                    "border-radius": options.circularMask ? "50%" : "8px",
                  }}
                />
                <p class={hint}>
                  {made().fits
                    ? `Pronto: ${humanFileSize(made().file.size)} (limite ${humanFileSize(limit)}).`
                    : `Mesmo reduzida ficou com ${humanFileSize(made().file.size)}, acima do limite de ${humanFileSize(limit)}. Volte e diminua a duração.`}
                </p>
              </>
            )}
          </Show>

          <Show when={error()}>
            <p class={errorStyle}>Não deu para gerar: {error()}</p>
          </Show>
        </div>
      </Dialog>
    );
  };
}

const layout = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-md)",
  width: "min(520px, 80vw)",
});

const frameArea = css({
  position: "relative",
  width: "100%",
  maxHeight: "50vh",
  overflow: "hidden",
  borderRadius: "var(--borderRadius-md)",
  background: "black",
  cursor: "grab",
  touchAction: "none",
  userSelect: "none",
});

const videoStyle = css({
  display: "block",
  width: "100%",
  height: "100%",
  pointerEvents: "none",
});

const cropStyle = css({
  position: "absolute",
  border: "2px solid white",
  boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
  pointerEvents: "none",
});

const row = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  fontSize: "13px",
  "& > span:first-child": { width: "56px", flexShrink: 0 },
});

const value = css({
  width: "48px",
  flexShrink: 0,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  color: "var(--md-sys-color-on-surface-variant)",
});

const hint = css({
  fontSize: "13px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const resultStyle = css({
  display: "block",
  maxWidth: "100%",
  maxHeight: "50vh",
  marginInline: "auto",
  objectFit: "cover",
});

const errorStyle = css({
  fontSize: "13px",
  color: "var(--md-sys-color-error)",
});
