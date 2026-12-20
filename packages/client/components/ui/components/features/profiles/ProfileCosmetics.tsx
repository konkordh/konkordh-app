import { type Accessor, For, Show, createResource, onCleanup } from "solid-js";

import { css } from "styled-system/css";

import {
  type WornItem,
  CARD_COLOR,
  frameCorners,
  frameInsets,
} from "@revolt/rtc/cosmeticItems";

import { textLines, textMaskUrl } from "./effectMask";

/**
 * Konkord: a profile
 * card's colour, a layer behind its content (the card needs `position`;
 * whatever has its own background inside stays on top). From the colour to
 * the card's own grey, top to bottom, so the text stays readable; the
 * rainbow turns slowly (still with "reduce motion")
 */
const cardTint = css({
  isolation: "isolate",
  // the ring around the photo (ProfileBanner's AvatarRing, the preview's
  // miniPhoto): the card's colour where the photo sits, not a grey circle
  "--konkord-ring":
    "color-mix(in srgb, var(--konkord-card) 44%, var(--md-sys-color-surface-container-high))",
  "&[data-rainbow]": {
    "--konkord-ring":
      "color-mix(in srgb, #8e4ec6 22%, var(--md-sys-color-surface-container-high))",
  },
  "&::before": {
    content: '""',
    position: "absolute",
    inset: 0,
    borderRadius: "inherit",
    zIndex: -1,
    pointerEvents: "none",
    background:
      "linear-gradient(180deg, color-mix(in srgb, var(--konkord-card) 50%, var(--md-sys-color-surface-container-high)), color-mix(in srgb, var(--konkord-card) 16%, var(--md-sys-color-surface-container-high)))",
  },
  "&[data-rainbow]::before": {
    background:
      "linear-gradient(180deg, color-mix(in srgb, var(--md-sys-color-surface-container-high) 45%, transparent), color-mix(in srgb, var(--md-sys-color-surface-container-high) 82%, transparent)), linear-gradient(135deg, #e5484d, #ffc53d, #46a758, #0090ff, #8e4ec6, #d6409f)",
    animation: "konkordHue 12s linear infinite",
    _motionReduce: { animation: "none" },
  },
});

/** what a card spreads on itself to wear its colour (nothing: no colour) */
export function cardColorProps(color?: string): {
  class?: string;
  style?: Record<string, string>;
  "data-rainbow"?: "";
} {
  if (!color || !CARD_COLOR.test(color)) return {};
  return color === "rainbow"
    ? { class: cardTint, "data-rainbow": "" }
    : { class: cardTint, style: { "--konkord-card": color } };
}

/**
 * Konkord: a profile effect (profile customization, rtc/cosmetics.ts) over
 * an open profile card: playing, its first frame with "reduce motion". The
 * card needs `position: relative`; the effect fills it, under the pointer.
 * Konkord: faded around every line of text on the card
 * (effectMask.ts), following it as the card scrolls, grows or changes
 */
export function ProfileEffect(props: { effect?: WornItem }) {
  return (
    <Show when={props.effect}>
      {(effect) => (
        <div
          class={effectLayer}
          data-animate
          aria-hidden="true"
          ref={(layer) => watchText(layer)}
        >
          <img
            data-cosmetic-still
            class={effectPicture}
            src={effect().still}
            alt=""
            draggable={false}
          />
          {/* Konkord: the 340 px copy on a card of that width (the
              picture is 510): the browser picks by the card's width (lazy set before the picture) */}
          <img
            data-cosmetic-anim
            class={effectPicture}
            loading={effect().small ? "lazy" : undefined}
            sizes={effect().small ? "auto" : undefined}
            srcset={
              effect().small
                ? `${effect().small} 340w, ${effect().file} 510w`
                : undefined
            }
            src={effect().file}
            alt=""
            draggable={false}
          />
        </div>
      )}
    </Show>
  );
}

/**
 * Keeps the effect `layer` faded around the text of the card it is in: looked
 * at again (once a frame) when the card scrolls, changes size or its text
 * changes
 */
function watchText(layer: HTMLElement) {
  let pending = 0;
  const card = () => layer.parentElement;
  const look = () => {
    pending = 0;
    const root = card();
    if (!root || !layer.isConnected) return;
    const url = textMaskUrl(
      layer.getBoundingClientRect(),
      textLines(root, layer),
    );
    layer.style.maskImage = layer.style.webkitMaskImage = url ?? "";
    layer.style.maskSize = layer.style.webkitMaskSize = "100% 100%";
  };
  const soon = () => {
    if (!pending) pending = requestAnimationFrame(look);
  };
  let stop = () => {};
  let gone = false;
  onCleanup(() => {
    gone = true;
    cancelAnimationFrame(pending);
    cancelAnimationFrame(start);
    stop();
  });
  // (the layer is in the page only after this: watched from the next frame)
  const start = requestAnimationFrame(() => {
    const root = card();
    if (gone || !root) return;
    soon();
    const resized = new ResizeObserver(soon);
    resized.observe(root);
    const changed = new MutationObserver(soon);
    changed.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    root.addEventListener("scroll", soon, { capture: true, passive: true });
    // a web font arriving reflows the text and nothing above sees it
    void document.fonts?.ready.then(() => !gone && soon());
    stop = () => {
      resized.disconnect();
      changed.disconnect();
      root.removeEventListener("scroll", soon, { capture: true });
    };
  });
}

