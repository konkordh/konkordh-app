import { useFloating } from "solid-floating-ui";
import {
  Accessor,
  JSX,
  Match,
  Setter,
  Show,
  Switch,
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import { Portal } from "solid-js/web";
import { Motion, Presence } from "solid-motionone";

import { flip, offset, shift } from "@floating-ui/dom";
import { Trans } from "@lingui/solid/macro";
import type { Channel } from "@stoat/lib";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { onEscape } from "@revolt/modal";
import { Button } from "@revolt/ui/components/design";
import { Row } from "@revolt/ui/components/layout";

import { EmojiPicker } from "./EmojiPicker";
import { GifPicker } from "./GifPicker";

export type MediaPickerProps = {
  ref: Setter<HTMLElement | undefined>;
  onClickGif: (_: unknown, ref?: HTMLDivElement) => void;
  onClickEmoji: (_: unknown, ref?: HTMLDivElement) => void;
};

interface Props {
  /**
   * User card trigger area
   * @param trigProps Props that need to be applied to the trigger area
   */
  children: (trigProps: MediaPickerProps) => JSX.Element;

  /**
   * Send a message
   */
  onMessage: (content: string) => void;

  /**
   * Text replacement
   */
  onTextReplacement: (node: string) => void;

  /**
   * Channel to pick emoji for
   */
  channel?: Channel;
}

/**
 * Konkord: server emojis ("Figurinhas") and the standard ones have their own
 * tabs, so the standard list isn't under every server
 */
type Tab = "gif" | "custom" | "emoji";

/** Konkord: where the emoji tab used last is kept (this browser) */
const EMOJI_TAB_KEY = "konkord:emojiTab";

/**
 * Konkord: the emoji button opens the emoji tab used last, Emoji at first
 * (Stickers is empty for most people); kept across sessions
 */
const [lastEmojiTab, setLastEmojiTabSignal] = createSignal<"custom" | "emoji">(
  (() => {
    try {
      return localStorage.getItem(EMOJI_TAB_KEY) === "custom"
        ? "custom"
        : "emoji";
    } catch {
      return "emoji";
    }
  })(),
);

function setLastEmojiTab(tab: "custom" | "emoji") {
  setLastEmojiTabSignal(tab);
  try {
    localStorage.setItem(EMOJI_TAB_KEY, tab);
  } catch {
    // private window / storage blocked: remembered until the app closes
  }
}

/** Konkord: closes the picker open now (the Android back button) */
let closeOpenPicker: (() => void) | undefined;

/** Konkord: a media picker (GIFs, stickers, emoji) is open */
export const mediaPickerOpen = () => !!closeOpenPicker;

/** Konkord: close the open media picker, if any */
export const closeMediaPicker = () => closeOpenPicker?.();

export const CompositionMediaPickerContext = createContext(
  null as unknown as Pick<Props, "onMessage" | "onTextReplacement">,
);

export function CompositionMediaPicker(props: Props) {
  const [anchor, setAnchor] = createSignal<HTMLElement>();
  const [show, setShow] = createSignal<Tab>();
  let altRef: HTMLDivElement | undefined;

  // Konkord: while open, Esc and the Android back button (closeMediaPicker)
  // close it
  createEffect(() => {
    if (!show()) return;
    const close = () => setShow(undefined);
    closeOpenPicker = close;
    onEscape(close);
    onCleanup(() => {
      if (closeOpenPicker === close) closeOpenPicker = undefined;
    });
  });

  return (
    <CompositionMediaPickerContext.Provider
      value={{
        ...props,
        // close the picker once a GIF is sent
        // (technically any message, but what else are you gonna be sending out the gif picker)
        onMessage: (content) => {
          props.onMessage(content);
          setShow(undefined);
        },
      }}
    >
      {props.children({
        ref: setAnchor,
        onClickGif: (_, ref) => {
          altRef = ref;
          setShow((current) => (current === "gif" ? undefined : "gif"));
        },
        onClickEmoji: (_, ref) => {
          altRef = ref;
          setShow((current) =>
            current === "custom" || current === "emoji"
              ? undefined
              : lastEmojiTab(),
          );
        },
      })}
      <Presence>
        <Show when={show()}>
          <Portal mount={document.getElementById("floating")!}>
            <Motion
              data-tab-scope
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, easing: [0.87, 0, 0.13, 1] }}
            >
              <Picker
                channel={props.channel}
                anchor={() => altRef || anchor()}
                show={show}
                setShow={setShow}
                onMessage={props.onMessage}
                onTextReplacement={props.onTextReplacement}
              />
            </Motion>
          </Portal>
        </Show>
      </Presence>
    </CompositionMediaPickerContext.Provider>
  );
}

