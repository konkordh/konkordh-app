import { createFlipGuard } from "./flipGuard";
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

  function spoke(speakers: Participant[]) {
    const now = Date.now();
    const talking = new Set(speakers.map((speaker) => speaker.identity));
    for (const id of talking) lastSpoke.set(id, now);

    setShown((previous) => {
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
    });
  }

  createEffect(
    on(voice.room, (room) => {
      if (!room) return;
      room.on(RoomEvent.ActiveSpeakersChanged, spoke);
      onCleanup(() => room.off(RoomEvent.ActiveSpeakersChanged, spoke));
    }),
  );

  const hidden = () => Math.max(0, props.members.length - shown().length);

  // Konkord: as big as the row allows, from MEMBER_MIN up to MEMBER_SIZE
  const [width, setWidth] = createSignal(0);
  let row!: HTMLDivElement;
  const useSize = createFlipGuard();
  createResizeObserver(
    () => row,
    ({ width }) => {
      if (useSize({ width, height: 0 })) setWidth(width);
    },
  );
  const size = () => {
    const biggest = props.maxSize ?? MEMBER_SIZE;
    const count = shown().length + (hidden() ? 1 : 0);
    if (!count || !width()) return biggest;
    const fit = Math.floor((width() - (count - 1) * MEMBER_GAP) / count);
    return Math.max(Math.min(MEMBER_MIN, biggest), Math.min(biggest, fit));
  };

  return (
    <Row ref={row} style={{ "--member-size": `${size()}px` }}>
      <For each={shown()}>
        {(id) => (
          <Show when={byId().get(id)} keyed>
            {(participant) => (
              <Member participant={participant} size={size()} />
            )}
          </Show>
        )}
      </For>
      <Show when={hidden()}>
        <div
          class={more()}
          use:floating={{
            tooltip: {
              placement: "top",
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
const MEMBER_GAP = 14;

/**
 * Konkord: one person: picture, ring while talking, deafened or muted mark;
 * right click has the same menu as people in the sidebar (volume, profile,
 * message)
 */
function Member(props: { participant: Participant; size: number }) {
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
        tooltip: { placement: "top", content: user().username },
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
    // room for the talking ring and its glow
    minHeight: "calc(var(--member-size, 88px) + 16px)",
    padding: "8px 0",
    overflow: "hidden",
  },
});

const member = cva({
  base: {
    position: "relative",
    display: "flex",
    flexShrink: 0,
    borderRadius: "50%",
    boxShadow: "0 0 0 3px transparent",
    transition: "box-shadow .1s ease-out, transform .15s ease-out",
  },
  variants: {
    // Konkord: who talks stands out: thicker ring, glow, a bit bigger
    speaking: {
      true: {
        boxShadow: "0 0 0 3px #23a55a, 0 0 16px 2px rgba(35, 165, 90, .55)",
        transform: "scale(1.06)",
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
