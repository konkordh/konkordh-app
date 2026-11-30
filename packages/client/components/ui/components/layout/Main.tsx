import { cva } from "styled-system/css";

/**
 * Styles for the main content of a page
 *
 * This creates a surface on the lowest level with appropriate padding and separation.
 */
export const main = cva({
  base: {
    flexGrow: 1,
    minWidth: 0,
    minHeight: 0,

    display: "flex",
    overflow: "hidden",
    flexDirection: "column",

    // Konkord: flush with the window (no card around the content)
    paddingInline: "var(--gap-md)",
    // Konkord: see-through, so the theme's backdrop on the content shows
    background: "transparent",
    paddingBottom: "env(keyboard-inset-height)",

    _phone: {
      borderRadius: 0,
    },
  },
});
