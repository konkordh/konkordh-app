import { useDevice } from "@revolt/common";
import { preloadProfile } from "@revolt/ui/components/features/profiles/profileCache";
import {
  type Accessor,
  type JSX,
  createEffect,
  createSignal,
  on,
  onCleanup,
} from "solid-js";

import { addLongPressListener } from "./longPress";

/** Konkord: how long the mouse stays on someone before their card is prepared */
const PRELOAD_HOVER_MS = 150;

type Props = JSX.Directives["floating"] & object;
/** nothing given */
const NONE: Props = {};

/**
 * Konkord: a click this soon after a press that found the menu open only
 * closes it (see onPressClick)
 */
const PRESS_CLOSE_MS = 1000;

export type FloatingElement = {
  config: () => Props;
  element: HTMLElement;
  hide: () => void;
  show: Accessor<Props | undefined>;
};

/**
 * Konkord: the registered elements live in a plain map, the signal only says
 * it changed. It was a signal holding the list, updated from the previous
 * list: the router changes pages inside a transition, where an update starts
 * from the list as it was when the transition began, and on finishing that
 * list came back with the elements removed meanwhile. Every page left stayed
 * registered, and held in memory whole (messages, member list), more on each
 * group visited.
 */
const registry = new Map<HTMLElement, FloatingElement>();
const [registryChanged, setRegistryChanged] = createSignal(undefined, {
  equals: false,
});

/** The floating elements registered now */
export function floatingElements(): FloatingElement[] {
  registryChanged();
  return [...registry.values()];
}

/**
 * Register a new floating element
 * @param element element
 */
export function registerFloatingElement(element: FloatingElement) {
  registry.set(element.element, element);
  setRegistryChanged();
}

/**
 * Un register floating element
 * @param element DOM Element
 */
export function unregisterFloatingElement(element: HTMLElement) {
  if (registry.delete(element)) setRegistryChanged();
}

/**
 * Add floating elements
 * @param element Element
 * @param accessor Parameters
 */
