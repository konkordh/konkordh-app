import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";
import { css } from "styled-system/css";

import { Settings, SettingsConfigurations } from "@revolt/app";
import { useState } from "@revolt/state";
import { DialogProps } from "@revolt/ui";
import { SlideDrawer } from "@revolt/ui/components/navigation/SlideDrawer";

import { Modals } from "../types";

/**
 * Modal to display server information
 */
export function SettingsModal(
  props: DialogProps & Modals & { type: "settings" },
) {
  const { setDiagDrawer } = useState();
  // eslint-disable-next-line solid/reactivity
  const config = SettingsConfigurations[props.config];

  //Drawer slider for mobile
  let rootRef, sDrawer: SlideDrawer | undefined;
  const [contRef, setContRef] = createSignal<HTMLDivElement>();
  createEffect(
    on(contRef, (cont) => {
      if (!cont || sDrawer) return;
      // Konkord: on a phone, the list of pages first, unless a page was asked
      // for (Customization, VIP): straight to it (back goes to the list)
      sDrawer = new SlideDrawer(
        cont,
        rootRef!,
        !(props.context as { page?: string } | undefined)?.page,
      );
      setDiagDrawer(sDrawer);
    }),
  );
  onCleanup(() => {
    sDrawer?.delete();
    setDiagDrawer((sDrawer = undefined));
  });

  /**
   * Konkord: the wheel anywhere on the settings (the list at the side, the
   * empty margins) scrolls the page shown, unless what is under the pointer
   * scrolls by itself
   */
  function onWheel(event: WheelEvent) {
    const content = contRef();
    if (!content || event.ctrlKey || event.defaultPrevented || !event.deltaY)
      return;
    for (
      let node = event.target as HTMLElement | null;
      node && node !== event.currentTarget;
      node = node.parentElement
    ) {
      if (node === content) return;
      if (node.scrollHeight > node.clientHeight + 1) {
        const overflow = getComputedStyle(node).overflowY;
        if (overflow === "auto" || overflow === "scroll") return;
      }
    }
    // lines or pages (a few mice), turned into pixels
    const unit =
      event.deltaMode === 1
        ? 40
        : event.deltaMode === 2
          ? content.clientHeight
          : 1;
    content.scrollTop += event.deltaY * unit;
  }

  return (
    <Portal mount={document.getElementById("floating")!}>
      <div class={settingsFrame} inert={!props.show} data-tab-scope>
        <Presence>
          <Show when={props?.show}>
            <Motion.div
              ref={(element: HTMLDivElement) => {
                rootRef = element;
                // (passive: the browser scrolls without waiting for this)
                element.addEventListener("wheel", onWheel, { passive: true });
              }}
              class={settingsOverlay}
              initial={{ opacity: 0, scale: 1.1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.1 }}
              transition={{
                duration: 0.3,
                easing: [0.17, 0.67, 0.58, 0.98],
              }}
            >
              <Settings
                onClose={props.onClose}
                render={config.render}
                title={config.title}
                list={config.list}
                context={props.context as never}
                contentRef={setContRef}
              />
            </Motion.div>
          </Show>
        </Presence>
      </div>
    </Portal>
  );
}

/**
 * Konkord: the whole window, minus the desktop app's own bar at the top (the
 * settings covered it: no way to minimise or close the window from here)
 */
const settingsFrame = css({
  zIndex: 100,
  position: "fixed",
  // (Stoat's: the four edges, so what is inside can be "100%" of it; without
  // the part behind a phone browser's address bar)
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
  pointerEvents: "none",

  "html[data-konkord-titlebar] &": {
    "--konkord-titlebar": "29px",
    top: "29px",
  },
});

const settingsOverlay =
  "settings_overlay " +
  css({
    display: "flex",
    height: "100%",
    // Background fills the screen, content stays inside the safe area
    padding:
      "var(--inset-top) var(--inset-right) var(--inset-bottom) var(--inset-left)",
    pointerEvents: "all",
    color: "var(--md-sys-color-on-surface)",
    // Konkord: same background as the app (gradient included), the content
    // split off by a hairline
    background: "var(--konkord-app-bg)",
  });
