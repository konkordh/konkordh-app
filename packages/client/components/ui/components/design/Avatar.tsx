import {
  JSXElement,
  Show,
  createContext,
  createSignal,
  onCleanup,
  useContext,
} from "solid-js";

import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { smallDecoration } from "@revolt/rtc/cosmeticItems";
import { Initials } from "../utils";
import { isBroken, markBroken } from "../utils/brokenPictures";

import { stillWhenAsleep } from "../utils/sleep";

import { useState } from "@revolt/state";
import { Ripple } from "./Ripple";

export type Props = {
  /**
   * Avatar size
   */
  size?: number;

  /**
   * Avatar shape override
   */
  shape?: "circle" | "square" | "rounded-square";

  /**
   * Image source
   */
  src?: string;

  /**
   * Fallback if no source
   */
  fallback?: string | JSXElement;

  /**
   * Konkord: alternative text, defaults to a string fallback
   */
  alt?: string;

  /**
   * If this avatar falls back, use primary contrasting colours
   */
  primaryContrast?: boolean;

  /**
   * Whether the fallback content is drawn on a background circle (default true)
   */
  fallbackBackground?: boolean;

  /**
   * Punch a hole through the avatar
   */
  holepunch?:
    | "bottom-right"
    | "top-right"
    | "right"
    | "overlap"
    | "overlap-subtle"
    | "none"
    | false;

  /**
   * Specify overlay component
   */
  overlay?: JSXElement;

  /**
   * Konkord: profile decoration around the picture (rtc/cosmetics.ts): its
   * first frame, played on hover (styles.css)
   */
  decoration?: { file: string; still: string; small?: string; big?: boolean };

  /**
   * Konkord: always play the decoration (the open profile)
   */
  animateDecoration?: boolean;

  /**
   * Konkord: in light mode, a moving photo plays as if the pointer were on
   * it (the card of the mouse: it lets the pointer through)
   */
  playing?: boolean;

  /**
   * Whether this icon is interactive
   */
  interactive?: boolean;

  /**
   * Click handler
   */
  onClick?: (e: MouseEvent) => void;

  /**
   * HTML Web Component slot
   */
  slot?: string;
};

/**
 * Avatar image
 */
const Image = styled("img", {
  base: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
});

/**
 * Text fallback container
 */
const FallbackBase = styled("div", {
  base: {
    width: "100%",
    height: "100%",

    display: "flex",
    alignItems: "center",
    justifyContent: "center",

    fontWeight: 600,
    fontSize: "0.75rem",
  },
  variants: {
    contrast: {
      true: {
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
      },
      false: {
        fill: "var(--md-sys-color-on-surface)",
        color: "var(--md-sys-color-on-surface)",
        background: "var(--md-sys-color-surface-container-low)",
      },
      bare: {
        fill: "var(--md-sys-color-on-surface)",
        color: "var(--md-sys-color-on-surface)",
      },
    },
  },
  defaultVariants: {
    contrast: false,
  },
});

/**
 * Konkord: Stoat's previews of avatars and icons are 128 px lossy WebP,
 * blurry wherever a picture is shown bigger (profile, call tiles). There the
 * original file is used instead.
 */
const PREVIEW_PX = 128;

export function sharpSrc(src: string | undefined, size: number | undefined) {
  if (!src || !size) return src;
  if (size * (globalThis.devicePixelRatio || 1) <= PREVIEW_PX) return src;
  // only previews: the id is the last part of the address
  return /\/(avatars|icons)\/[A-Za-z0-9_-]+$/.test(src)
    ? `${src}/original`
    : src;
}

/**
 * Konkord: pages full of people (Home, friends) keep animated
 * photos still until the pointer is on them, as the list on the left does;
 * the call and the member list go on playing theirs
 */
export const PhotosOnHover = createContext(false);

/**
 * Generic Avatar component
 *
 * Partially inspired by Adw.Avatar API, we allow users to specify a fallback component (usually just text) to display in case the URL is invalid.
 */
