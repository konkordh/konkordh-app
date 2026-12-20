import {
  JSX,
  Match,
  Show,
  Switch,
  createContext,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  useContext,
} from "solid-js";
import { Portal } from "solid-js/web";

import { createResizeObserver } from "@solid-primitives/resize-observer";
import { Channel } from "@stoat/lib";
import { Track } from "livekit-client";
import { styled } from "styled-system/jsx";

import { canFullscreen } from "@revolt/common/lib/browserSupport";
import { allowRotation } from "@revolt/common/lib/share";
import { PeopleGroupContext } from "@revolt/markdown/users";
import { useVoice } from "@revolt/rtc";
import { VoiceLayout } from "@revolt/rtc/state";
import { useState } from "@revolt/state";
import { SlideState } from "@revolt/ui/components/navigation/SlideDrawer";

import { statusPanelShown } from "../statusPanelPresence";

import {
  type Corner,
  clampWidth,
  cornerToward,
  heightOf,
  loadWidth,
  resizeFrom,
  saveWidth,
} from "./miniWindowSize";
import { VoiceCallCardActiveRoom } from "./VoiceCallCardActiveRoom";
import { VoiceCallCardPiP } from "./VoiceCallCardPiP";
import { VoiceCallCardPreview } from "./VoiceCallCardPreview";

type Mode = "floating" | "moving";
type FloatType = "tl" | "tr" | "bl" | "br";

type Info = {
  channel: Channel;
  pos: DOMRect;
  parentRect: DOMRect;
  drawer?: SlideState;
};

const PAD = 16,
  PAD_X = `${PAD}px`,
  PAD_Y = `${PAD + 56}px`;

const callCardContext = createContext<(info?: Info) => void>();

/**
 * Konkord: where the mini call window was left, as a fraction of the window
 * (so it stays in place when the window is resized)
 */
const POSITION_KEY = "konkord:callWindowPosition";

type Position = { x: number; y: number };

function loadPosition(): Position | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null");
    if (
      typeof value?.x === "number" &&
      typeof value?.y === "number" &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y)
    ) {
      return {
        x: Math.min(Math.max(value.x, 0), 1),
        y: Math.min(Math.max(value.y, 0), 1),
      };
    }
  } catch {
    // storage blocked or corrupted: fall back to the default corner
  }
}

function savePosition(position: Position) {
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify(position));
  } catch {
    // not remembered, still works
  }
}

