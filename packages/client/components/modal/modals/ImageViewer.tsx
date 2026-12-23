import {
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";

import { useLingui } from "@lingui/solid/macro";
import Panzoom, { PanzoomObject } from "@panzoom/panzoom";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { Column, Dialog, DialogProps, IconButton, Text } from "@revolt/ui";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { MessageContextMenu } from "@revolt/app";
import { Modals } from "../types";

export function ImageViewerModal(
  props: DialogProps & Modals & { type: "image_viewer" },
) {
  const { t } = useLingui();
  const [ref, setRef] = createSignal<HTMLElement>();

  let panzoom: PanzoomObject;

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 2) {
      panzoom.handleDown(e);
      return;
    }
  }

  function onMouseWheel(event: WheelEvent) {
    // (a fast turn could ask below zero: no zoom at all then)
    panzoom.zoom(Math.max(1, panzoom.getScale() - event.deltaY / 1000));
  }

  /**
   * Konkord (the picture opened whole could be dragged off the
   * screen): moved only while zoomed in, and then never further than its
   * zoomed edges (it always fills the place it had at 100%); back at 100%
   * it is in the middle again
   */
  function keepInside() {
    const element = ref();
    if (!element) return;
    const scale = panzoom.getScale();
    if (scale <= 1) {
      const { x, y } = panzoom.getPan();
      if (x || y) panzoom.pan(0, 0, { force: true, animate: false });
      return;
    }
    // (moves are counted before the zoom, from the middle)
    const limitX = (element.offsetWidth * (scale - 1)) / (2 * scale);
    const limitY = (element.offsetHeight * (scale - 1)) / (2 * scale);
    const { x, y } = panzoom.getPan();
    const inX = Math.max(-limitX, Math.min(limitX, x));
    const inY = Math.max(-limitY, Math.min(limitY, y));
    if (inX !== x || inY !== y)
      panzoom.pan(inX, inY, { force: true, animate: false });
  }

  createEffect(
    on(
      () => ref(),
      (ref) => {
        if (ref) {
          const zoom = Panzoom(ref, {
            // Konkord: no smaller than it opens (nothing to see smaller)
            minScale: 1,
            maxScale: 5,
            noBind: true,
            panOnlyWhenZoomed: true,
          });

          panzoom = zoom;

          ref.addEventListener("pointerdown", onPointerDown);
          document.addEventListener("pointermove", panzoom.handleMove);
          // (after every move or zoom, the buttons' too)
          ref.addEventListener("panzoomchange", keepInside);
          document.addEventListener("pointerup", panzoom.handleUp);
          document.addEventListener("pointerleave", panzoom.handleUp);
          document.addEventListener("pointercancel", panzoom.handleUp);
          document.addEventListener("wheel", onMouseWheel as never);

          onCleanup(() => {
            ref.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("pointercancel", panzoom.handleUp);
            document.removeEventListener("pointermove", panzoom.handleMove);
            ref.removeEventListener("panzoomchange", keepInside);
            document.removeEventListener("pointerup", panzoom.handleUp);
            document.removeEventListener("pointerleave", panzoom.handleUp);
            document.removeEventListener("wheel", onMouseWheel as never);
          });
        }
      },
    ),
  );

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Dialog.Scrim
        dark
        padding={false}
        overflow={false}
        show={props.show}
        onClick={props.onClose}
      >
        <Presence>
          <Show when={props?.show}>
            <Motion.div
              class={css({
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",

                minHeight: 0,
                width: "100%",
                height: "100%",

                paddingInline: "20px",
              })}
              initial={{ opacity: 0, scale: 1.1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.1 }}
              transition={{
                duration: 0.3,
                easing: [0.17, 0.67, 0.58, 0.98],
              }}
            >
              <Relative>
                <Bar>
                  <Switch fallback={<div />}>
                    <Match when={props.file}>
                      <Card onClick={(e) => e.stopPropagation()}>
                        <Column>
                          <Text class="title">{props.file!.filename}</Text>
                          <Text class="label">
                            {props.file!.humanReadableSize}
                          </Text>
                        </Column>
                      </Card>
                    </Match>
                  </Switch>
                  <Card onClick={(e) => e.stopPropagation()}>
                    <IconButton onPress={() => panzoom?.zoomOut()}>
                      <Symbol>zoom_out</Symbol>
                    </IconButton>
                    <IconButton onPress={() => panzoom?.zoomIn()}>
                      <Symbol>zoom_in</Symbol>
                    </IconButton>
                    <Show when={props.file}>
                      <a
                        target="_blank"
                        href={props.file?.originalUrl}
                        download={props.file?.filename}
                        type={props.file?.contentType}
                      >
                        <IconButton>
                          <Symbol>download</Symbol>
                        </IconButton>
                      </a>
                    </Show>
                    <Show when={props.embed || props.gif}>
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={
                          props.originalUrl ||
                          props.embed?.url ||
                          props.gif?.url
                        }
                      >
                        <IconButton>
                          <Symbol>open_in_new</Symbol>
                        </IconButton>
                      </a>
                    </Show>
                    <IconButton aria-label={t`Close`} onPress={props.onClose}>
                      <Symbol>close</Symbol>
                    </IconButton>
                  </Card>
                </Bar>
              </Relative>
              <Switch>
                <Match when={props.file}>
                  <img
                    class={Image()}
                    use:floating={{
                      contextMenu: () => (
                        <MessageContextMenu file={props.file} />
                      ),
                    }}
                    ref={setRef}
                    style={{
                      "aspect-ratio": `${(props.file!.metadata as { width: number }).width}/${(props.file!.metadata as { height: number }).height}`,
                    }}
                    src={props.file!.originalUrl}
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  />
                </Match>
                <Match when={props.embed}>
                  <img
                    class={Image()}
                    ref={setRef}
                    use:floating={{
                      contextMenu: () => (
                        <MessageContextMenu file={props.embed} />
                      ),
                    }}
                    style={{
                      "aspect-ratio": `${props.embed!.width}/${props.embed!.height}`,
                    }}
                    src={props.embed!.proxiedURL}
                    onClick={(e) => e.stopPropagation()}
                  />
                </Match>
                <Match when={props.gif}>
                  {(gif) => (
                    <Switch>
                      <Match when={gif().video}>
                        {(video) => (
                          <video
                            class={Video()}
                            ref={setRef}
                            use:floating={{
                              contextMenu: () => (
                                <MessageContextMenu
                                  file={video()}
                                  gif={gif()}
                                />
                              ),
                            }}
                            playsinline
                            loop
                            muted
                            autoplay
                            style={{
                              "aspect-ratio": `${video().width}/${video().height}`,
                            }}
                            src={video().url}
                            onClick={(e) => e.stopPropagation()}
                          />
                        )}
                      </Match>
                      <Match when={gif().image}>
                        {(image) => (
                          <img
                            class={Image()}
                            ref={setRef}
                            use:floating={{
                              contextMenu: () => (
                                <MessageContextMenu
                                  file={image()}
                                  gif={gif()}
                                />
                              ),
                            }}
                            style={{
                              "aspect-ratio": `${image().width}/${image().height}`,
                            }}
                            src={image().url}
                            onClick={(e) => e.stopPropagation()}
                          />
                        )}
                      </Match>
                    </Switch>
                  )}
                </Match>
              </Switch>
              <div />
            </Motion.div>
          </Show>
        </Presence>
      </Dialog.Scrim>
    </Portal>
  );
}

const Image = cva({
  base: {
    minHeight: 0,
    alignSelf: "center",
    objectFit: "contain",

    background: "rgba(0, 0, 0, 0.6)",
  },
});

const Video = cva({
  base: {
    minHeight: 0,
    alignSelf: "center",
    objectFit: "contain",

    background: "rgba(0, 0, 0, 0.6)",
  },
});

const Relative = styled("div", {
  base: {
    position: "relative",
  },
});

const Bar = styled("div", {
  base: {
    width: "100%",
    position: "absolute",

    height: "120px",
    flexShrink: 0,

    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
});

const Card = styled("div", {
  base: {
    zIndex: 999,
    display: "flex",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-surface)",
    color: "var(--md-sys-color-on-surface)",
  },
});
