import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
import { useIsMuted } from "solid-livekit-components";
import { createFlipGuard } from "./flipGuard";

import { createResizeObserver } from "@solid-primitives/resize-observer";

import { Participant, RoomEvent, Track } from "livekit-client";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import { useUser } from "@revolt/markdown/users";
import { useFastSpeaking, useVoice } from "@revolt/rtc";
import { callGames } from "@revolt/rtc/games/session";
import { Avatar } from "@revolt/ui/components/design/Avatar";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: at most this many people in the row, the others behind "+N"
 */
const MAX_MEMBERS = 12;

/**
 * Konkord: who is in the call while a stream fills the view (people without
 * video have no tile then), lighting up as they talk. With more people than
 * fit, the ones who spoke last are shown; someone hidden who talks takes the
 * place of whoever spoke least recently, so the others don't jump around.
 */
export function CallMembers(props: {
  members: Participant[];
  /** Konkord: biggest picture size (smaller rows, e.g. under a game) */
  maxSize?: number;
  /**
   * Konkord: a column beside a focused stream, top to bottom,
   * whoever spoke last on top
   */
  vertical?: boolean;
  /**
   * Konkord: a row in a band of its own height (under a
   * focused stream): the pictures as big as that height allows, their glow
   * in it too
   */
  fitHeight?: boolean;
}) {
  const voice = useVoice();
  const lastSpoke = new Map<string, number>();
  const [shown, setShown] = createSignal<string[]>([]);

  const byId = createMemo(
    () => new Map(props.members.map((member) => [member.identity, member])),
  );

  // people leaving go, people joining fill free places
  createEffect(() => {
    const present = byId();
    setShown((previous) => {
      const next = previous.filter((id) => present.has(id));
      for (const id of present.keys()) {
        if (next.length >= MAX_MEMBERS) break;
        if (!next.includes(id)) next.push(id);
      }
      return next.length === previous.length &&
        next.every((id, index) => id === previous[index])
        ? previous
        : next;
    });
  });

  /** In a column, whoever spoke last first (never spoke: as they came) */
  const byLastSpoke = (ids: string[]) =>
    props.vertical
      ? [...ids].sort(
          (a, b) => (lastSpoke.get(b) ?? 0) - (lastSpoke.get(a) ?? 0),
        )
      : ids;

  function spoke(speakers: Participant[]) {
    const now = Date.now();
    const talking = new Set(speakers.map((speaker) => speaker.identity));
    for (const id of talking) lastSpoke.set(id, now);

    setShown((previous) => {
      const next = place(previous);
      const sorted = byLastSpoke(next);
      return sorted.every((id, index) => id === previous[index]) &&
        sorted.length === previous.length
        ? previous
        : sorted;
    });

    function place(previous: string[]) {
      let next = previous;
      for (const id of talking) {
        if (!byId().has(id) || next.includes(id)) continue;
        if (next.length < MAX_MEMBERS) {
          next = [...next, id];
          continue;
        }
        // the place of whoever spoke least recently (never someone talking)
        let oldest = -1;
        for (let i = 0; i < next.length; i++) {
          if (talking.has(next[i])) continue;
          if (
            oldest < 0 ||
            (lastSpoke.get(next[i]) ?? 0) < (lastSpoke.get(next[oldest]) ?? 0)
          )
            oldest = i;
        }
        if (oldest < 0) break;
        next = [...next];
        next[oldest] = id;
      }
      return next;
    }
  }

  createEffect(
    on(voice.room, (room) => {
      if (!room) return;
      room.on(RoomEvent.ActiveSpeakersChanged, spoke);
      onCleanup(() => room.off(RoomEvent.ActiveSpeakersChanged, spoke));
    }),
  );

  const hidden = () => Math.max(0, props.members.length - shown().length);

  // Konkord: as big as the row (or the column) allows, from MEMBER_MIN up to
  // MEMBER_SIZE
  const [length, setLength] = createSignal(0);
  let row!: HTMLDivElement;
  const useSize = createFlipGuard();
  createResizeObserver(
    () => row,
    ({ width, height }) => {
      const along = props.vertical ? height : width;
      if (useSize({ width: along, height: 0 })) setLength(along);
    },
  );
  // (the band's height: the row's own grows with the pictures)
  const [band, setBand] = createSignal(0);
  createResizeObserver(
    () => (props.fitHeight ? row.parentElement : undefined),
    ({ height }) => setBand(height),
  );
  const size = () => {
    const biggest = Math.min(
      props.maxSize ?? MEMBER_SIZE,
      props.fitHeight && band() ? band() - 2 * GLOW : Infinity,
    );
    const count = shown().length + (hidden() ? 1 : 0);
    if (!count || !length()) return biggest;
    // the column also keeps room for the talking glow around each
    const room = props.vertical ? 2 * GLOW : 0;
    const fit = Math.floor(
      (length() - (count - 1) * MEMBER_GAP) / count - room,
    );
    return Math.max(Math.min(MEMBER_MIN, biggest), Math.min(biggest, fit));
  };

  return (
    <Row
      ref={row}
      vertical={props.vertical}
      data-call-members={props.vertical ? "beside" : "below"}
      style={{ "--member-size": `${size()}px` }}
    >
      <For each={shown()}>
        {(id) => (
          <Show when={byId().get(id)} keyed>
            {(participant) => (
              <Member
                participant={participant}
                size={size()}
                vertical={props.vertical}
              />
            )}
          </Show>
        )}
      </For>
      <Show when={hidden()}>
        <div
          class={more()}
          use:floating={{
            tooltip: {
              placement: props.vertical ? "left" : "top",
              content: `Mais ${hidden()} na chamada (aparecem quando falam)`,
            },
          }}
        >
          +{hidden()}
        </div>
      </Show>
    </Row>
  );
}