/** Voice call card context */
export function VoiceCallCardContext(props: { children: JSX.Element }) {
  const voice = useVoice();
  const inCall = () => !!voice.channel();

  const [mode, setMode] = createSignal<Mode>();
  const [info, setInfo] = createSignal<Info>();
  // Konkord: the mini window's size (miniWindowSize.ts; --flt-w / --flt-h
  // below) and the corner it is resized by
  const screen = () => ({ width: innerWidth, height: innerHeight });
  const [floatW, setFloatW] = createSignal(loadWidth(screen()));
  const floatH = () => heightOf(floatW());
  const [corner, setCorner] = createSignal<Corner>("bl");

  // Konkord: the mini window only shows while streaming or watching a stream,
  // the call controls live in the sidebar panel otherwise (when it's showing)
  const hasStream = () => {
    if (!voice.room()) return false;
    if (!statusPanelShown()) return true;
    if (voice.screenshare()) return true;
    const watching = voice.watching();
    return voice
      .vidTracks()
      .some(
        (track) =>
          track.source === Track.Source.ScreenShare &&
          watching.has(track.participant.identity),
      );
  };

  let ref: HTMLDivElement | undefined,
    events: AbortController | null,
    pid = 0,
    ofsX = 0,
    ofsY = 0;

  function mouseDown(e: PointerEvent) {
    pid = e.pointerId;
    if (mode() === "floating") {
      const pos = ref!.getBoundingClientRect();
      ofsX = e.clientX - pos.x;
      ofsY = e.clientY - pos.y;
      setMode("moving");
      addEvents();
    }
  }

  function mouseMove(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    e.preventDefault();
    const x = e.clientX - ofsX,
      y = e.clientY - ofsY;
    ref!.style.transform = `translate(${x}px, ${y}px)`;
  }

  function mouseUp(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    const sty = ref!.style;

    // Konkord: stays where it was dropped (kept inside the window)
    sty.transition = "transform .15s ease-out";
    const position = placeAt(e.clientX - ofsX, e.clientY - ofsY);
    savePosition(position);
    //Reset CSS transition on next render pass
    setTimeout(() => (sty.transition = ""), 160);
    resetEvents();
  }

  /**
   * Konkord: move the mini window to a point, clamped to the window
   */
  function placeAt(x: number, y: number): Position {
    const sty = ref!.style,
      maxX = Math.max(PAD, innerWidth - floatW() - PAD),
      maxY = Math.max(PAD, innerHeight - floatH() - PAD),
      cx = Math.min(Math.max(x, PAD), maxX),
      cy = Math.min(Math.max(y, PAD), maxY);

    sty.transform = `translate(${cx}px, ${cy}px)`;
    sty.width = "";
    sty.height = "";
    setMode("floating");
    setCorner(
      cornerToward({ x: cx, y: cy, w: floatW(), h: floatH() }, screen()),
    );
    return { x: cx / innerWidth, y: cy / innerHeight };
  }

  function placeSaved() {
    const saved = loadPosition();
    if (saved) placeAt(saved.x * innerWidth, saved.y * innerHeight);
    else setFloat("tr");
  }

  // Konkord: keep it inside the window when the window shrinks
  const onResize = () => {
    setFloatW((width) => clampWidth(width, screen()));
    if (mode() === "floating") placeSaved();
  };

  /**
   * Konkord: its corner dragged: bigger or smaller, the opposite corner
   * staying put; the size is kept for next time
   */
  function resizeDown(e: PointerEvent) {
    if (mode() !== "floating" || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = ref!.getBoundingClientRect();
    const start = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
    const from = corner();
    const id = e.pointerId;
    const sty = ref!.style;
    sty.transition = "none";
    let last = start;
    const resizing = new AbortController();
    document.addEventListener(
      "pointermove",
      (move) => {
        if (move.pointerId !== id) return;
        move.preventDefault();
        last = resizeFrom(
          start,
          from,
          move.clientX - e.clientX,
          move.clientY - e.clientY,
          screen(),
        );
        setFloatW(last.w);
        sty.transform = `translate(${last.x}px, ${last.y}px)`;
      },
      { passive: false, signal: resizing.signal },
    );
    document.addEventListener(
      "pointerup",
      (up) => {
        if (up.pointerId !== id) return;
        resizing.abort();
        sty.transition = "";
        saveWidth(floatW());
        savePosition(placeAt(last.x, last.y));
      },
      { signal: resizing.signal },
    );
  }
  window.addEventListener("resize", onResize);
  onCleanup(() => window.removeEventListener("resize", onResize));

  function addEvents() {
    if (events) return;
    events = new AbortController();
    const opt = { passive: false, signal: events.signal };
    document.addEventListener("pointermove", mouseMove, opt);
    document.addEventListener("pointerup", mouseUp, opt);
  }

  function resetEvents() {
    events?.abort();
    events = null;
  }

  createEffect(() => {
    const inf = info();
    if (!ref) return;
    const sty = ref.style;
    resetEvents();
    // Konkord: shown again unless the branch below hides it
    sty.display = "";

    //Set mode based on state
    if (voice.layout() === "fullscreen") {
      sty.transform = ``;
      sty.width = `100%`;
      sty.height = "";
      setMode();
    } else if (
      voice.layout() === "expanded" &&
      inf?.parentRect &&
      (!inf.drawer || inf.drawer === SlideState.SHOWN)
    ) {
      sty.transform = `translate(${inf.parentRect.x}px, ${inf.parentRect.y}px)`;
      sty.width = `${inf.parentRect.width}px`;
      sty.height = `${inf.parentRect.height}px`;
      setMode();
    } else if (
      inf?.pos &&
      inf.pos.width < 1 &&
      (!inf.drawer || inf.drawer === SlideState.SHOWN)
    ) {
      // Konkord: the mount is hidden (on a phone the member list took the
      // channel's place): the call hides until it shows again, it was
      // squeezed over the list
      sty.display = "none";
    } else if (inf?.pos && (!inf.drawer || inf.drawer === SlideState.SHOWN)) {
      sty.transform = `translate(${inf.pos.x}px, ${inf.pos.y}px)`;
      sty.width = `${inf.pos.width}px`;
      // Konkord: in the side layout the mount has a height the card should fill
      sty.height =
        voice.layout() === "collapsed"
          ? "56px"
          : inf.pos.height > 1
            ? `${inf.pos.height}px`
            : "";
      setMode();
    } else if (!inCall()) {
      const y = inf?.pos.y ?? ref.getBoundingClientRect().y;
      sty.transform = `translate(${innerWidth + 50}px, ${y}px)`;
      sty.width = "";
      sty.height = "";
      setMode();
    } else if (!mode()) placeSaved();
  });

  const channel = () => info()?.channel;

  function setFloat(float: FloatType) {
    const sty = ref!.style,
      x = float[1] === "l" ? PAD_X : `calc(100vw - var(--flt-w) - ${PAD_X})`,
      y =
        float[0] === "t"
          ? `calc(var(--inset-top) + ${PAD_Y})`
          : `calc(100dvh - var(--inset-bottom) - var(--flt-h) - ${PAD_Y})`;
    sty.transform = `translate(${x}, ${y})`;
    sty.width = "";
    sty.height = "";
    setMode("floating");
    setCorner(
      float[0] === "t"
        ? float[1] === "l"
          ? "br"
          : "bl"
        : float[1] === "l"
          ? "tr"
          : "tl",
    );
  }

  onCleanup(resetEvents);

  onMount(() => {
    document
      .getElementById("floating")
      ?.addEventListener("fullscreenchange", () => {
        if (!document.fullscreenElement) voice.resetLayout();
      });
  });

  // Konkord: full screen the browser refused (only the page's own
  // layout on): Escape leaves it too, as it does the browser's (it stayed
  // until the button, and the small call card never came back)
  const leaveOnEscape = (event: KeyboardEvent) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      voice.layout() === "fullscreen" &&
      !document.fullscreenElement
    )
      voice.resetLayout();
  };
  document.addEventListener("keydown", leaveOnEscape);
  onCleanup(() => document.removeEventListener("keydown", leaveOnEscape));

  // Konkord: the Android app is portrait only; the call in full screen
  // (watching a live) may turn sideways. No-op outside the app
  createEffect(() =>
    allowRotation(voice.layout() === "fullscreen" && inCall()),
  );
  onCleanup(() => allowRotation(false));

  createEffect(() => {
    // Konkord: the iPhone has no full screen for elements (requestFullscreen
    // is missing and threw here); its button is hidden there
    if (!canFullscreen()) return;
    if (voice.layout() === "fullscreen" && inCall()) {
      if (
        !document
          .getElementById("floating")
          ?.isSameNode(document.fullscreenElement)
      ) {
        if (document.fullscreenElement) {
          document.exitFullscreen();
        }
        // iPhone has no element fullscreen, so stick to the CSS layout there
        const floating = document.getElementById("floating");
        if (floating?.requestFullscreen) {
          floating.requestFullscreen().catch(() => {});
        }
      }
    } else if (document.fullscreenElement) {
      document.exitFullscreen();
    }
  });

  // Konkord: the call shows its group's photos and names, whatever page is
  // open (see PeopleGroupContext)
  const peopleGroup = () =>
    inCall() ? voice.channel()?.serverId : channel()?.serverId;

  return (
    <callCardContext.Provider value={setInfo}>
      {props.children}
      <Portal mount={document.getElementById("floating")! as HTMLDivElement}>
        <PeopleGroupContext.Provider value={peopleGroup}>
          <Float
            ref={ref}
            mode={mode()}
            onPointerDown={mouseDown}
            fullscreen={voice.layout() === "fullscreen"}
            style={{
              "--flt-w": `${floatW()}px`,
              "--flt-h": `${floatH()}px`,
            }}
          >
            <Switch>
              <Match when={mode() && inCall() && hasStream()}>
                <VoiceCallCardPiP />
                <Show when={mode() === "floating"}>
                  <ResizeCorner
                    corner={corner()}
                    onPointerDown={resizeDown}
                    aria-hidden="true"
                  />
                </Show>
              </Match>
              {/* Konkord: on a phone the channel stays open behind the list of
                channels, and the whole call squeezed into the small window
                covered the list. With no stream to show nothing goes
                there: the list's call panel has the call */}
              <Match when={channel() && !(mode() && inCall())}>
                <VoiceCallCard
                  channel={channel()!}
                  inCall={inCall()}
                  showCard={voice.showCard(channel()!)}
                  layout={voice.layout()}
                />
              </Match>
            </Switch>
          </Float>
        </PeopleGroupContext.Provider>
      </Portal>
    </callCardContext.Provider>
  );
}

