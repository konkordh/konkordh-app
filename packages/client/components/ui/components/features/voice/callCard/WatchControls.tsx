import {
  type JSX,
  createEffect,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import { Avatar, Button } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: display name for a call participant identity (Stoat user id)
 */
function Name(props: { id: string }) {
  const user = useUser(props.id);
  return (
    <Person>
      <Avatar
        size={18}
        src={user().avatar}
        fallback={user().username}
        interactive={false}
      />
      <span data-name>{user().username ?? props.id}</span>
    </Person>
  );
}

/**
 * Konkord: list of people, used in tooltips: a quiet title and the names
 * standing out under it
 */
export function NameList(props: { ids: string[]; title: string }) {
  return (
    <People>
      <PeopleTitle>{props.title}</PeopleTitle>
      <For each={props.ids}>{(id) => <Name id={id} />}</For>
    </People>
  );
}

/**
 * Konkord: shown instead of a stream until the user chooses to watch it
 */
export function WatchPrompt(props: {
  onWatch: () => void;
  /** who watches it already */
  viewers: string[];
  /** Konkord: whose stream it is, name and picture (see StreamerPreview) */
  preview?: JSX.Element;
}) {
  const { t } = useLingui();

  return (
    <Prompt>
      {props.preview}
      <Symbol size={36}>live_tv</Symbol>
      {/* Don't let the click reach the tile (which toggles focus) */}
      <span onClick={(event) => event.stopPropagation()}>
        <Button size="sm" onPress={() => props.onWatch()}>
          {/* Konkord: a phone's tile is narrower than "Watch stream" */}
          <span data-long>{t`Watch stream`}</span>
          <span data-short>{t`Watch`}</span>
        </Button>
      </span>
      {/* Konkord: up to three, by picture and
          name (only the picture on a narrow tile); everyone on hover */}
      <Show when={props.viewers.length}>
        <span
          class={watchers}
          onClick={(event) => event.stopPropagation()}
          use:floating={{
            tooltip: {
              placement: "top",
              content: () => (
                <NameList ids={props.viewers} title={t`Watching`} />
              ),
              aria: t`${props.viewers.length} watching`,
            },
          }}
        >
          <Symbol size={16}>visibility</Symbol>
          <For each={props.viewers.slice(0, SHOWN_VIEWERS)}>
            {(id) => <Name id={id} />}
          </For>
          <Show when={props.viewers.length > SHOWN_VIEWERS}>
            <span>+{props.viewers.length - SHOWN_VIEWERS}</span>
          </Show>
        </span>
      </Show>
    </Prompt>
  );
}

/** Viewers named on a stream not watched yet; the rest as "+N" */
const SHOWN_VIEWERS = 3;

/** How long the bar stays up after starting to watch, so people find it */
export const STREAM_ACTIONS_INTRO_MS = 10_000;

/** Konkord: the one-time pointer to the stream's sound (see StreamActions) */
const SOUND_HINT_KEY = "konkord:stream-sound-hint";
const SOUND_HINT_MS = 12_000;

/**
 * Konkord (the sound
 * choice unknown): everything about a stream being watched in one bar along
 * its bottom, over a dark fade that keeps it readable on a bright game, as
 * video players do. Left: whose stream and who watches; right: the sound
 * (named, with its programs), reload, stats, and leaving. Up at the start,
 * while the mouse is on the stream and while a panel is open. The first
 * time ever, a note points at the sound.
 */
export function StreamActions(props: {
  /** Programs sent apart by the streamer */
  apps: number;
  /** Of those, how many we turned off */
  appsOff: number;
  /** All of the stream's sound is off */
  muted: boolean;
  /** The sound panel is open */
  open: boolean;
  /** A small stream, among others: icons only */
  compact?: boolean;
  /** The picture hasn't arrived yet: nothing about its sound to say */
  connecting?: boolean;
  /** Whose stream */
  name?: string;
  /** Who watches (the eye with their count) */
  viewers?: string[];
  /** The stats panel is open */
  stats?: boolean;
  onSound: () => void;
  onStop: () => void;
  onReload?: () => void;
  onStats?: () => void;
}) {
  const [intro, setIntro] = createSignal(true);
  // Konkord: up for a moment once the picture is there, not while it connects
  createEffect(() => {
    if (props.connecting) return;
    setIntro(true);
    const timer = setTimeout(() => setIntro(false), STREAM_ACTIONS_INTRO_MS);
    onCleanup(() => clearTimeout(timer));
  });

  const [hint, setHint] = createSignal(false);
  createEffect(() => {
    if (props.connecting || seenHint()) return;
    setHint(true);
    const timer = setTimeout(() => dropHint(), SOUND_HINT_MS);
    onCleanup(() => clearTimeout(timer));
  });
  function dropHint() {
    setHint(false);
    try {
      localStorage.setItem(SOUND_HINT_KEY, "1");
    } catch {
      // (no storage: shown again next time)
    }
  }

  const silent = () =>
    props.muted || (props.apps > 0 && props.appsOff >= props.apps);
  const soundText = () => {
    if (!props.apps) return "Som da transmissão";
    if (props.appsOff)
      return `Escolher som (${props.apps - props.appsOff} de ${props.apps} ligados)`;
    return props.apps === 1
      ? "Escolher som (1 programa)"
      : `Escolher som (${props.apps} programas)`;
  };
  /** what the sound button says next to its word (the programs on) */
  const soundCount = () =>
    props.apps > 1
      ? props.appsOff
        ? `${props.apps - props.appsOff}/${props.apps}`
        : `${props.apps}`
      : "";

  return (
    <div
      data-stream-actions
      class={bar({
        shown:
          (intro() && !props.connecting) ||
          props.open ||
          !!props.stats ||
          hint(),
      })}
    >
      <div class={who}>
        <Show when={props.name}>
          <span class={streamer}>
            <Symbol size={15}>desktop_windows</Symbol>
            <span class={streamerName}>{props.name}</span>
          </span>
        </Show>
        <ViewerCount ids={props.viewers ?? []} inline />
      </div>
      <div class={tools}>
        <Show when={!props.connecting}>
          <span class={soundSpot}>
            <button
              type="button"
              data-stream-menu-toggle
              aria-expanded={props.open}
              class={tool({ active: props.open, worded: !props.compact })}
              onClick={(event) => {
                event.stopPropagation();
                if (hint()) dropHint();
                props.onSound();
              }}
              aria-label="Escolher som da transmissão"
              title={soundText()}
            >
              <Symbol size={18} color={silent() ? "#ff8a80" : undefined}>
                {silent() ? "volume_off" : "volume_up"}
              </Symbol>
              <Show when={!props.compact}>
                <span>Som</span>
                <Show when={soundCount()}>
                  <span class={count}>{soundCount()}</span>
                </Show>
              </Show>
            </button>
            <Show when={hint()}>
              <span class={soundHint} role="status">
                Escolha aqui o volume da live e quais sons ouvir
              </span>
            </Show>
          </span>
          <Show when={props.onReload}>
            <button
              type="button"
              class={tool()}
              onClick={(event) => {
                event.stopPropagation();
                props.onReload?.();
              }}
              aria-label="Recarregar transmissão"
              title="Recarregar transmissão (se travou)"
            >
              <Symbol size={18}>refresh</Symbol>
            </button>
          </Show>
          <Show when={props.onStats}>
            <button
              type="button"
              class={tool({ active: props.stats })}
              aria-pressed={!!props.stats}
              onClick={(event) => {
                event.stopPropagation();
                props.onStats?.();
              }}
              aria-label="Informações da transmissão"
              title="Informações da transmissão"
            >
              <Symbol size={18} fill={props.stats}>
                info
              </Symbol>
            </button>
          </Show>
          <span class={divider} aria-hidden="true" />
        </Show>
        <button
          type="button"
          class={tool({ leave: true, worded: !props.compact })}
          onClick={(event) => {
            event.stopPropagation();
            props.onStop();
          }}
          aria-label="Parar de assistir"
          title="Parar de assistir"
        >
          <Symbol size={18}>close</Symbol>
          <Show when={!props.compact}>
            <span>Parar</span>
          </Show>
        </button>
      </div>
    </div>
  );
}

function seenHint() {
  try {
    return localStorage.getItem(SOUND_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Konkord: eye with how many people watch a stream, on the stream itself
 * (always visible), names in the tooltip
 */
export function ViewerCount(props: {
  ids: string[];
  /** Konkord: in the stream's bar, not in a corner of its own */
  inline?: boolean;
}) {
  const { t } = useLingui();

  return (
    <Show when={props.ids.length}>
      <span
        class={props.inline ? viewerInline : viewerPill}
        onClick={(event) => event.stopPropagation()}
        use:floating={{
          tooltip: {
            placement: "top",
            content: () => <NameList ids={props.ids} title={t`Watching`} />,
            aria: t`${props.ids.length} watching`,
          },
        }}
      >
        <Symbol size={16}>visibility</Symbol>
        {props.ids.length}
      </span>
    </Show>
  );
}

// a class on a plain span: the tooltip directive doesn't run on styled components
const watchers = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  maxWidth: "100%",
  minWidth: 0,
  overflow: "hidden",
  fontSize: "13px",
  fontWeight: 600,
  cursor: "default",
  "& > div": { minWidth: 0, gap: "5px", fontSize: "13px" },
  "& [data-name]": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: "110px",
  },
  // (a narrow tile: the pictures only)
  "@container (max-width: 360px)": {
    gap: "4px",
    "& [data-name]": { display: "none" },
  },
});

const Prompt = styled("div", {
  base: {
    gridArea: "1/1",
    zIndex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "var(--gap-md)",
    background: "#000a",
    color: "#fff",
    fontSize: "13px",
    // Konkord: holds the stream's picture behind it, without growing
    position: "relative",
    overflow: "hidden",
    minWidth: 0,
    padding: "var(--gap-md)",
    // Konkord: the button never wraps (it was cut in the small call on a phone)
    "& button, & mdui-button": { whiteSpace: "nowrap", maxWidth: "100%" },
    // Konkord (name above and "1 pessoa assistindo" below cut
    // in a short tile): its own height decides, the big icon goes first
    containerType: "size",
    "@container (max-height: 210px)": {
      "& > .material-symbols-outlined": { display: "none !important" },
    },
    "& [data-short]": { display: "none" },
    // Konkord: phone, small call tile: no room for the big icon (the name and
    // picture above already say it's a stream)
    "@media (max-width: 600px)": {
      gap: "var(--gap-sm)",
      // (!important: Symbol puts display: block on the element itself)
      "& > .material-symbols-outlined": { display: "none !important" },
      "& [data-long]": { display: "none" },
      "& [data-short]": { display: "inline" },
    },
  },
});

// a class on a plain span: the tooltip directive doesn't run on styled components
const viewerPill = css({
  gridArea: "1/1",
  alignSelf: "start",
  justifySelf: "end",
  zIndex: 1,
  margin: "var(--gap-md)",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: "2px 6px",
  borderRadius: "6px",
  fontSize: "12px",
  fontWeight: 600,
  color: "#fff",
  background: "#00000066",
  opacity: 0.8,
  cursor: "default",
  transition: "opacity .15s ease-out",
  "&:hover": { opacity: 1 },
});

/** Konkord: the eye in the stream's bar */
const viewerInline = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
  fontSize: "12px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: "#ffffffd9",
  cursor: "default",
});

