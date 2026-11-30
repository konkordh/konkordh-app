import { For, Show } from "solid-js";

import { css } from "styled-system/css";

import { type WornItem, CARD_COLOR } from "@revolt/rtc/cosmeticItems";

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
 */
export function ProfileEffect(props: { effect?: WornItem }) {
  return (
    <Show when={props.effect}>
      {(effect) => (
        <div class={effectLayer} data-animate aria-hidden="true">
          <img
            data-cosmetic-still
            class={effectPicture}
            src={effect().still}
            alt=""
            draggable={false}
          />
          <img
            data-cosmetic-anim
            class={effectPicture}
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
        const outside = () => (frame().slice![5] ?? FRAME_OUTSIDE * 100) / 100;
        const scaled = () =>
          sides().map((side) => (side * props.width) / frame().slice![0]);
        const style = (url: string) => ({
          inset: scaled()
            .map((side) => `${-side * outside()}px`)
            .join(" "),
          "border-width": scaled()
            .map((side) => `${side}px`)
            .join(" "),
          "border-image-source": `url("${url}")`,
          "border-image-slice": sides().join(" "),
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

/** how much of a frame's border sits outside the card */
const FRAME_OUTSIDE = 0.85;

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