const Float = styled("div", {
  base: {
    // Anchor to the viewport, the transform below does the positioning
    position: "fixed",
    top: 0,
    left: 0,
    zIndex: 10,
    pointerEvents: "none",
    transition: "all .3s cubic-bezier(1, 0, 0, 1)",
    height: "40vh",
    touchAction: "none",
  },
  variants: {
    mode: {
      floating: { cursor: "grab" },
      moving: {
        cursor: "grabbing",
        transition: "none",
      },
    },
    fullscreen: {
      true: {
        zIndex: 90,
        height: "100dvh",
        top: 0,
        // Width is set by floating logic in effect above
        // Konkord: when the browser refuses its full screen only this layout is
        // left: the theme's background here too (styles.css gives it to
        // #floating:fullscreen), the conversation showed through the call
        background:
          "var(--konkord-app-bg, var(--md-sys-color-surface-container-lowest))",
      },
    },
  },
  compoundVariants: [
    {
      mode: ["floating", "moving"],
      css: {
        width: "var(--flt-w, 300px)",
        height: "var(--flt-h, 170px)",
      },
    },
  ],
});

/**
 * Konkord: the corner the mini window is resized by (the one facing the
 * middle of the screen): a small mark that brightens under the pointer
 */
const ResizeCorner = styled("div", {
  base: {
    position: "absolute",
    width: "18px",
    height: "18px",
    zIndex: 3,
    pointerEvents: "all",
    touchAction: "none",
    opacity: 0.45,
    transition: "opacity .15s ease-out",
    "&:hover": { opacity: 1 },
    "&::after": {
      content: '""',
      position: "absolute",
      inset: "4px",
      borderColor: "var(--md-sys-color-on-surface)",
      borderStyle: "solid",
      borderWidth: 0,
    },
  },
  variants: {
    corner: {
      tl: {
        top: 0,
        left: 0,
        cursor: "nwse-resize",
        "&::after": {
          borderTopWidth: "2px",
          borderLeftWidth: "2px",
          borderTopLeftRadius: "6px",
        },
      },
      tr: {
        top: 0,
        right: 0,
        cursor: "nesw-resize",
        "&::after": {
          borderTopWidth: "2px",
          borderRightWidth: "2px",
          borderTopRightRadius: "6px",
        },
      },
      bl: {
        bottom: 0,
        left: 0,
        cursor: "nesw-resize",
        "&::after": {
          borderBottomWidth: "2px",
          borderLeftWidth: "2px",
          borderBottomLeftRadius: "6px",
        },
      },
      br: {
        bottom: 0,
        right: 0,
        cursor: "nwse-resize",
        "&::after": {
          borderBottomWidth: "2px",
          borderRightWidth: "2px",
          borderBottomRightRadius: "6px",
        },
      },
    },
  },
});

