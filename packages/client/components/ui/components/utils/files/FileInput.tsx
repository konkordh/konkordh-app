import type { JSX } from "solid-js";
import { Match, Show, Switch, createSignal, splitProps } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { ALLOWED_IMAGE_TYPES } from "@revolt/state";
import { Button, Ripple } from "../../design";
import { Row } from "../../layout";
import { Symbol } from "../Symbol";

interface Props {
  /**
   * Currently selected file(s),
   * a URL for a preview,
   * or no file at all.
   */
  file: File[] | string | null;

  /**
   * Callback for selected file(s)
   *
   * Your consumer code should perform
   * additional validation such as file size.
   * @param files Selected File(s)
   */
  onFiles: (files: File[] | null) => void;

  /**
   * Whether to accept multiple files
   */
  multiple?: false;

  /**
   * What type of files to accept
   */
  accept?: "image/*";

  imageAspect?: string;
  imageRounded?: boolean;
  imageJustify?: boolean;
  allowRemoval?: boolean;

  /**
   * Konkord: buttons only (pick, and remove while there is a file), with
   * these words: the picture itself is shown somewhere else
   */
  asButtons?: { pick: JSX.Element; remove: JSX.Element };

  required: boolean;
  disabled: boolean;

  /**
   * Threaded through to `process` as the single source of
   * truth, so a crop/resize/etc. step can validate its actual output
   * against the same number the caller already configured, instead of
   * the caller having to repeat the limit separately for the processor.
   */
  maxSize?: number;

  /**
   * Optional pipeline step between the native picker and `onFiles`.
   */
  process?: (
    files: File[],
    resolve: (files: File[] | null) => void,
    maxSize: number | undefined,
  ) => JSX.Element;
}

/**
 * Konkord: videos the browser plays, accepted where a processing step
 * (the crop) can turn them into an animation
 */
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

/**
 * Form element for collecting files
 */
export function FileInput(props: Props) {
  const [local, remote] = splitProps(props, [
    "file",
    "onFiles",
    "multiple",
    "accept",
    "process",
    "maxSize",
    "asButtons",
  ]);
  const { t } = useLingui();
  let inputRef: HTMLInputElement | undefined;

  const [pendingProcess, setPendingProcess] = createSignal<File[] | null>(null);

  /**
   * Handle file selection
   */
  function onChange(e: Event & { currentTarget: HTMLInputElement }) {
    if (!e.currentTarget.files) return;

    // If accept is an image, check all the files submitted if they match our accept values
    if (local.accept === "image/*") {
      for (const file of e.currentTarget.files) {
        if (
          !ALLOWED_IMAGE_TYPES.includes(file.type) &&
          !(local.process && VIDEO_TYPES.includes(file.type))
        ) {
          // If they were stubborn enough to disable our filter for files then just ignore the file.
          // No need for feedback, they know what they did.
          local.onFiles(null);
          e.currentTarget.files = null;
          return;
        }
      }
    }

    const selected = [...e.currentTarget.files];

    if (local.process) {
      // Konkord: emptied, or picking the same file again fires no "change"
      e.currentTarget.value = "";
      setPendingProcess(selected);
      return;
    }

    // NB. need to help out with the reactivity by
    //     first removing the array, and then setting
    //     the new one; otherwise no update! ¯\_(ツ)_/¯
    local.onFiles(null);
    local.onFiles(selected);
  }

  function resolveProcess(result: File[] | null) {
    setPendingProcess(null);
    if (result) {
      local.onFiles(null);
      local.onFiles(result);
    }
  }

  /**
   * Handle clear
   */
  function onClear() {
    inputRef!.value = null!;
    local.onFiles(null);
  }

  function imageSrc() {
    if (typeof local.file === "string") {
      return local.file;
    } else if (Array.isArray(local.file)) {
      // purportedly, we don't need to revoke:
      // https://stackoverflow.com/a/49346614
      return URL.createObjectURL(local.file[0]);
    } else {
      return "";
    }
  }

  return (
    <>
      <Switch
        fallback={
          <>
            <input ref={inputRef} type="file" onChange={onChange} {...remote} />
            <Show when={local.file?.length || 0 > 0}>
              <Button
                size="icon"
                variant="text"
                onPress={onClear}
                isDisabled={!props.file}
              >
                X
              </Button>
            </Show>
          </>
        }
      >
        <Match when={local.accept === "image/*"}>
          <input
            type="file"
            ref={inputRef}
            class={css({
              display: "none",
            })}
            onChange={onChange}
            accept={[
              ...ALLOWED_IMAGE_TYPES,
              ...(local.process ? VIDEO_TYPES : []),
            ].join(",")}
            {...remote}
            // Konkord: emptied after each pick, it would hold the form back
            // (the form checks its own control)
            required={props.required && !local.process}
          />
          <Show when={props.asButtons}>
            <Button size="sm" variant="tonal" onPress={() => inputRef!.click()}>
              {props.asButtons!.pick}
            </Button>
            <Show when={props.allowRemoval !== false && props.file}>
              <Button size="sm" variant="text" onPress={onClear}>
                {props.asButtons!.remove}
              </Button>
            </Show>
          </Show>
          <Show when={!props.asButtons}>
            <Row align justify={props.imageJustify ?? true} gap="lg">
              <ImagePreview
                onClick={() => inputRef!.click()}
                style={{
                  "aspect-ratio": props.imageAspect ?? "1/1",
                }}
                rounded={props.imageRounded ?? true}
              >
                <Ripple />
                <Show
                  when={local.file}
                  // Konkord: empty, it was black on black: nothing to click
                  fallback={<Symbol size={28}>upload</Symbol>}
                >
                  <img src={imageSrc()} />
                </Show>
              </ImagePreview>

              {/* Konkord: say a video works too */}
              <Show when={local.process}>
                <span class={videoHint}>Imagem ou vídeo (vira animação)</span>
              </Show>

              <Show when={props.allowRemoval !== false && props.file}>
                <Button
                  size="icon"
                  variant="text"
                  aria-label={t`Remove`}
                  onPress={onClear}
                >
                  <Symbol>close</Symbol>
                </Button>
              </Show>
            </Row>
          </Show>
        </Match>
      </Switch>

      <Show when={local.process && pendingProcess()}>
        {(files) => local.process!(files(), resolveProcess, local.maxSize)}
      </Show>
    </>
  );
}

const videoHint = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const ImagePreview = styled("div", {
  base: {
    cursor: "pointer",
    position: "relative",
    height: "96px",

    display: "grid",
    placeItems: "center",
    color: "var(--md-sys-color-on-surface-variant)",
    backgroundColor: "var(--md-sys-color-surface-container-highest)",

    "& img": {
      display: "block",
      height: "100%",
      width: "100%",

      objectFit: "cover",
    },
  },
  variants: {
    rounded: {
      true: {
        borderRadius: "50%",

        "& img": {
          borderRadius: "50%",
        },
      },
      false: {
        borderRadius: "var(--borderRadius-lg)",

        "& img": {
          borderRadius: "var(--borderRadius-lg)",
        },
      },
    },
  },
});
