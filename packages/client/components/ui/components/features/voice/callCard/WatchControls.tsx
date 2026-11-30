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
      <span>{user().username ?? props.id}</span>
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
  viewers: number;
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
      <Show when={props.viewers}>
        <span>
          {props.viewers === 1
            ? t`1 person watching`
            : t`${props.viewers} people watching`}
        </span>
      </Show>
    </Prompt>
  );
}

/** How long the buttons stay up after starting to watch, so people find them */
export const STREAM_ACTIONS_INTRO_MS = 10_000;

/**
 * Konkord: choosing the sound and leaving, at the top of a stream being
 * watched. Up while the mouse is on the stream, and at the start. Small,
 * see-through icons with the words in their tooltip.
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
  /** A small stream, among others: fewer words */
  compact?: boolean;
  /** The quality panel is open in their corner: they move to the right */
  aside?: boolean;
  /** The picture hasn't arrived yet: nothing about its sound to say */
  connecting?: boolean;
  onSound: () => void;
  onStop: () => void;
}) {
  const [intro, setIntro] = createSignal(true);
  // Konkord: they show for a moment once the picture is there, not while it
  // connects
  createEffect(() => {
    if (props.connecting) return;
    setIntro(true);
    const timer = setTimeout(() => setIntro(false), STREAM_ACTIONS_INTRO_MS);
    onCleanup(() => clearTimeout(timer));
  });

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

  return (
    <div
      data-stream-actions
      class={actions({
        shown: (intro() && !props.connecting) || props.open,
        // the quality panel sits in this corner: they were drawn over its
        // title
        aside: props.aside,
      })}
    >
      <Show when={!props.connecting}>
        <button
          type="button"
          data-stream-menu-toggle
          aria-expanded={props.open}
          class={action({ active: props.open })}
          onClick={(event) => {
            event.stopPropagation();
            props.onSound();
          }}
          aria-label="Escolher som da transmissão"
          title={soundText()}
        >
          <Symbol size={15} color={silent() ? "#ff8a80" : undefined}>
            {silent() ? "volume_off" : "volume_up"}
          </Symbol>
        </button>
      </Show>
      <button
        type="button"
        class={action({ leave: true })}
        onClick={(event) => {
          event.stopPropagation();
          props.onStop();
        }}
        aria-label="Parar de assistir"
        title="Parar de assistir"
      >
        <Symbol size={15}>close</Symbol>
      </button>
    </div>
  );
}

/**
 * Konkord: eye with how many people watch a stream, on the stream itself
 * (always visible), names in the tooltip
 */
export function ViewerCount(props: { ids: string[] }) {
  const { t } = useLingui();

  return (
    <Show when={props.ids.length}>
      <span
        class={viewerPill}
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

const actions = cva({
  base: {
    gridArea: "1/1",
    alignSelf: "start",
    zIndex: 1,
    display: "flex",
    flexWrap: "wrap",
    gap: "var(--gap-sm)",
    // the corner on the right holds who is watching
    padding: "var(--gap-md) 64px var(--gap-md) var(--gap-md)",
    pointerEvents: "none",
    opacity: 0,
    transition: "opacity .2s ease-out",
    _groupHover: { opacity: 1 },
    _focusWithin: { opacity: 1 },
    // without a mouse nothing would ever bring them up
    "@media (hover: none)": { opacity: 1 },
  },
  variants: {
    shown: {
      true: { opacity: 1 },
    },
    // beside who is watching, on the right
    aside: {
      true: { justifyContent: "flex-end" },
    },
  },
});

const action = cva({
  base: {
    pointerEvents: "auto",
    display: "inline-flex",
    alignItems: "center",
    padding: "4px",
    border: "1px solid #ffffff1a",
    borderRadius: "6px",
    color: "#fff",
    background: "#00000059",
    opacity: 0.75,
    cursor: "pointer",
    transition:
      "background-color .15s ease-out, border-color .15s ease-out, opacity .15s ease-out",
    "&:hover, &:focus-visible": {
      opacity: 1,
      background: "#2b2b2bf2",
      borderColor: "#ffffff80",
    },
  },
  variants: {
    active: {
      true: {
        opacity: 1,
        background: "#2b2b2bf2",
        borderColor: "#ffffff80",
      },
    },
    leave: {
      true: {
        "&:hover": {
          background: "#b3261e",
          borderColor: "#b3261e",
        },
      },
    },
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