/** 'Marker' to send position information for mounting the floating call card */
export function VoiceChannelCallCardMount(props: {
  channel: Channel;
  /**
   * Konkord: fill the parent (side layout) instead of sizing to the call card
   */
  fill?: boolean;
}) {
  const voice = useVoice();
  const state = useState();
  const setInfo = useContext(callCardContext)!;
  let ref: HTMLDivElement | undefined;

  function updateInfo() {
    const vc = voice.channel();
    setInfo(
      !vc || vc.id === props.channel.id
        ? {
            channel: props.channel,
            pos: ref!.getBoundingClientRect(),
            // Konkord: maximize over the whole channel area, not just the call slot
            parentRect: (
              ref!.closest("main") ?? ref!.parentElement!
            ).getBoundingClientRect(),
            drawer: state.appDrawer()?.state,
          }
        : undefined,
    );
  }

  createEffect(updateInfo);

  onMount(() => {
    // Konkord: watch the mount itself (it has a size in the side layout) and the
    // channel area, since the direct parent may be a `display: contents` slot
    const targets = [ref, ref?.closest("main") ?? ref?.parentElement].filter(
      (el): el is HTMLElement => !!el,
    );
    if (!targets.length) return;

    createResizeObserver(targets, updateInfo);
  });
  onCleanup(() => {
    setInfo();
  });

  // Konkord: in another call, the floating card is that call's; this
  // channel's page showed nothing, with no way to switch since a click on a
  // voice channel only opens it. Its own preview ("Trocar para esta chamada")
  const elsewhere = () => {
    const vc = voice.channel();
    return !!vc && vc.id !== props.channel.id && voice.showCard(props.channel);
  };

  return (
    <div
      ref={ref!}
      style={props.fill ? { "flex-grow": 1, "min-height": 0 } : {}}
    >
      <Show when={elsewhere()}>
        <div
          data-switch-call=""
          style={{
            padding: "var(--gap-md)",
            display: "flex",
            "justify-content": "center",
          }}
        >
          <Card active={false}>
            <VoiceCallCardPreview channel={props.channel} />
          </Card>
        </div>
      </Show>
    </div>
  );
}

