import { Show } from "solid-js";

import { css } from "styled-system/css";

/**
 * Konkord: a nameplate (profile customization, rtc/cosmetics.ts) behind a
 * row with someone's name: its first frame, playing while `animate` (the
 * row under the pointer). The row needs `position: relative` and
 * `isolation: isolate` (it sits under the row's content).
 */
export function Nameplate(props: {
  plate?: { file: string; still: string; big?: boolean };
  animate?: boolean;
}) {
  return (
    <Show when={props.plate}>
      {(plate) => (
        <div
          class={layer}
          data-animate={props.animate ? "" : undefined}
          data-big={plate().big ? "" : undefined}
          aria-hidden="true"
        >
          <img
            data-cosmetic-still
            class={picture}
            src={plate().still}
            alt=""
            draggable={false}
          />
          <img
            data-cosmetic-anim
            class={picture}
            src={plate().file}
            alt=""
            draggable={false}
          />
        </div>
      )}
    </Show>
  );
}

/** Konkord: what a row with a nameplate needs */
export const nameplateHost = css({
  position: "relative",
  isolation: "isolate",
});

const layer = css({
  position: "absolute",
  inset: 0,
  zIndex: -1,
  overflow: "hidden",
  borderRadius: "var(--borderRadius-md)",
  pointerEvents: "none",
  // a big plate leaps out of the row: its picture is half as tall again
  // with the row in its middle (the row's round corners are in the picture)
  "&[data-big]": {
    overflow: "visible",
    "& img": { top: "-25%", height: "150%" },
  },
});

const picture = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  objectPosition: "right center",
});
