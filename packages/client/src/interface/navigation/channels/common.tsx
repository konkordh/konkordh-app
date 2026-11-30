import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

/**
 * Common styles for sidebar
 */
export const SidebarBase = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    flexDirection: "column",
    overflow: "hidden",
    // borderRadius: "var(--borderRadius-lg)",
    // margin: "var(--gap-md) var(--gap-md) var(--gap-md) 0",
    width: "var(--layout-width-channel-sidebar)",

    fill: "var(--md-sys-color-on-surface)",
    color: "var(--md-sys-color-on-surface)",
    // Konkord: the side column under it paints the background
    background: "transparent",

    "& a": {
      textDecoration: "none",
    },

    _phone: {
      flexGrow: 1,
    },
  },
});

/**
 * Konkord: the same as a class, for a plain element that needs a directive
 * (use:floating does nothing on styled components)
 */
export const sidebarBase = css({
  display: "flex",
  flexShrink: 0,
  flexDirection: "column",
  overflow: "hidden",
  width: "var(--layout-width-channel-sidebar)",

  fill: "var(--md-sys-color-on-surface)",
  color: "var(--md-sys-color-on-surface)",
  background: "transparent",

  "& a": {
    textDecoration: "none",
  },

  _phone: {
    flexGrow: 1,
  },
});
