import { type JSX, Show, createSignal, onCleanup } from "solid-js";

import type { File as StoatFile } from "@stoat/lib";
import { css } from "styled-system/css";

import { Button } from "@revolt/ui";

import { type DecorateStart, cropProcess } from "../CropProcess";

import type { Decoration } from "./effects";
import { readEmbedded } from "./embed";
import { extensionOf, loadOriginal, pendingOriginal } from "./pictures";
import {
  type Rect,
  animatedCropSize,
  closeSource,
  decodeAnimation,
  stillSource,
} from "./source";

/**
 * Konkord: change the frame / effect of the current round picture without
 * picking and cropping it again. Starts from the original kept on this
 * device when it belongs to that picture, otherwise from the picture as it
 * is now. The result goes back like a newly picked file.
 */
export function EditCurrentPicture(props: {
  /** where the original is kept (see `originalKey`) */
  storeKey: string;
  /** the picture as uploaded */
  uploaded?: StoatFile;
  /** a picture picked but not saved yet (it wins) */
  pending?: File;
  maxSize?: number;
  dialogTitle?: JSX.Element;
  onDone: (file: File) => void;
  children: JSX.Element;
}) {
  const [start, setStart] = createSignal<DecorateStart | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  // gone: a picture still loading is freed instead of opened
  let gone = false;
  onCleanup(() => (gone = true));

  async function load(): Promise<DecorateStart> {
    if (props.pending) {
      const kept = pendingOriginal(props.pending);
      return kept
        ? fromBlob(kept.blob, kept.rect, kept.decoration)
        : fromBlob(props.pending);
    }
    const uploaded = props.uploaded!;
    const kept = await loadOriginal(props.storeKey, uploaded.id);
    if (kept) return fromBlob(kept.blob, kept.rect, kept.decoration);
    const response = await fetch(uploaded.originalUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    // Konkord: the photo under the frame, kept inside the picture itself
    // (works on any device)
    const inside = await readEmbedded(blob);
    if (inside) {
      try {
        return await fromBlob(inside.original, inside.rect, inside.decoration);
      } catch {
        // a damaged original: edit the picture as it is instead
      }
    }
    // no photo under it: an old frame may be part of the picture now (only
    // pictures we made can have one: never a JPEG)
    return {
      ...(await fromBlob(blob)),
      noOriginal: blob.type !== "image/jpeg",
    };
  }

  function open() {
    setLoading(true);
    setError(null);
    load()
      .then((loaded) => {
        if (gone) closeSource(loaded.source);
        else setStart(loaded);
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setLoading(false));
  }

  return (
    <>
      <Button
        variant="tonal"
        size="sm"
        isDisabled={loading() || !(props.pending || props.uploaded)}
        onPress={open}
      >
        {props.children}
      </Button>
      <Show when={error()}>
        <span class={failed}>{error()}</span>
      </Show>
      <Show when={start()}>
        {(picked) =>
          cropProcess({
            ratio: 1,
            ratioLabel: "",
            allowModeToggle: false,
            circularMask: true,
            dialogTitle: props.dialogTitle,
            start: picked(),
          })(
            [
              new File([picked().original], "foto", {
                type: picked().original.type,
              }),
            ],
            // called once, when the dialog closes
            // eslint-disable-next-line solid/reactivity
            (files) => {
              setStart(null);
              if (files?.[0]) props.onDone(files[0]);
            },
            props.maxSize,
          )
        }
      </Show>
    </>
  );
}

/** a picture (still or animated) ready for the decoration step */
async function fromBlob(
  blob: Blob,
  rect?: Rect,
  decoration?: Decoration,
): Promise<DecorateStart> {
  const source = await decodeAnimation(blob, rect, (natural) =>
    animatedCropSize(natural, "round", undefined),
  ).catch(() => null);
  if (source) return { source, original: blob, rect, decoration };

  const whole = await createImageBitmap(blob);
  // as it was cropped (an animation that won't decode now), or the
  // middle of an old picture that isn't square
  const side = Math.min(whole.width, whole.height);
  const area = rect ?? {
    x: (whole.width - side) / 2,
    y: (whole.height - side) / 2,
    w: side,
    h: side,
  };
  if (!rect && whole.width === whole.height) {
    // already the picture as uploaded: without a decoration it goes back
    // unchanged (the render still checks it against the limit)
    const file = new File([blob], `foto.${extensionOf(blob.type)}`, {
      type: blob.type,
    });
    return { source: stillSource(whole), original: blob, file, decoration };
  }
  try {
    const image = await createImageBitmap(
      whole,
      area.x,
      area.y,
      area.w,
      area.h,
    );
    // no `file`: always drawn again and checked against the limit
    return { source: stillSource(image), original: blob, rect, decoration };
  } finally {
    whole.close();
  }
}

const failed = css({
  fontSize: "12px",
  color: "var(--md-sys-color-error)",
});