const bar = cva({
  base: {
    gridArea: "1/1",
    alignSelf: "end",
    zIndex: 2,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    minWidth: 0,
    // the fade starts well above the buttons: readable on any picture
    padding: "28px 10px calc(8px + var(--konkord-over-controls, 0px)) 12px",
    background:
      "linear-gradient(to top, rgba(6, 6, 14, 0.82) 0%, rgba(6, 6, 14, 0.55) 55%, rgba(6, 6, 14, 0) 100%)",
    borderBottomRadius: "inherit",
    color: "#fff",
    pointerEvents: "none",
    opacity: 0,
    transition: "opacity .2s cubic-bezier(0.16, 1, 0.3, 1)",
    _groupHover: { opacity: 1 },
    _focusWithin: { opacity: 1 },
    // without a mouse nothing would ever bring it up
    "@media (hover: none)": { opacity: 1 },
    "& button, & [data-tooltip], & span[class]": { pointerEvents: "auto" },
  },
  variants: {
    shown: {
      true: { opacity: 1 },
    },
  },
});

const who = css({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  minWidth: 0,
});

const streamer = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
  fontSize: "13px",
  fontWeight: 600,
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.6)",
});

const streamerName = css({
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

const tools = css({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
});

const tool = cva({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    minWidth: "32px",
    height: "32px",
    padding: "0 7px",
    border: "none",
    borderRadius: "8px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#fff",
    background: "transparent",
    cursor: "pointer",
    transition:
      "background-color .15s cubic-bezier(0.16, 1, 0.3, 1), color .15s cubic-bezier(0.16, 1, 0.3, 1)",
    "&:hover": { background: "rgba(255, 255, 255, 0.16)" },
    "&:focus-visible": {
      outline: "2px solid var(--md-sys-color-primary)",
      outlineOffset: "1px",
    },
  },
  variants: {
    active: {
      true: { background: "rgba(255, 255, 255, 0.22)" },
    },
    // the sound, named: the one choice people didn't find
    worded: {
      true: { padding: "0 10px 0 8px" },
    },
    leave: {
      true: {
        "&:hover": { background: "#b3261e" },
      },
    },
  },
  compoundVariants: [
    {
      worded: true,
      leave: false,
      css: {
        background: "rgba(255, 255, 255, 0.16)",
        boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.22)",
        "&:hover": { background: "rgba(255, 255, 255, 0.26)" },
      },
    },
  ],
});