function Picker(
  props: Pick<Props, "onMessage" | "onTextReplacement" | "channel"> & {
    anchor: Accessor<HTMLElement | undefined>;
    show: Accessor<Tab | undefined>;
    setShow: Setter<Tab | undefined>;
  },
) {
  const device = useDevice();

  /** no GIFs where the person can't send embeds (a GIF is one) */
  const canGif = () =>
    !props.channel || props.channel.havePermission("SendEmbeds");

  const [floating, setFloating] = createSignal<HTMLDivElement>();
  const [fixed, setFixed] = createSignal(device.layout() === "phone");

  const position = useFloating(() => props.anchor(), floating, {
    placement: "top-end",
    middleware: [offset(5), flip(), shift()],
  });

  function onMouseDown(e: MouseEvent) {
    if (!floating()?.contains(e.target as Node)) props.setShow();
  }
  function onResize() {
    const el = floating();
    if (!el) return;

    //Phone layout (e.g. after rotating back to portrait) => pin to bottom
    if (device.layout() === "phone") {
      setFixed(true);
      return;
    }

    const rect = el.getBoundingClientRect();

    //Prevent overflow off-screen
    if (rect.right > innerWidth || rect.bottom > innerHeight) setFixed(true);
  }
  onMount(() => {
    (document.activeElement as HTMLElement)?.blur(); //Hide keyboard
    addEventListener("mousedown", onMouseDown);
    addEventListener("resize", onResize);
    setTimeout(onResize, 1);
  });
  onCleanup(() => {
    removeEventListener("mousedown", onMouseDown);
    removeEventListener("resize", onResize);
  });

  return (
    <Base
      ref={setFloating}
      style={
        fixed()
          ? device.layout() === "phone"
            ? // Konkord: on a phone, clear of both edges (it touched the
              // right one and lost its corner and the last emoji column)
              {
                position: "absolute",
                bottom: 0,
                right: "calc(var(--inset-right) + var(--gap-md))",
                "max-width":
                  "calc(100% - var(--inset-left) - var(--inset-right) - 2 * var(--gap-md))",
              }
            : { position: "absolute", bottom: 0, right: 0 }
          : {
              position: position.strategy,
              top: `${position.y ?? 0}px`,
              left: `${position.x ?? 0}px`,
            }
      }
    >
      <Container>
        <Row gap="xs" justify class="CompositionButton">
          <Show when={canGif()}>
            <Button
              groupActive={props.show() === "gif"}
              onPress={() => props.setShow("gif")}
              group="connected-start"
            >
              <Trans>GIFs</Trans>
            </Button>
          </Show>
          <Button
            groupActive={props.show() === "custom"}
            onPress={() => {
              setLastEmojiTab("custom");
              props.setShow("custom");
            }}
            group={canGif() ? "connected" : "connected-start"}
          >
            <Trans>Stickers</Trans>
          </Button>
          <Button
            groupActive={props.show() === "emoji"}
            onPress={() => {
              setLastEmojiTab("emoji");
              props.setShow("emoji");
            }}
            group="connected-end"
          >
            <Trans>Emoji</Trans>
          </Button>
        </Row>

        <Switch
          fallback={
            <span>
              <Trans>Not available yet.</Trans>
            </span>
          }
        >
          <Match when={props.show() === "gif"}>
            <GifPicker />
          </Match>
          <Match when={props.show() === "custom"}>
            <EmojiPicker kind="custom" channel={props.channel} />
          </Match>
          <Match when={props.show() === "emoji"}>
            <EmojiPicker kind="unicode" />
          </Match>
        </Switch>
      </Container>
    </Base>
  );
}

/**
 * Base element
 */
const Base = styled("div", {
  base: {
    width: "400px",
    height: "440px",
    maxWidth: "100%",
    maxHeight: "calc(100% - max(env(keyboard-inset-height), 72px))",
    marginBottom: "env(keyboard-inset-height)",
  },
});

/**
 * Container element for the picker
 */
const Container = styled("div", {
  base: {
    width: "100%",
    height: "100%",

    userSelect: "none",

    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",

    alignItems: "stretch",

    overflow: "hidden",
    padding: "var(--gap-md) 0",

    borderRadius: "var(--borderRadius-lg)",
    color: "var(--md-sys-color-on-surface)",
    fill: "var(--md-sys-color-on-surface)",
    boxShadow: "0 0 3px var(--md-sys-color-shadow)",
    background: "var(--md-sys-color-surface-container)",
  },
});

/**
 * Styles for the content container
 */
export const compositionContent = cva({
  base: {
    flexGrow: 1,
    minHeight: 0,
  },
});
