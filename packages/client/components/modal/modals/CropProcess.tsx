import { type JSX, createSignal, onCleanup, Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";

import { onEscape } from "..";
import { videoProcess } from "./VideoProcess";
import { BannerPreview } from "./decorate/BannerPreview";
import { DecoratePanel } from "./decorate/Decorate";
import { type Decoration, COLOURS } from "./decorate/effects";
import { rememberOriginal } from "./decorate/pictures";
import { renderDecorated, renderOverAnimation } from "./decorate/render";
import {
  type Rect,
  type Source,
  animatedCropSize,
  closeSource,
  decodeAnimation,
  mayBeAnimated,
  stillSource,
} from "./decorate/source";

import {
  type ImageCropperHandle,
  CropSizeError,
  Dialog,
  humanFileSize,
  ImageCropper,
} from "@revolt/ui";

export interface CropProcessOptions {
  ratio: number;
  ratioLabel: string;
  /** Defaults to true — the mode toggle is always shown, there's just no way to skip cropping entirely. */
  allowModeToggle?: boolean;
  circularMask?: boolean;
  /**
   * Konkord: a round picture goes on to the step that adds a ring or an
   * effect to it; false skips it (the profile photo: the
   * customizations took the rings' place)
   */
  decorate?: boolean;
  dialogTitle?: JSX.Element;
  /** Konkord: a banner: shows the photo and name over the part being chosen */
  bannerOwner?: () => { avatar?: string; name: string; tag: string };
  /**
   * Konkord: open straight on the decoration step with this picture (to
   * change the frame of the current one without cropping again)
   */
  start?: DecorateStart;
}

/**
 * Konkord: a picture ready for the decoration step
 */
export interface DecorateStart {
  source: Source;
  /** what is kept on the device to decorate again later */
  original: Blob;
  /** the part of `original` that was cropped (animations) */
  rect?: Rect;
  /** uploaded as is when no decoration is chosen (still pictures) */
  file?: File;
  decoration?: Decoration;
  /**
   * Konkord: the current picture has no photo kept under it (made before
   * the photo travelled inside it, or elsewhere): an old frame may be part
   * of the picture, only to be cut away with the zoom
   */
  noOriginal?: boolean;
}

/**
 * Produces a `process` callback for FileInput that crops the selected image to a given aspect ratio.
 *```tsx
 *   <Form2.FileInput
 *     control={editGroup.controls.avatar}
 *     maxSize={instance.limits().file_upload_size_limits["avatars"]}
 *     process={cropProcess({ ratio: 1, ratioLabel: "Square", allowModeToggle: false })}
 *   />
 *```
 */
export function cropProcess(options: CropProcessOptions) {
  return (
    files: File[],
    resolve: (files: File[] | null) => void,
    maxSize: number | undefined,
  ): JSX.Element => {
    const file = files[0];
    // Konkord: a video becomes an animation instead of being cropped
    if (file.type.startsWith("video/")) {
      // eslint-disable-next-line solid/components-return-once
      return videoProcess(options)(files, resolve, maxSize);
    }
    const objectUrl = URL.createObjectURL(file);
    const [sizeError, setSizeError] = createSignal<CropSizeError | null>(null);
    const [hardError, setHardError] = createSignal<string | null>(null);
    const [cropHandle, setCropHandle] = createSignal<ImageCropperHandle>();
    // Konkord: round pictures (avatar, server icon) get a step to add a
    // frame or a small effect after cropping
    const [cropped, setCropped] = createSignal<DecorateStart | null>(
      options.start ?? null,
    );
    const [decoration, setDecoration] = createSignal<Decoration>(
      options.start?.decoration ?? {
        ring: "none",
        effect: "none",
        colour: COLOURS[0],
      },
    );
    const [busy, setBusy] = createSignal(false);
    const decorating = !!options.circularMask && options.decorate !== false;
    // Konkord: once closed, work still running is stopped and its result
    // dropped (it must not come back as a picked file)
    const abort = new AbortController();
    let closed = false;
    const finish = (result: File[] | null) => {
      if (closed) return;
      closed = true;
      abort.abort();
      resolve(result);
    };

    onCleanup(() => {
      closed = true;
      abort.abort();
      closeSource(cropped()?.source);
      URL.revokeObjectURL(objectUrl);
    });

    /** Konkord: from the decoration step back to the crop */
    const back = () => {
      closeSource(cropped()?.source);
      setCropped(null);
    };
    // (while the picture is being made there is no step back: it is given up)
    onEscape(() =>
      cropped() && !options.start && !busy() ? back() : finish(null),
    );

    /**
     * Konkord: an animated GIF/WebP keeps every frame (a canvas can only
     * save one): cropped frame by frame, then made into a GIF here or after
     * the decoration step. Null when it is a still picture.
     */
    async function cropAnimation(handle: ImageCropperHandle) {
      if (!mayBeAnimated(file.type)) return null;
      const rect = await handle.sourceRect();
      // the crop's own shape: in free mode it is not `options.ratio`
      const use = options.circularMask
        ? "round"
        : options.ratio === 1
          ? "square"
          : "wide";
      const source = await decodeAnimation(
        file,
        rect,
        (natural) => animatedCropSize(natural, use, maxSize),
        abort.signal,
      ).catch(() => null);
      if (closed) {
        closeSource(source);
        return null;
      }
      return source && { source, rect };
    }

    async function confirm() {
      const handle = cropHandle();
      if (!handle) return;
      setBusy(true);
      try {
        const animation = await cropAnimation(handle);
        if (closed) return;
        if (animation) {
          if (decorating) {
            setCropped({ ...animation, original: file });
            return;
          }
          try {
            const made = await renderOverAnimation(
              animation.source,
              undefined,
              maxSize ?? 4_000_000,
              abort.signal,
            );
            finish([made]);
          } finally {
            closeSource(animation.source);
          }
          return;
        }

        const { file: result } = await handle.crop();
        if (closed) return;
        if (decorating) {
          const image = await createImageBitmap(result);
          if (closed) return image.close();
          setCropped({
            file: result,
            original: result,
            source: stillSource(image),
          });
          return;
        }
        URL.revokeObjectURL(objectUrl);
        finish([result]);
      } catch (e: unknown) {
        if (closed) return;
        if (e instanceof CropSizeError) {
          // Keep the dialog open (don't resolve) so the user can shrink
          // the crop area and try again instead of starting the pick over.
          setSizeError(e);
          return;
        }
        if (e instanceof Error) {
          setHardError(e.message);
        } else {
          setHardError("An unknown error occurred");
        }
        throw e;
      } finally {
        setBusy(false);
      }
    }

    return (
      <Dialog
        show
        onClose={() => finish(null)}
        title={options.dialogTitle ?? <Trans>Crop image</Trans>}
        minWidth={cropped() ? Math.min(760, window.innerWidth - 32) : 360}
        actions={
          cropped()
            ? [
                // Konkord: editing the current picture has no crop to go
                // back to
                options.start
                  ? { text: <Trans>Cancel</Trans> }
                  : {
                      text: "Voltar",
                      isDisabled: busy(),
                      onClick: () => {
                        back();
                        return false;
                      },
                    },
                {
                  text: busy() ? "Gerando…" : "Usar",
                  isDisabled: busy(),
                  onClick: () => {
                    const picked = cropped()!;
                    const chosen = decoration();
                    setBusy(true);
                    setHardError(null);
                    renderDecorated(
                      picked.file,
                      picked.source,
                      chosen,
                      maxSize,
                      abort.signal,
                      { original: picked.original, rect: picked.rect },
                    )
                      .then((made) => {
                        if (closed) return;
                        rememberOriginal(made, {
                          blob: picked.original,
                          rect: picked.rect,
                          decoration: chosen,
                        });
                        finish([made]);
                      })
                      .catch((e: unknown) => {
                        if (!closed)
                          setHardError(
                            e instanceof Error ? e.message : String(e),
                          );
                      })
                      .finally(() => !closed && setBusy(false));
                    return false;
                  },
                },
              ]
            : [
                { text: <Trans>Cancel</Trans> },
                {
                  text: <Trans>Crop</Trans>,
                  isDisabled: busy(),
                  // Konkord: closing is up to confirm (round pictures go on
                  // to the decoration step)
                  onClick: () => {
                    confirm().catch((e: unknown) => {
                      if (e instanceof Error) {
                        setHardError(e.message);
                      } else {
                        setHardError("An unknown error occurred");
                      }
                    });
                    return false;
                  },
                },
              ]
        }
      >
        <Show when={cropped()}>
          {(picked) => (
            <DecoratePanel
              source={picked().source}
              decoration={decoration()}
              onChange={setDecoration}
              noOriginal={picked().noOriginal}
            />
          )}
        </Show>
        <Show when={!cropped()}>
          <ImageCropper
            src={objectUrl}
            sourceFile={file}
            maxSize={maxSize}
            ratio={options.ratio}
            ratioLabel={options.ratioLabel}
            circularMask={options.circularMask}
            allowModeToggle={options.allowModeToggle ?? true}
            ref={setCropHandle}
          />
          <Show when={options.bannerOwner?.()}>
            {(owner) => (
              <BannerPreview
                src={objectUrl}
                crop={cropHandle()?.shownPart()}
                avatar={owner().avatar}
                name={owner().name}
                tag={owner().tag}
                label="Como vai ficar"
              />
            )}
          </Show>
        </Show>
        <Show when={sizeError()}>
          {(e) => (
            <p
              style={{
                color: "var(--md-sys-color-error)",
                "font-size": "13px",
                "margin-top": "8px",
              }}
            >
              <Trans>
                Cropped image is too large — try a smaller crop area (max.{" "}
                {humanFileSize(e().maxSize)})
              </Trans>
            </p>
          )}
        </Show>
        <Show when={hardError()}>
          {(e) => (
            <p
              style={{
                color: "var(--md-sys-color-error)",
                "font-size": "13px",
                "margin-top": "8px",
              }}
            >
              <Trans>An error occurred while processing the image: {e()}</Trans>
            </p>
          )}
        </Show>
      </Dialog>
    );
  };
}