/**
 * Call card
 */
function VoiceCallCard(props: {
  channel: Channel;
  inCall: boolean;
  showCard: boolean;
  layout: VoiceLayout;
}) {
  return (
    <Show when={props.showCard}>
      <Base layout={props.layout as never}>
        {/* Konkord: in the channel the call sits right on the channel area,
            only the participant tiles are boxes (it was box in box in box) */}
        <Card
          active={props.inCall}
          layout={props.layout}
          style={
            // Konkord: in full screen too, over the theme's background
            props.inCall && (!props.layout || props.layout === "fullscreen")
              ? { background: "transparent" }
              : undefined
          }
        >
          <Show
            when={props.inCall}
            fallback={<VoiceCallCardPreview channel={props.channel} />}
          >
            <VoiceCallCardActiveRoom />
          </Show>
        </Card>
      </Base>
    </Show>
  );
}

const Base = styled("div", {
  base: {
    left: 0,
    top: "var(--gap-md)",
    padding: "var(--gap-md)",

    width: "100%",
    height: "100%",
    position: "absolute",

    zIndex: 2,
    userSelect: "none",
    pointerEvents: "none",

    display: "flex",
    alignItems: "center",
    flexDirection: "column",
    transition: "all var(--transitions-medium)",
  },
  variants: {
    layout: {
      fullscreen: {
        top: 0,
        height: "100%",
        padding: 0,
      },
      expanded: {
        top: 0,
        height: "100%",
        padding: 0,
      },
    },
  },
});

const Card = styled("div", {
  base: {
    pointerEvents: "all",

    maxWidth: "100%",
    transition: "var(--transitions-fast) all",
    transitionTimingFunction: "ease-in-out",

    // Konkord: a lifted dark box with a hairline border
    borderRadius: "12px",
    background: "var(--md-sys-color-surface-container)",
    // the text colour moved here upstream (its preview no longer sets one)
    color: "var(--md-sys-color-on-surface)",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
  variants: {
    active: {
      true: {
        width: "100%",
        height: "100%",
      },
      false: {
        width: "360px",
        // grows with the previews of streams, and stays on the screen
        minHeight: "120px",
        maxHeight: "calc(100dvh - 120px)",
        overflowY: "auto",
        scrollbarWidth: "thin",
        cursor: "pointer",
        transition: "background-color .15s ease-out",
        "&:hover": {
          background: "var(--md-sys-color-surface-container-high)",
        },
      },
    },
    layout: {
      fullscreen: {
        borderRadius: 0,
      },
      expanded: {
        borderRadius: "var(--borderRadius-xl)",
      },
      collapsed: {
        background: "none",
      },
    },
  },
});
