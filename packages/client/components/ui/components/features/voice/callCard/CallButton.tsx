import { JSX, Show } from "solid-js";

import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: a call control, a flat rounded square (like Fluxer / Discord).
 *
 * `off` paints it red (muted, deafened), `on` lights it with the accent
 * (sharing, noise suppression), `danger` is the end call button and `ghost`
 * has no background until hovered. `menu` adds a small arrow on the corner
 * that opens a menu (devices, engine); the same menu opens on right click,
 * or on a plain click with `menuOnPress` (then `onPress` isn't called).
 */
export function CallButton(props: {
  size?: "mini" | "xs" | "sm";
  off?: boolean;
  on?: boolean;
  danger?: boolean;
  ghost?: boolean;
  /** stretches to share the row with the other wide buttons */
  wide?: boolean;
  disabled?: boolean;
  tooltip: string;
  onPress: () => void;
  contextMenu?: () => JSX.Element;
  menu?: () => JSX.Element;
  menuLabel?: string;
  menuOnPress?: boolean;
  children: JSX.Element;
}) {
  const tone = () =>
    props.danger
      ? "danger"
      : props.off
        ? "off"
        : props.on
          ? "on"
          : props.ghost
            ? "ghost"
            : "normal";

  return (
    <Holder wide={props.wide}>
      {/* Konkord: plain elements, the floating directive (tooltip, menu)
          doesn't run on styled components */}
      <button
        type="button"
        class={button({
          size: props.size ?? "sm",
          tone: tone(),
          wide: props.wide,
        })}
        disabled={props.disabled}
        aria-label={props.tooltip}
        onClick={(event) => {
          event.stopPropagation();
          if (!props.disabled && !(props.menuOnPress && props.menu))
            props.onPress();
        }}
        use:floating={{
          tooltip: { placement: "top", content: props.tooltip },
          contextMenu: props.contextMenu ?? props.menu,
          contextMenuHandler:
            props.menuOnPress && props.menu ? "click" : undefined,
          contextMenuAnchored: true,
        }}
      >
        {props.children}
      </button>
      <Show when={props.menu && !props.disabled}>
        <button
          type="button"
          class={arrow({ size: props.size ?? "sm" })}
          aria-label={props.menuLabel}
          onClick={(event) => event.stopPropagation()}
          use:floating={{
            tooltip: props.menuLabel
              ? { placement: "top", content: props.menuLabel }
              : undefined,
            contextMenu: props.menu,
            contextMenuHandler: "click",
            contextMenuAnchored: true,
          }}
        >
          <Symbol
            size={props.size === "sm" ? 14 : props.size === "xs" ? 12 : 10}
          >
            keyboard_arrow_down
          </Symbol>
        </button>
      </Show>
    </Holder>
  );
}

const Holder = styled("div", {
  base: {
    position: "relative",
    display: "inline-flex",
    flexShrink: 0,
  },
  variants: {
    wide: {
      true: { flex: 1, minWidth: 0 },
    },
  },
});

const button = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "none",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    fill: "currentColor",
    transition:
      "background-color .15s ease-out, color .15s ease-out, transform .1s ease-out",

    "&:active:not(:disabled)": {
      transform: "scale(.95)",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "2px",
    },
  },
  variants: {
    size: {
      sm: {
        width: "44px",
        height: "44px",
        borderRadius: "12px",
        fontSize: "22px",
        // Konkord: a narrow phone (360 px, or a bigger "display size") keeps
        // the call's buttons in one row
        "@media (max-width: 380px)": {
          width: "40px",
          height: "40px",
          fontSize: "20px",
        },
      },
      xs: {
        width: "34px",
        height: "34px",
        borderRadius: "9px",
        fontSize: "20px",
      },
      // Konkord: the mini call window over a chat (its
      // buttons were too big)
      mini: {
        // (smaller still, twice)
        width: "20px",
        height: "20px",
        borderRadius: "6px",
        fontSize: "13px",
      },
    },
    wide: {
      true: { width: "100%" },
    },
    tone: {
      normal: {
        background:
          "color-mix(in srgb, var(--md-sys-color-on-surface) 9%, transparent)",
        "&:hover:not(:disabled)": {
          background:
            "color-mix(in srgb, var(--md-sys-color-on-surface) 16%, transparent)",
        },
      },
      ghost: {
        background: "transparent",
        color: "var(--md-sys-color-on-surface-variant)",
        "&:hover:not(:disabled)": {
          color: "var(--md-sys-color-on-surface)",
          background:
            "color-mix(in srgb, var(--md-sys-color-on-surface) 9%, transparent)",
        },
      },
      off: {
        color: "#ff6166",
        background: "color-mix(in srgb, #f23f43 16%, transparent)",
        "&:hover:not(:disabled)": {
          background: "color-mix(in srgb, #f23f43 26%, transparent)",
        },
      },
      on: {
        color: "var(--md-sys-color-on-primary)",
        background: "var(--md-sys-color-primary)",
        "&:hover:not(:disabled)": {
          background:
            "color-mix(in srgb, var(--md-sys-color-primary) 85%, white)",
        },
      },
      danger: {
        color: "#fff",
        background: "#f23f43",
        "&:hover:not(:disabled)": {
          background: "#d9363a",
        },
      },
    },
  },
  compoundVariants: [
    // (on a phone as wide as the others: on a 384 px screen the wider one
    // pushed itself to a second row, and the call's pictures got squashed)
    {
      tone: "danger",
      size: "sm",
      css: {
        width: "60px",
        _phone: { width: "44px" },
        "@media (max-width: 380px)": { width: "40px" },
      },
    },
    { tone: "danger", size: "xs", css: { width: "44px" } },
    { tone: "danger", size: "mini", css: { width: "26px" } },
  ],
});

/**
 * The little arrow on the corner of a button with a menu
 */
const arrow = cva({
  base: {
    position: "absolute",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "2px solid var(--konkord-call-bar, #0e0d10)",
    borderRadius: "50%",
    cursor: "pointer",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    transition: "background-color .15s ease-out",

    "&:hover": {
      background: "var(--md-sys-color-surface-bright)",
    },
  },
  variants: {
    size: {
      sm: {
        width: "20px",
        height: "20px",
        top: "-6px",
        right: "-6px",
        // Konkord: a finger needs 24 px (the call's bar on a phone)
        _phone: { width: "24px", height: "24px", top: "-8px" },
      },
      xs: {
        width: "16px",
        height: "16px",
        top: "-5px",
        right: "-5px",
        // Konkord: a finger needs 24px (the sidebar's call panel on a phone)
        _phone: { width: "24px", height: "24px", top: "-9px", right: "-9px" },
      },
      mini: {
        width: "10px",
        height: "10px",
        top: "-3px",
        right: "-3px",
        _phone: { width: "24px", height: "24px", top: "-9px", right: "-9px" },
      },
    },
  },
});
