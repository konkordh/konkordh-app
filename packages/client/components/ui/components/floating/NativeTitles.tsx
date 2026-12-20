import { useFloating } from "solid-floating-ui";
import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

import { autoUpdate, flip, offset, shift } from "@floating-ui/dom";

import { floatingElements } from "../../directives/floating";

import { TooltipBase } from "./Tooltip";

/** how long the mouse rests on something before its text shows */
const DELAY_MS = 400;

/**
 * Whether a title adds something: not when it only repeats what is already
 * written on the element in full
 */
function worthSaying(element: Element, text: string) {
  if (element.textContent?.trim() !== text.trim()) return true;
  return [element, ...element.querySelectorAll("*")].some(
    (part) => part.scrollWidth > part.clientWidth && part.clientWidth > 0,
  );
}

/**
 * Konkord: every `title` in the app, shown in our own tooltip instead of the
 * browser's square one. The attribute is taken off only while the mouse is
 * on the element (that is what keeps the browser quiet) and then put back.
 */
export function NativeTitles() {
  const [shown, setShown] = createSignal<{ element: Element; text: string }>();
  const [box, setBox] = createSignal<HTMLDivElement>();
  let held: { element: Element; text: string } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const position = useFloating(() => shown()?.element, box, {
    placement: "top",
    middleware: [offset(5), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });

  // the app wrote the title again while we held it (a button whose text
  // changes with a click): taken again, with the new text
  const rewritten = new MutationObserver(() => {
    const text = held?.element.getAttribute("title");
    if (!held || !text) return;
    held.text = text;
    held.element.removeAttribute("title");
    rewritten.takeRecords();
    if (shown()) setShown({ ...held });
  });

  function hide() {
    clearTimeout(timer);
    setShown(undefined);
  }

  function release() {
    hide();
    rewritten.disconnect();
    if (held && !held.element.hasAttribute("title"))
      held.element.setAttribute("title", held.text);
    held = undefined;
  }

  function onOver(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    let element = event.target instanceof Element ? event.target : null;
    while (
      element &&
      element !== held?.element &&
      !element.hasAttribute("title")
    )
      element = element.parentElement;
    if (element && element === held?.element) return;
    release();

    const text = element?.getAttribute("title");
    // (a frame's title is its name for screen readers)
    if (!element || !text || element.tagName === "IFRAME") return;
    held = { element, text };
    element.removeAttribute("title");
    rewritten.observe(element, { attributeFilter: ["title"] });
    timer = setTimeout(() => {
      if (!held?.element.isConnected) return;
      // a menu, a card or one of our tooltips is already open
      if (floatingElements().some((other) => other.show())) return;
      if (worthSaying(held.element, held.text)) setShown({ ...held });
    }, DELAY_MS);
  }

  /** the mouse left the window */
  function onOut(event: PointerEvent) {
    if (!event.relatedTarget) release();
  }

  onMount(() => {
    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    for (const type of ["pointerdown", "keydown", "wheel"])
      document.addEventListener(type, hide, { capture: true, passive: true });
  });
  onCleanup(() => {
    document.removeEventListener("pointerover", onOver, true);
    document.removeEventListener("pointerout", onOut, true);
    for (const type of ["pointerdown", "keydown", "wheel"])
      document.removeEventListener(type, hide, true);
    release();
  });

  return (
    <Portal mount={document.getElementById("floating")!}>
      <Show when={shown()}>
        {(now) => (
          <div
            ref={setBox}
            data-title-tip
            style={{
              position: position.strategy,
              top: `${position.y ?? 0}px`,
              left: `${position.x ?? 0}px`,
              "z-index": "999",
              "pointer-events": "none",
              "max-width": "min(320px, calc(100vw - 16px))",
              "white-space": "pre-line",
              "overflow-wrap": "anywhere",
            }}
          >
            <TooltipBase>{now().text}</TooltipBase>
          </div>
        )}
      </Show>
    </Portal>
  );
}