/** Konkord: size of each picture in the row (was 32, then 44: still small) */
const MEMBER_SIZE = 88;
/** Konkord: smallest they get when many people share a narrow row */
const MEMBER_MIN = 44;
/** Konkord (the glow touched the next picture) */
const MEMBER_GAP = 24;
/**
 * Konkord: room the talking glow takes around a picture (a
 * bigger glow was cut off above and below by the row's edge)
 */
const GLOW = 24;

/**
 * Konkord: one person: picture, ring while talking, deafened or muted mark;
 * right click has the same menu as people in the sidebar (volume, profile,
 * message)
 */
function Member(props: {
  participant: Participant;
  size: number;
  vertical?: boolean;
}) {
  const voice = useVoice();
  const user = useUser(props.participant.identity);
  const speaking = useFastSpeaking(props.participant);
  const muted = useIsMuted({
    participant: props.participant,
    source: Track.Source.Microphone,
  });

  return (
    // Konkord: a plain element, the tooltip directive doesn't run on styled ones
    <div
      class={member({ speaking: speaking() })}
      use:floating={{
        tooltip: {
          placement: props.vertical ? "left" : "top",
          content: user().username,
        },
        contextMenu: () => (
          <UserContextMenu user={user().user!} member={user().member} inVoice />
        ),
      }}
    >
      <Avatar
        src={user().avatar}
        fallback={user().username}
        size={props.size}
        interactive={false}
      />
      {/* Konkord: playing a game of the call */}
      <Show when={callGames.playing(props.participant.identity)}>
        <span class={gameMark()}>
          <Symbol size={16}>sports_esports</Symbol>
        </span>
      </Show>
      {/* deafened says more than muted (they can't hear either) */}
      <Show
        when={voice.isDeafened(props.participant.identity)}
        fallback={
          <Show when={muted()}>
            <span class={mutedMark()}>
              <Symbol size={18}>mic_off</Symbol>
            </span>
          </Show>
        }
      >
        <span class={mutedMark()}>
          <Symbol size={18}>headset_off</Symbol>
        </span>
      </Show>
    </div>
  );
}

const Row = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    justifyContent: "center",
    alignItems: "center",
    gap: `${MEMBER_GAP}px`,
    // room for the talking glow
    minHeight: `calc(var(--member-size, 88px) + ${2 * GLOW}px)`,
    padding: `${GLOW}px`,
    overflow: "hidden",
  },
  variants: {
    // Konkord: a column beside a focused stream
    vertical: {
      true: {
        flexDirection: "column",
        justifyContent: "flex-start",
        minHeight: 0,
        minWidth: `calc(var(--member-size, 88px) + ${2 * GLOW}px)`,
        // shares the side with the other videos
        flex: "1 1 0",
        padding: `${GLOW}px`,
      },
    },
  },
});

const member = cva({
  base: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    borderRadius: "50%",
    transition: "transform .15s ease-out",

    // Konkord: who talks stands out: a green glow (no ring: it
    // was taken for the picture's frame), a bit bigger; within GLOW (it was
    // cut off by the row's edge). Only its opacity changes
    // (see AvatarOnly in ParticipantTile)
    isolation: "isolate",
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      zIndex: -1,
      borderRadius: "50%",
      pointerEvents: "none",
      boxShadow:
        "0 0 8px 3px color-mix(in srgb, var(--konkord-speaking, #23a55a) 95%, transparent), 0 0 16px 6px color-mix(in srgb, var(--konkord-speaking, #23a55a) 55%, transparent), 0 0 24px 8px color-mix(in srgb, var(--konkord-speaking, #23a55a) 25%, transparent)",
      opacity: 0,
      willChange: "opacity",
      transition: "opacity .9s steps(12)",
    },
  },
  variants: {
    speaking: {
      true: {
        transform: "scale(1.06)",
        "&::after": { opacity: 1, transition: "opacity .1s ease-out" },
      },
    },
  },
});

const mutedMark = cva({
  base: {
    position: "absolute",
    right: "0",
    bottom: "0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "26px",
    height: "26px",
    borderRadius: "50%",
    color: "#ff6166",
    background: "var(--md-sys-color-surface-container-highest)",
  },
});

const gameMark = cva({
  base: {
    position: "absolute",
    left: "0",
    bottom: "0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "26px",
    height: "26px",
    borderRadius: "50%",
    color: "#fff",
    background: "#7c3aed",
  },
});

const more = cva({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    minWidth: "var(--member-size, 88px)",
    height: "var(--member-size, 88px)",
    padding: "0 6px",
    borderRadius: "var(--borderRadius-full)",
    fontSize: "18px",
    fontWeight: 600,
    color: "var(--md-sys-color-on-surface)",
    background:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent)",
  },
});
