import { type JSX, Show } from "solid-js";

import { css } from "styled-system/css";

/** Which part of the picture shows, as shares of its size (0 to 1) */
export interface BannerCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Konkord: how a banner looks with the photo and the name on top, like on the
 * profile card, before saving it. With `crop`, follows the part being chosen.
 */
export function BannerPreview(props: {
  src?: string;
  crop?: BannerCrop;
  avatar?: string;
  name: string;
  tag: string;
  label?: JSX.Element;
  /** Konkord: the profile page's own card, bigger and with no gap above */
  wide?: boolean;
}) {
  const picture = (): JSX.CSSProperties | undefined => {
    const crop = props.crop;
    if (!crop || !crop.w || !crop.h) return undefined;
    return {
      width: `${100 / crop.w}%`,
      height: `${100 / crop.h}%`,
      left: `${(-crop.x / crop.w) * 100}%`,
      top: `${(-crop.y / crop.h) * 100}%`,
    };
  };

  return (
    <div
      class={wrapper}
      data-banner-preview
      style={
        props.wide
          ? { "margin-top": "0", "--banner-preview-width": "min(520px, 100%)" }
          : undefined
      }
    >
      <Show when={props.label}>
        <span class={heading}>{props.label}</span>
      </Show>
      <div class={card}>
        <Show when={props.src}>
          <img
            src={props.src}
            alt=""
            draggable={false}
            class={image}
            style={picture() ?? { inset: "0", width: "100%", height: "100%" }}
          />
        </Show>
        <div class={shade} />
        <div class={details}>
          <Show
            when={props.avatar}
            fallback={<div class={avatar} style={{ background: "#555" }} />}
          >
            <img src={props.avatar} alt="" draggable={false} class={avatar} />
          </Show>
          <div class={names}>
            <span class={name}>{props.name}</span>
            <span class={tag}>{props.tag}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const wrapper = css({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  marginTop: "var(--gap-md)",
});

const heading = css({
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--md-sys-color-on-surface-variant)",
});

const card = css({
  position: "relative",
  overflow: "hidden",
  width: "var(--banner-preview-width, min(340px, 100%))",
  aspectRatio: "232/100",
  borderRadius: "var(--borderRadius-xl)",
  background: "var(--md-sys-color-primary-container)",
});

const image = css({
  position: "absolute",
  maxWidth: "none",
  objectFit: "cover",
});

const shade = css({
  position: "absolute",
  inset: 0,
  background: "linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.7))",
});

const details = css({
  position: "absolute",
  left: "var(--gap-lg)",
  right: "var(--gap-lg)",
  bottom: "var(--gap-lg)",
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-lg)",
  color: "#fff",
});

const avatar = css({
  width: "48px",
  height: "48px",
  flexShrink: 0,
  borderRadius: "50%",
  objectFit: "cover",
});

const names = css({
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  fontSize: "13px",
});

const name = css({
  fontWeight: 600,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const tag = css({
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