export function Avatar(props: Props) {
  const state = useState();
  const onlyHovered = useContext(PhotosOnHover);
  // Konkord: light mode: an animated photo moves only with the pointer on
  // it, or on the row / tile / card it sits in
  const [hovered, setHovered] = createSignal(false);
  const watchHover = (el: SVGSVGElement) => {
    queueMicrotask(() => {
      const host =
        el.closest<HTMLElement>(
          "[data-cosmetic-host], [data-cosmetic-card], .vc_tile, a, button, [role=button], [role=listitem]",
        ) ?? el;
      const on = () => setHovered(true);
      const off = () => setHovered(false);
      // (drawn again under a pointer already there: no enter comes)
      if (host.matches(":hover")) on();
      host.addEventListener("pointerenter", on);
      host.addEventListener("pointerleave", off);
      onCleanup(() => {
        host.removeEventListener("pointerenter", on);
        host.removeEventListener("pointerleave", off);
      });
    });
  };
  // Konkord: the address really asked for: a still frame while animations
  // rest (idle or hidden app), else the sharp version where shown big
  const shown = () => {
    const still = stillWhenAsleep(
      props.src,
      hovered() || !!props.playing,
      onlyHovered,
    );
    const wanted =
      still !== props.src ? still : sharpSrc(props.src, props.size);
    // Konkord: an original (animated GIF, or the sharp one) that failed gives
    // way to the still preview before the initials
    if (wanted?.endsWith("/original") && isBroken(wanted))
      return wanted.slice(0, -"/original".length);
    return wanted;
  };

  return (
    <ParentBase
      ref={watchHover}
      slot={props.slot}
      style={{
        width: props.size + "px",
        height: props.size + "px",
        // Konkord: the decoration reaches past the picture's edge
        overflow: props.decoration ? "visible" : undefined,
      }}
      viewBox="0 0 32 32"
      interactive={props.interactive}
      onClick={props.onClick}
    >
      <g
        mask={
          props.holepunch && props.holepunch !== "none"
            ? `url(#holepunch-${props.holepunch})`
            : undefined
        }
      >
        <foreignObject
          x="0"
          y="0"
          width="32"
          height="32"
          class={css({ transition: "var(--transitions-fast) filter" })}
        >
          <Shape
            style={
              !props.shape
                ? { "border-radius": `${state.theme.avatarRadius}%` }
                : {}
            }
            shape={props.shape}
          >
            <Show when={props.interactive}>
              <Ripple />
            </Show>
            <Show
              // Konkord: a picture that didn't load gives way to the fallback
              // (it was the browser's broken-picture icon)
              when={isBroken(shown()) ? undefined : props.src}
              keyed
              fallback={
                <FallbackBase
                  contrast={
                    props.fallbackBackground === false
                      ? "bare"
                      : props.primaryContrast
                  }
                >
                  {typeof props.fallback === "string" ? (
                    <Initials input={props.fallback} maxLength={2} />
                  ) : (
                    props.fallback
                  )}
                </FallbackBase>
              }
            >
              {/* Konkord: named after the fallback (user / server name), empty
                  alt marks it decorative when there is no name */}
              <Image
                src={shown()}
                draggable={false}
                // the address this element asked for, not the newest one
                onError={(event) =>
                  markBroken(event.currentTarget.getAttribute("src") ?? "")
                }
                alt={
                  props.alt ??
                  (typeof props.fallback === "string" ? props.fallback : "")
                }
              />
            </Show>
          </Shape>
        </foreignObject>
      </g>
      {/* Konkord: the decoration, 120 % of the picture (150 % when big) and
          centred on it (its middle is see-through), under the status dot */}
      <Show when={props.decoration}>
        {(decoration) => {
          const side = () => (decoration().big ? 48 : 38.4);
          // Konkord: the 120 px copy where it is enough (a list's
          // photo of 32-40 px draws it 40-60 px; the picture is 240)
          const moving = () =>
            smallDecoration(decoration(), props.size) ?? decoration().file;
          const at = () => (decoration().big ? -8 : -3.2);
          return (
            <g
              data-animate={props.animateDecoration ? "" : undefined}
              pointer-events="none"
            >
              <image
                data-cosmetic-still
                href={decoration().still}
                x={at()}
                y={at()}
                width={side()}
                height={side()}
              />
              <image
                data-cosmetic-anim
                href={moving()}
                x={at()}
                y={at()}
                width={side()}
                height={side()}
              />
            </g>
          );
        }}
      </Show>
      {props.overlay}
    </ParentBase>
  );
}

/**
 * Avatar parent container
 */
const ParentBase = styled("svg", {
  base: {
    flexShrink: 0,
    userSelect: "none",
    cursor: "inherit",
  },
  variants: {
    interactive: {
      true: {
        cursor: "pointer",
      },
      false: {},
    },
  },
  defaultVariants: {
    interactive: false,
  },
});

/**
 * Shape container (for Ripple support)
 */
const Shape = styled("div", {
  base: {
    overflow: "hidden",
    width: "100%",
    height: "100%",
    transition: "border-radius var(--transitions-fast)",
  },
  variants: {
    shape: {
      circle: {
        borderRadius: "var(--borderRadius-circle)",
      },
      square: {},
      "rounded-square": {
        borderRadius: "var(--borderRadius-sm)",
      },
    },
  },
  defaultVariants: {
    shape: "circle",
  },
});
