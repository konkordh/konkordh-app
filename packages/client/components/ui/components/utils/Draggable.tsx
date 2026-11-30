import { dndzone } from "solid-dnd-directive";
import {
  Accessor,
  For,
  JSX,
  Setter,
  createEffect,
  createSignal,
  on,
} from "solid-js";

import { css } from "styled-system/css";

import { type ContainerItem, wrapItems } from "./wrapItems";

interface Props<T> {
  type?: string;
  items: Item<T>[];
  disabled?: boolean;
  dragHandles?: boolean;
  children: (item: {
    item: T;
    dragDisabled: Accessor<boolean>;
    setDragDisabled: Setter<boolean>;
  }) => JSX.Element;
  onChange: (ids: string[]) => void;
  minimumDropAreaHeight?: string;
  dropIndicator?: boolean;
}

type Item<T> = { id: string } & T;


interface DragHandleEvent<T> {
  detail: {
    items: ContainerItem<T>[];
  };
  type: "consider" | "finalize";
}

/**
 * Typescript removes dndzone because it thinks that it is not being used.
 * This trick prevents that from happening.
 * https://github.com/solidjs/solid/issues/1005#issuecomment-1134778606
 */
void dndzone;

/**
 * Draggable list container
 */
export function Draggable<T>(props: Props<T>) {
  const wrappers = new Map<string, ContainerItem<T>>();
  const [dragDisabled, setDragDisabled] = createSignal(
    // eslint-disable-next-line solid/reactivity
    props.dragHandles || false,
  );

  // start off with the items we were given; filling this in from the effect
  // below leaves the list empty for a frame, which loses the scroll position
  const [containerItems, setContainerItems] = createSignal<ContainerItem<T>[]>(
    // eslint-disable-next-line solid/reactivity
    wrapItems(props.items, wrappers),
  );

  createEffect(() => setDragDisabled(props.dragHandles || false));

  // force re-render when items change
  // fixes inability to re-order channels after opening category
  const [renderSignal, forceRender] = createSignal(0);

  createEffect(() => {
    setContainerItems(wrapItems(props.items, wrappers));
  });

  createEffect(
    on(containerItems, () => forceRender((revision) => revision + 1)),
  );

  /**
   * Handle DND event from solid-dnd-directive
   * @param e
   */
  function handleDndEvent(e: DragHandleEvent<T>) {
    setDragDisabled(props.dragHandles || false);

    const { items: newContainerItems } = e.detail;
    setContainerItems(newContainerItems);

    if (e.type === "finalize") {
      if (zone) {
        zone.style.minHeight = "";
        zone.style.minWidth = "";
      }

      props.onChange(
        newContainerItems.map((containerItems) => containerItems.id),
      );
    }
  }

  function isDisabled() {
    renderSignal();

    return props.disabled || dragDisabled();
  }

  let zone: HTMLDivElement | undefined;

  // Konkord: the dragged copy stays where it was grabbed, under the mouse
  // (it jumped so its corner sat at the mouse, 37 px right and 15 px down
  // for a channel grabbed by its name)
  function styleDraggedElement(element?: HTMLElement) {
    if (!element || element.dataset.dragged) return;

    element.dataset.dragged = "true";
    element.style.transition = "none";

    if (props.dropIndicator) {
      element
        .querySelectorAll("[data-drop-zone]")
        .forEach((zone) => zone.remove());

      element.style.height = "auto";
    }
  }

  const transformDraggedElement = () => styleDraggedElement;

  return (
    <div
      ref={zone}
      data-drop-zone
      class={props.dropIndicator ? dropIndicatorStyles : undefined}
      use:dndzone={{
        type: props.type,
        items: containerItems,
        dragDisabled: isDisabled,
        flipDurationMs: 0,
        morphDisabled: props.dropIndicator,
        useCursorForDetection: true,
        dropAnimationDisabled: true,
        transformDraggedElement,
        dropTargetStyle: {
          minHeight: props.minimumDropAreaHeight ?? "24px",
          ...(props.dropIndicator
            ? {}
            : {
                outline:
                  "2px solid color-mix(in srgb, 40% var(--md-sys-color-primary), transparent)",
                borderRadius: "4px",
                outlineOffset: "-2px",
              }),
        },
      }}
      // @ts-expect-error missing jsx typing
      on:consider={handleDndEvent}
      on:finalize={handleDndEvent}
    >
      <For each={containerItems()}>
        {(containerItem) =>
          props.children({
            item: containerItem.item,
            dragDisabled,
            setDragDisabled,
          })
        }
      </For>
    </div>
  );
}

const dropIndicatorStyles = css({
  "& > [data-is-dnd-shadow-item-internal]": {
    visibility: "visible !important",
    outline: "2px solid var(--md-sys-color-primary)",
    outlineOffset: "-2px",
    borderRadius: "var(--borderRadius-md)",
    background: "var(--md-sys-color-surface-container-high)",
  },

  "& > [data-is-dnd-shadow-item-internal] > *": {
    opacity: 0.4,
  },
});

export function createDragHandle(
  dragDisabled: Accessor<boolean>,
  setDragDisabled: (value: boolean) => void,
) {
  function startDrag(e: Event) {
    e.preventDefault();
    setDragDisabled(false);
  }

  function endDrag() {
    setDragDisabled(true);
  }

  function handleKeyDown(e: KeyboardEvent) {
    if ((e.key === "Enter" || e.key === " ") && dragDisabled())
      setDragDisabled(false);
  }

  return {
    tabindex: dragDisabled() ? 0 : -1,
    onmouseenter: startDrag,
    ontouchstart: startDrag,
    onmouseleave: endDrag,
    onkeydown: handleKeyDown,
    "aria-label": "drag-handle",
  };
}
