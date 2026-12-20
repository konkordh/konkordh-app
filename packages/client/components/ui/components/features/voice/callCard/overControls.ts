import { type Accessor, createEffect, onCleanup } from "solid-js";

/**
 * Konkord: in full screen the call's buttons float over the bottom of what is
 * being watched, and a stream that reaches that far had its own buttons
 * (reload, stats, stop) under them, out of reach of the mouse. Tells the tile
 * how much of its bottom is covered; whatever sits there goes up by it, with
 * `var(--konkord-over-controls, 0px)`
 * @param tile The tile
 * @param fullscreen Whether the call is in full screen
 */
export function keepOverControls(
  tile: Accessor<HTMLElement | undefined>,
  fullscreen: Accessor<boolean>,
) {
  createEffect(() => {
    const element = tile();
    if (!element || !fullscreen()) return;

    const measure = () => {
      const controls = element
        .closest("[data-call-view]")
        ?.querySelector<HTMLElement>("[data-call-controls]");
      const view = controls?.offsetParent;
      if (!controls || !view) return;
      // (offsetTop: their place, not where they slide to when they go away)
      const top = view.getBoundingClientRect().top + controls.offsetTop;
      const covered = element.getBoundingClientRect().bottom - top;
      element.style.setProperty(
        "--konkord-over-controls",
        `${Math.max(0, Math.round(covered))}px`,
      );
    };

    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    // it may have moved without changing size: its buttons only show with the
    // pointer on it
    element.addEventListener("pointerenter", measure);
    onCleanup(() => {
      sizes.disconnect();
      element.removeEventListener("pointerenter", measure);
      element.style.removeProperty("--konkord-over-controls");
    });
  });
}