export function floating(element: HTMLElement, accessor: Accessor<Props>) {
  if (!accessor()) return;
  // Konkord: what the element was given can go away while it is on the
  // page (someone who left, a menu with nothing to show); read as nothing
  // given, never as a missing object (it threw "reading 'userCard' of
  // undefined", the same words as the errors of 26/11, which came from the
  // card being closed: FloatingManager.tsx; this one was found by test)
  const given = (): Props => accessor() ?? NONE;

  const { isIOSTouch } = useDevice();

  const [show, setShow] = createSignal<Props | undefined>();
  // DEBUG: createEffect(() => console.info("show:", show()));

  registerFloatingElement({
    config: given,
    element,
    show,
    /**
     * Hide the element
     */
    hide() {
      setShow(undefined);
    },
  });

  /**
   * Trigger a floating element
   */
  function trigger(
    target: keyof Props,
    desiredState?: boolean,
    pointerType?: string,
  ) {
    const current = show();
    const config = given();

    if (target === "userCard" && config.userCard) {
      if (current?.userCard) {
        setShow(undefined);
      } else if (!current) {
        setShow({ userCard: config.userCard });
      } else {
        setShow(undefined);
        setShow({ userCard: config.userCard });
      }
    }

    if (target === "tooltip" && config.tooltip) {
      if (current?.tooltip) {
        if (desiredState !== true) {
          setShow(undefined);
        }
      } else if (!current) {
        if (desiredState !== false) {
          setShow({ tooltip: config.tooltip });
        }
      }
    }

    if (target === "contextMenu" && config.contextMenu) {
      const state = {
        contextMenu: config.contextMenu,
        contextMenuPointerType: pointerType,
      };

      if (current?.contextMenu) {
        setShow(undefined);
      } else if (!current) {
        setShow(state);
      } else {
        setShow(undefined);
        setShow(state);
      }
    }
  }

  /**
   * Handle click events
   */
  function onClick() {
    // TODO: handle shift+click for mention
    trigger("userCard");
  }

  // Konkord: the mouse stopped on someone: their card opens at once on the click
  let preloadTimer: ReturnType<typeof setTimeout> | undefined;
  function onCardHover() {
    clearTimeout(preloadTimer);
    preloadTimer = setTimeout(() => {
      const user = given().userCard?.user;
      if (user) preloadProfile(user);
    }, PRELOAD_HOVER_MS);
  }
  function onCardLeave() {
    clearTimeout(preloadTimer);
  }

  /**
   * Handle context menu click
   */
  function onContextMenu(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    // Konkord: a right click on the element whose menu was open closes it
    // (the press already hid it, don't open it again)
    const rightPressed = rightPressedOpenAt;
    rightPressedOpenAt = undefined;
    if (
      event.type === "contextmenu" &&
      rightPressed !== undefined &&
      performance.now() - rightPressed < PRESS_CLOSE_MS
    )
      return;

    trigger(
      "contextMenu",
      undefined,
      event instanceof PointerEvent ? event.pointerType : undefined,
    );
  }

  /**
   * Konkord: a left press on a button (or an arrow / user card) while its
   * menu is open only closes it (the press elsewhere already does). Without
   * this the press closed it and the click opened it again (arrow buttons),
   * or the click also ran the button's own action (mute while closing the
   * device menu). Links and buttons inside the element keep their clicks.
   */
  let pressedOpenAt: number | undefined;
  let rightPressedOpenAt: number | undefined;

  function onPressStart(event: PointerEvent) {
    const current = show();
    rightPressedOpenAt =
      event.button === 2 && current?.contextMenu
        ? performance.now()
        : undefined;
    const config = given();
    pressedOpenAt =
      event.button === 0 &&
      (current?.userCard ||
        (current?.contextMenu &&
          (config.contextMenuHandler === "click" ||
            element.tagName === "BUTTON")))
        ? performance.now()
        : undefined;
  }

  function onPressClick(event: MouseEvent) {
    const pressed = pressedOpenAt;
    pressedOpenAt = undefined;
    if (
      pressed === undefined ||
      // a click from the keyboard, or long after the press
      event.detail === 0 ||
      performance.now() - pressed > PRESS_CLOSE_MS
    )
      return;
    const inner = (event.target as Element | null)?.closest?.(
      "a, button, input, select, textarea",
    );
    if (inner && inner !== element && element.contains(inner)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setShow(undefined);
  }

  const onPressCancel = () => (pressedOpenAt = undefined);

  element.addEventListener("pointerdown", onPressStart);
  element.addEventListener("pointercancel", onPressCancel);
  element.addEventListener("click", onPressClick, true);
  onCleanup(() => {
    element.removeEventListener("pointerdown", onPressStart);
    element.removeEventListener("pointercancel", onPressCancel);
    element.removeEventListener("click", onPressClick, true);
  });

  /**
   * Handle pointer entering
   *
   * Touch is ignored, iOS sends a compatibility mouseenter after a tap
   * that never gets a matching mouseleave, leaving the tooltip stuck open
   */
  function onPointerEnter(event: PointerEvent) {
    if (event.pointerType !== "touch") trigger("tooltip", true);
  }

  /**
   * Handle pointer leaving
   */
  function onPointerLeave(event: PointerEvent) {
    // Touch leaves on lift, long press tooltips stay until the next tap instead
    if (event.pointerType !== "touch") trigger("tooltip", false);
  }

  let touchActive = false;

  function onTouchDown(event: PointerEvent) {
    if (event.pointerType === "touch") touchActive = true;
  }

  function onTouchEnd() {
    touchActive = false;
  }

  /**
   * Show the tooltip from a long press and hide it on the next tap anywhere
   */
  function showFromLongPress() {
    trigger("tooltip", true);
    document.addEventListener("pointerdown", dismissLongPress, true);
  }

  function dismissLongPress() {
    trigger("tooltip", false);
    document.removeEventListener("pointerdown", dismissLongPress, true);
  }

  /**
   * Android fires a native contextmenu on long press, keep it from reaching the parent
   */
  function onTouchContextMenu(event: Event) {
    const fromTouch =
      touchActive || (event as PointerEvent).pointerType === "touch";
    if (!fromTouch) return;

    event.preventDefault();
    event.stopPropagation();
    showFromLongPress();
  }

  createEffect(
    on(
      () => given().userCard,
      (userCard) => {
        if (userCard) {
          element.style.cursor = "pointer";
          element.style.userSelect = "none";
          element.addEventListener("click", onClick);
          element.addEventListener("mouseenter", onCardHover);
          element.addEventListener("mouseleave", onCardLeave);

          onCleanup(() => {
            clearTimeout(preloadTimer);
            element.removeEventListener("click", onClick);
            element.removeEventListener("mouseenter", onCardHover);
            element.removeEventListener("mouseleave", onCardLeave);
          });
        }
      },
    ),
  );

  createEffect(
    on(
      () => given().tooltip,
      (tooltip) => {
        if (tooltip) {
          element.ariaLabel =
            typeof tooltip.content === "string"
              ? tooltip.content
              : tooltip!.aria!;

          element.addEventListener("pointerenter", onPointerEnter);
          element.addEventListener("pointerleave", onPointerLeave);

          onCleanup(() => {
            element.removeEventListener("pointerenter", onPointerEnter);
            element.removeEventListener("pointerleave", onPointerLeave);
          });

          if (tooltip.longPress) {
            element.addEventListener("pointerdown", onTouchDown);
            element.addEventListener("pointerup", onTouchEnd);
            element.addEventListener("pointercancel", onTouchEnd);
            element.addEventListener("contextmenu", onTouchContextMenu);
            onCleanup(addLongPressListener(element, showFromLongPress));

            onCleanup(() => {
              element.removeEventListener("pointerdown", onTouchDown);
              element.removeEventListener("pointerup", onTouchEnd);
              element.removeEventListener("pointercancel", onTouchEnd);
              element.removeEventListener("contextmenu", onTouchContextMenu);
              document.removeEventListener(
                "pointerdown",
                dismissLongPress,
                true,
              );
            });
          }
        } else if (show()?.tooltip) {
          // Konkord: the tooltip went away while shown (the call's signal
          // bars drop it when their panel opens): without its mouseleave it
          // stayed on screen
          setShow(undefined);
        }
      },
    ),
  );

  createEffect(
    on(
      () => given().contextMenu,
      (contextMenu) => {
        if (contextMenu) {
          // Konkord: remembered, the config may have changed by cleanup time
          // (a click listener left behind would swallow the button's clicks)
          const handler = given().contextMenuHandler ?? "contextmenu";

          element.addEventListener(handler, onContextMenu);
          onCleanup(() => element.removeEventListener(handler, onContextMenu));

          // iOS Safari never fires contextmenu for touch, so emulate it with a long press
          if (handler === "contextmenu" && isIOSTouch) {
            onCleanup(addLongPressListener(element, onContextMenu));
          }
        }
      },
    ),
  );

  onCleanup(() => unregisterFloatingElement(element));
}