/** a frame picture's alpha, once per picture */
const frameAlphas = new Map<
  string,
  Promise<{ alpha: Uint8Array; w: number; h: number } | undefined>
>();

function frameAlpha(url: string) {
  let known = frameAlphas.get(url);
  if (!known) {
    known = new Promise((resolve) => {
      const picture = new Image();
      picture.decoding = "async";
      picture.onload = () => {
        try {
          const w = picture.naturalWidth;
          const h = picture.naturalHeight;
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context || !w || !h) return resolve(undefined);
          context.drawImage(picture, 0, 0);
          const rgba = context.getImageData(0, 0, w, h).data;
          const alpha = new Uint8Array(w * h);
          for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
          resolve({ alpha, w, h });
        } catch {
          // (a picture the page may not read: the card as it is)
          resolve(undefined);
        }
      };
      picture.onerror = () => resolve(undefined);
      picture.src = url;
    });
    frameAlphas.set(url, known);
  }
  return known;
}

/**
 * Konkord (the card's corners showed outside a round frame):
 * the card's `border-radius` under a frame: `least` px each corner, unless
 * the frame's corners ask otherwise (frameCorners); undefined when they
 * don't, without a frame, or until its picture is read
 */
export function useFrameCorners(
  frame: () => WornItem | undefined,
  size: () => { width: number; height: number } | undefined,
  least: number,
): Accessor<string | undefined> {
  const [corners] = createResource(
    () => {
      const worn = frame();
      const card = size();
      return worn?.slice && card?.height
        ? { still: worn.still, slice: worn.slice, depth: worn.depth, ...card }
        : undefined;
    },
    async ({ still, slice, depth, width, height }) => {
      const picture = await frameAlpha(still);
      if (!picture) return undefined;
      const radii = frameCorners(
        picture.alpha,
        picture.w,
        picture.h,
        slice,
        width,
        height,
        depth,
        least,
      );
      if (radii.every((r) => r === least)) return undefined;
      return radii.map((r) => `${r}px`).join(" ");
    },
  );
  return () => (frame()?.slice ? corners.latest : undefined);
}

/**
 * Konkord: a profile frame around an open profile card. The picture is cut
 * in nine (CSS border-image) at its border sizes (`slice`), so only the
 * middle of each side stretches with the card's height; its border is drawn
 * at the card's scale (`width`), mostly outside the card (FRAME_OUTSIDE, or
 * the frame's own share: a round inside corner needs more over the card),
 * the rest over its edge, clear of the name and text. The card needs
 * `position: relative`.
 */
export function ProfileFrame(props: { frame?: WornItem; width: number }) {
  return (
    <Show when={props.frame?.slice && props.frame}>
      {(frame) => {
        // read each time: the frame can change while the card is open
        const sides = () => frame().slice!.slice(1, 5);
        const placed = () =>
          frameInsets(frame().slice!, props.width, frame().depth);
        const style = (url: string) => ({
          inset: placed()
            .insets.map((inset) => `${inset}px`)
            .join(" "),
          "border-width": placed()
            .borders.map((side) => `${side}px`)
            .join(" "),
          "border-image-source": `url("${url}")`,
          // Konkord: the middle drawn too (`fill`): the
          // inside curve of a frame's corners goes past its border sizes,
          // and was cut straight there, the card's square corner showing
          "border-image-slice": `${sides().join(" ")} fill`,
        });
        return (
          <div data-animate aria-hidden="true">
            <For each={["still", "anim"] as const}>
              {(kind) => (
                <div
                  class={frameLayer}
                  {...{ [`data-cosmetic-${kind}`]: "" }}
                  style={style(kind === "still" ? frame().still : frame().file)}
                />
              )}
            </For>
          </div>
        );
      }}
    </Show>
  );
}

const effectLayer = css({
  position: "absolute",
  inset: 0,
  zIndex: 2,
  overflow: "hidden",
  borderRadius: "inherit",
  pointerEvents: "none",
});

const effectPicture = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
});

const frameLayer = css({
  position: "absolute",
  zIndex: 3,
  borderStyle: "solid",
  borderColor: "transparent",
  borderImageRepeat: "stretch",
  pointerEvents: "none",
});
