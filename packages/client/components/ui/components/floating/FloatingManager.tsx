/* eslint-disable solid/reactivity */
import { useFloating } from "solid-floating-ui";
import {
  For,
  Match,
  Show,
  Switch,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Presence } from "solid-motionone";

import { autoUpdate, flip, offset, shift } from "@floating-ui/dom";

import { useDevice } from "@revolt/common";
import { Keybind, KeybindAction } from "@revolt/keybinds";

import { FloatingElement, floatingElements } from "../../directives";

import { ActionSheet, dismissFloatingElements } from ".";
import { AutoComplete } from "./AutoComplete";
import { swallowNextClick } from "./clicks";
import { TooltipBase } from "./Tooltip";
import { UserCard } from "./UserCard";

/**
 * Whether a floating element is visible
 *
 * Konkord: not counting tooltips, which close with the mouse: one on screen
 * took Esc from the window and the letters from the message box
 */
export function floatingOpen() {
  return floatingElements().some((el) => {
    const shown = el.show();
    return shown && !shown.tooltip;
  });
}

/**
 * Render the actual floating elements
 */
export function FloatingManager() {
  let mouseX = 0,
    mouseY = 0;

  /**
   * Keep track of last mouse position at all times
   */
  function onMouseMove({ clientX, clientY }: PointerEvent) {
    mouseX = clientX;
    mouseY = clientY;
  }

  onMount(() => {
    document.addEventListener("pointermove", onMouseMove);
    document.addEventListener("pointerdown", onMouseMove);
  });
  onCleanup(() => {
    document.removeEventListener("pointermove", onMouseMove);
    document.removeEventListener("pointerdown", onMouseMove);
  });

  return (
    <Portal mount={document.getElementById("floating")!}>
      <For each={floatingElements()}>
        {(element) => (
          <Presence>
            <Show when={element.show()}>
              <Floating {...element} mouseX={mouseX} mouseY={mouseY} />
            </Show>
          </Presence>
        )}
      </For>

      <Show when={floatingOpen()}>
        <Keybind
          keybind={KeybindAction.CLOSE_FLOATING}
          onPressed={dismissFloatingElements}
        />
      </Show>
    </Portal>
  );
}

/**
 * Render a floating element
 */
function Floating(props: FloatingElement & { mouseX: number; mouseY: number }) {
  const [floating, setFloating] = createSignal<HTMLDivElement>();
  const device = useDevice();

  /**
   * Whether to present a context menu as a bottom action sheet
   *
   * On touch devices the anchored, pointer-positioned menu is both hard to tap
   * and unfamiliar, so present the same menu as a full-width bottom sheet.
   */
  const asActionSheet = () => {
    const current = props.show();
    if (!current?.contextMenu) return false;

    // Konkord: a touch device only (Stoat's goes by the size of the window:
    // on a computer, a narrow window turned every right click menu into a
    // sheet at the bottom), and not the menus that ask to stay in place
    if (!device.hasCoarsePointer || props.config().contextMenuAnchored)
      return false;

    return device.layout() !== "desktop";
  };

  /**
   * Figure out placement of the floating element
   */
  const placement = () => {
    const current = props.show();
    if (!current) return;

    if (current.tooltip) {
      return current.tooltip.placement;
    } else if (current.userCard) {
      return "right-start";
    } else if (current.contextMenu) {
      return "right-start";
    } else if (current.autoComplete) {
      return "top-start";
    }
  };

  /**
   * Determine element to provide
   */
  const element = () => {
    const current = props.show();

    if (current?.contextMenu) {
      return {
        /**
         * Determine client rectangle for virtual element
         */
        getBoundingClientRect() {
          return {
            width: 0,
            height: 0,
            x: props.mouseX,
            y: props.mouseY,
            left: props.mouseX,
            right: props.mouseX,
            top: props.mouseY,
            bottom: props.mouseY,
          };
        },
      };
    } else {
      return props.element;
    }
  };

  const position = useFloating(element, floating, {
    placement: placement(),
    // Konkord: room for a profile frame around the profile card (it
    // reaches out of the card, ProfileCosmetics.tsx)
    middleware: [
      offset(5),
      flip(),
      shift({ padding: props.show()?.userCard ? 48 : 0 }),
    ],
    // Konkord: a right click menu too. It was placed once,
    // as it opened; the microphone's list of devices grew a moment later
    // and the menu ended under the bottom of the window
    whileElementsMounted: autoUpdate,
  });

  /**
   * Dismiss floating element when clicking elsewhere
   */
  function onMouseDown(e: PointerEvent) {
    if (!e.defaultPrevented) {
      const currentlyShown = props.show();
      if (!currentlyShown?.contextMenu && !currentlyShown?.userCard) return;

      props.hide();
      // Konkord: a left press outside a menu only closes it, like Esc
      if (currentlyShown.contextMenu && e.button === 0) swallowNextClick();
    }
  }

  if (props.config().contextMenu || props.config().userCard) {
    onMount(() => document.addEventListener("pointerdown", onMouseDown));
    onCleanup(() => document.removeEventListener("pointerdown", onMouseDown));
  }

  /**
   * Always dismiss context menu on click
   */
  function onClick(event: MouseEvent) {
    // Konkord: a menu that stays open while picking (keepFloatingOpen)
    if ((event as MouseEvent & { konkordKeepOpen?: boolean }).konkordKeepOpen)
      return;
    const currentlyShown = props.show();
    if (!currentlyShown?.contextMenu) return;

    props.hide();
  }

  if (props.config().contextMenu) {
    onMount(() => document.addEventListener("click", onClick));
    onCleanup(() => document.removeEventListener("click", onClick));
  }

  return (
    <Show
      when={asActionSheet()}
      fallback={
        <div
          ref={setFloating}
          use:motion={{
            initial: { opacity: 0 },
            animate: { opacity: 1 },
            transition: { duration: 0.1, easing: [0.87, 0, 0.13, 1] },
          }}
          style={{
            position: position.strategy,
            top: `${position.y ?? 0}px`,
            left: `${position.x ?? 0}px`,
            "z-index": props.show()?.userCard ? "99" : "999",
            // Konkord: a tooltip over the next button took that button's clicks
            "pointer-events": props.show()?.tooltip ? "none" : undefined,
          }}
        >
          {/* Konkord: each part reads what its Match saw, never props.show()
              again: closing a profile card read "userCard" of nothing for a
              moment before the Match let go */}
          <Switch>
            <Match when={props.show()?.tooltip}>
              {(tooltip) => (
                <TooltipBase>
                  {typeof tooltip().content === "function"
                    ? (tooltip().content as (arg1: object) => void)({})
                    : tooltip().content}
                </TooltipBase>
              )}
            </Match>
            <Match when={props.show()?.userCard}>
              {(card) => (
                <UserCard
                  user={card().user}
                  member={card().member}
                  bot={card().bot}
                  onClose={props.hide}
                />
              )}
            </Match>
            <Match when={props.show()?.contextMenu}>
              {(menu) => menu()({})}
            </Match>
            <Match when={props.show()?.autoComplete}>
              {(complete) => <AutoComplete {...complete()} />}
            </Match>
          </Switch>
        </div>
      }
    >
      <ActionSheet onClose={props.hide}>
        {props.show()!.contextMenu!({})}
      </ActionSheet>
    </Show>
  );
}