const count = css({
  minWidth: "18px",
  padding: "0 5px",
  borderRadius: "9px",
  fontSize: "11px",
  lineHeight: "18px",
  fontVariantNumeric: "tabular-nums",
  color: "#0b0b14",
  background: "#fff",
});

const divider = css({
  width: "1px",
  height: "18px",
  margin: "0 4px",
  background: "rgba(255, 255, 255, 0.24)",
});

const soundSpot = css({ position: "relative", display: "inline-flex" });

/**
 * the first-time note over the sound button, its tail pointing down at it
 * (centred: held by its right side, it was cut by the tile on a phone)
 */
const soundHint = css({
  position: "absolute",
  left: "50%",
  translate: "-50% 0",
  bottom: "calc(100% + 10px)",
  width: "max-content",
  maxWidth: "180px",
  padding: "8px 10px",
  borderRadius: "8px",
  fontSize: "12px",
  fontWeight: 600,
  lineHeight: 1.35,
  color: "#0b0b14",
  background: "#fff",
  boxShadow: "0 6px 18px rgba(0, 0, 0, 0.35)",
  pointerEvents: "none",
  animation: "konkordHintIn .35s cubic-bezier(0.16, 1, 0.3, 1)",
  _motionReduce: { animation: "none" },
  "&::after": {
    content: '""',
    position: "absolute",
    left: "calc(50% - 6px)",
    top: "100%",
    borderWidth: "6px 6px 0",
    borderStyle: "solid",
    borderColor: "#fff transparent transparent",
  },
});

const People = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    minWidth: "120px",
  },
});

const PeopleTitle = styled("div", {
  base: {
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "#ffffffa0",
  },
});

const Person = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "14px",
    fontWeight: 600,
    color: "#fff",
  },
});
