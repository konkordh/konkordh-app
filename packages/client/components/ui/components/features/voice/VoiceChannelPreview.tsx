import {
  createContext,
  createMemo,
  createSignal,
  For,
  JSX,
  Show,
  splitProps,
  useContext,
} from "solid-js";
import {
  TrackLoop,
  useEnsureParticipant,
  useIsMuted,
  useTracks,
} from "solid-livekit-components";

import { useLingui } from "@lingui/solid/macro";
import { Channel, VoiceParticipant } from "@stoat/lib";
import { Track } from "livekit-client";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import { useClient } from "@revolt/client";
import { useDevice } from "@revolt/common";
import { useUser } from "@revolt/markdown/users";
import {
  InRoom,
  konkordVoice,
  useFastSpeaking,
  useKonkordRoom,
  useVoice,
} from "@revolt/rtc";
import { cosmeticsOf } from "@revolt/rtc/cosmetics";
import { mayMove, pressMember } from "@revolt/rtc/memberMove";
import { isPerson } from "@revolt/rtc/robots";

import { Avatar, Ripple, typography } from "../../design";
import { Row } from "../../layout";
import { Symbol } from "../../utils/Symbol";
import { Nameplate, nameplateHost } from "../profiles/Nameplate";
import { StyledName } from "../profiles/NameStyle";
import { PERSON_AVATAR, useProfileHover } from "../profiles/ProfileHoverCard";

import { NameList } from "./callCard/WatchControls";
import { VoiceStatefulUserIcons } from "./VoiceStatefulUserIcons";

/**
 * Konkord: who streams and who watches each stream, for the TV mark next to
 * streamers (the viewers show in its tooltip)
 */
type StreamMarks = {
  /** streamers in list order */
  streamers: () => string[];
  /** people watching the given streamer */
  viewers: (streamerId: string) => string[];
};

const StreamMarksContext = createContext<StreamMarks>();

/**
 * Konkord: the channel whose call is listed, for dragging people out of it
 * to another call (rtc/memberMove.ts)
 */
const PreviewChannelContext = createContext<Channel>();

function StreamMarksProvider(props: StreamMarks & { children: JSX.Element }) {
  return (
    <StreamMarksContext.Provider
      value={{ streamers: props.streamers, viewers: props.viewers }}
    >
      {props.children}
    </StreamMarksContext.Provider>
  );
}

/**
 * Render a preview of users (or the active participants) for a given channel
 *
 * Designed for the server sidebar to be below channels
 */
export function VoiceChannelPreview(props: { channel: Channel }) {
  // Konkord: keep the preview warm while in the call so it doesn't blink when leaving
  useKonkordRoom(() => props.channel);

  return (
    <PreviewChannelContext.Provider value={props.channel}>
      <InRoom
        channelId={props.channel.id}
        fallback={<VariantPreview channel={props.channel} />}
      >
        <VariantLive channel={props.channel} />
      </InRoom>
    </PreviewChannelContext.Provider>
  );
}

/**
 * Use API as the source of truth
 */
function VariantLive(props: { channel: Channel }) {
  const voice = useVoice();
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );

  // Konkord: whoever has been in the call the longest first (a rejoin goes last)
  // (someone we just moved elsewhere shows there already: konkordVoice
  // #expectMove)
  const byJoinTime = createMemo(() =>
    tracks()
      .filter(
        (track) =>
          !konkordVoice.movingAway(
            props.channel.id,
            track.participant.identity,
          ),
      )
      .sort(
        (a, b) =>
          joinTime(a.participant.joinedAt?.getTime()) -
          joinTime(b.participant.joinedAt?.getTime()),
      ),
  );

  // Konkord: people in the same channel but on the other voice server
  const room = useKonkordRoom(() => props.channel);
  const live = createMemo(
    () => new Set(tracks().map((track) => track.participant.identity)),
  );
  const stoatSide = () =>
    voice.provider() === "konkord"
      ? [...props.channel.voiceParticipants.values()].filter(
          (p) =>
            !live().has(p.userId) &&
            isPerson(p.userId) &&
            !konkordVoice.inOurCalls(p.userId),
        )
      : [];
  // (someone we moved here, before their app arrives)
  const arriving = () =>
    konkordVoice.movingInto(props.channel.id).filter((p) => !live().has(p.id));
  const konkordSide = () =>
    voice.provider() === "stoat"
      ? sortByJoinTime(room()?.participants ?? []).filter(
          (p) => !live().has(p.id),
        )
      : [];

  // Konkord: streams in this call, in the order people are listed
  const streams = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: false },
  );
  const streamers = () => {
    const live = new Set(streams().map((track) => track.participant.identity));
    return tracks()
      .map((track) => track.participant.identity)
      .filter((id) => live.has(id));
  };

  return (
    <StreamMarksProvider
      streamers={streamers}
      viewers={(id) => voice.viewersOf(id)}
    >
      <Base>
        <TrackLoop tracks={byJoinTime}>{() => <ParticipantLive />}</TrackLoop>
        <For each={arriving()}>
          {(participant) => (
            <CommonUser
              userId={participant.id}
              speaking={false}
              muted={participant.muted}
              deafened={participant.deafened ?? false}
              camera={participant.camera}
              screenshare={participant.streaming}
              server="konkord"
            />
          )}
        </For>
        <For each={stoatSide()}>
          {(participant) => (
            <ParticipantPreview participant={participant} elsewhere />
          )}
        </For>
        <For each={konkordSide()}>
          {(participant) => (
            <CommonUser
              userId={participant.id}
              speaking={false}
              muted={participant.muted}
              deafened={participant.deafened ?? false}
              camera={participant.camera}
              screenshare={participant.streaming}
              elsewhere
              server="konkord"
            />
          )}
        </For>
      </Base>
    </StreamMarksProvider>
  );
}

/**
 * Use LiveKit as the source of truth
 */
function VariantPreview(props: { channel: Channel }) {
  return (
    <Show
      when={!konkordVoice.enabled(props.channel.serverId)}
      fallback={<VariantKonkord channel={props.channel} />}
    >
      <VariantStoat channel={props.channel} />
    </Show>
  );
}

/**
 * Konkord: calls on our voice server, Stoat doesn't know who is in them
 */
function VariantKonkord(props: { channel: Channel }) {
  const room = useKonkordRoom(() => props.channel);
  const participants = createMemo(() =>
    sortByJoinTime(room()?.participants ?? []),
  );

  // Konkord: someone who joined through Stoat (or whose call fell back to it)
  // is in a separate call; list them too, marked
  const stoatSide = () => {
    const ours = new Set(participants().map((p) => p.id));
    // (and not someone on their way between our calls: inOurCalls)
    return [...props.channel.voiceParticipants.values()].filter(
      (p) =>
        !ours.has(p.userId) &&
        isPerson(p.userId) &&
        !konkordVoice.inOurCalls(p.userId),
    );
  };

  return (
    <Show when={participants().length || stoatSide().length}>
      <StreamMarksProvider
        streamers={() =>
          participants()
            .filter((p) => p.streaming)
            .map((p) => p.id)
        }
        viewers={(id) =>
          participants()
            .filter((p) => p.watching?.includes(id))
            .map((p) => p.id)
        }
      >
        <Base>
          <For each={participants()}>
            {(participant) => (
              <CommonUser
                userId={participant.id}
                joinedAt={participant.joinedAt}
                speaking={false}
                muted={participant.muted}
                deafened={participant.deafened ?? false}
                camera={participant.camera}
                screenshare={participant.streaming}
                server="konkord"
              />
            )}
          </For>
          <For each={stoatSide()}>
            {(participant) => (
              <ParticipantPreview participant={participant} elsewhere />
            )}
          </For>
        </Base>
      </StreamMarksProvider>
    </Show>
  );
}

function VariantStoat(props: { channel: Channel }) {
  return (
    <Show
      when={[...props.channel.voiceParticipants.values()].some((p) =>
        isPerson(p.userId),
      )}
    >
      <Base>
        <For
          each={[...props.channel.voiceParticipants.values()].filter((p) =>
            isPerson(p.userId),
          )}
        >
          {(participant) => <ParticipantPreview participant={participant} />}
        </For>
      </Base>
    </Show>
  );
}

/**
 * Live variant of participant
 */
function ParticipantLive() {
  const participant = useEnsureParticipant();
  const voice = useVoice();

  const isMuted = useIsMuted({
    participant,
    source: Track.Source.Microphone,
  });

  const isSpeaking = useFastSpeaking(participant);

  return (
    <CommonUser
      userId={participant.identity}
      joinedAt={participant.joinedAt?.getTime()}
      speaking={isSpeaking()}
      muted={isMuted()}
      deafened={voice.isDeafened(participant.identity)}
      camera={false}
      screenshare={false}
      isLive
      server={voice.provider() === "konkord" ? "konkord" : "stoat"}
    />
  );
}

/**
 * Preview variant of participant
 */
function ParticipantPreview(props: {
  participant: VoiceParticipant;
  elsewhere?: boolean;
}) {
  return (
    <CommonUser
      elsewhere={props.elsewhere}
      userId={props.participant.userId}
      speaking={false}
      muted={!props.participant.isPublishing()}
      deafened={!props.participant.isReceiving()}
      camera={props.participant.isCamera()}
      screenshare={props.participant.isScreensharing()}
      server="stoat"
    />
  );
}

/**
 * Component used for both variants
 */
function CommonUser(props: {
  userId: string;
  speaking: boolean;
  muted: boolean;
  deafened: boolean;
  camera: boolean;
  screenshare: boolean;
  isLive?: boolean;
  /** Konkord: in this channel but on the other voice server (separate call) */
  elsewhere?: boolean;
  /** Konkord: when they joined the call (ms), shown as time in the call */
  joinedAt?: number;
  /** Konkord: which voice server their call is on (to move them) */
  server?: "konkord" | "stoat";
}) {
  const { t } = useLingui();
  const [iconProps, rest] = splitProps(props, [
    "muted",
    "deafened",
    "camera",
    "screenshare",
  ]);

  const user = useUser(() => rest.userId);
  // Konkord: the person's card right of the channel list while the mouse is
  // on them, ourselves too
  const profileHover = useProfileHover({
    user: () => user().user,
    member: () => user().member,
    side: "right",
  });

  // Konkord: TV left of the picture while streaming, who watches in its
  // tooltip (the stream itself shows an eye with them too)
  const marks = useContext(StreamMarksContext);
  const streaming = () =>
    (!rest.elsewhere && !!marks?.streamers().includes(rest.userId)) ||
    props.screenshare;
  const viewers = () =>
    rest.elsewhere ? [] : (marks?.viewers(rest.userId) ?? []);

  // Konkord: dragged onto another voice channel of the group, they move
  // there (Move Members, or ourselves); the press never reaches the channel
  // list's own dragging, which took the whole channel along
  const client = useClient();
  const voice = useVoice();
  const { isMobile } = useDevice();
  const channel = useContext(PreviewChannelContext);
  const movable = () =>
    !isMobile &&
    !!channel &&
    mayMove(rest.userId, client()?.user?.id, channel, voice.channel()?.id);
  // only the left button's press, and it still reaches the rest of the page
  // (closing what is open around, push to talk on the mouse's side buttons)
  const press = (event: MouseEvent) => {
    if (event.button !== 0 || !event.isTrusted) return;
    event.stopPropagation();
    document.dispatchEvent(new MouseEvent(event.type, event));
    if (channel && movable())
      pressMember(
        event,
        {
          user: rest.userId,
          from: channel.id,
          server: props.server ?? "stoat",
        },
        user().username ?? "",
      );
  };

  // Konkord: their profile customizations, playing while under the pointer
  const worn = () => cosmeticsOf(rest.userId);

  return (
    <div
      class={`${previewUser({ speaking: rest.speaking })} ${nameplateHost}`}
      data-cosmetic-host
      data-voice-member={rest.userId}
      data-movable={movable() ? "true" : undefined}
      on:mousedown={press}
      onMouseEnter={(event) => profileHover.enter(event)}
      onMouseLeave={() => profileHover.leave()}
      // Konkord: a finger on a person picked up the whole channel (the touch
      // reached the channel's drag handle); people aren't moved by touch
      on:touchstart={(event: TouchEvent) => event.stopPropagation()}
      use:floating={{
        userCard: {
          user: user().user!,
          member: user().member,
        },
        contextMenu: () => (
          <UserContextMenu
            user={user().user!}
            member={user().member}
            inVoice={rest.isLive}
          />
        ),
      }}
    >
      <Ripple />
      {profileHover.card()}
      <Nameplate plate={worn()?.nameplate} />
      <Show when={streaming()}>
        {/* a class on a plain span: the tooltip directive doesn't run on
            styled components */}
        <span
          class={streamMark}
          use:floating={{
            tooltip: {
              placement: "top",
              content: () => (
                <Show when={viewers().length} fallback={t`Streaming`}>
                  <NameList ids={viewers()} title={t`Watching`} />
                </Show>
              ),
              aria: t`Streaming`,
            },
          }}
        >
          <Symbol size={14} fill>
            tv
          </Symbol>
        </span>
      </Show>
      {/* Konkord: the same animated photo as the call and the member list,
          playing the same frame (still here and moving in the
          call looked out of step) */}
      <Avatar
        size={IN_CALL_AVATAR}
        src={user().avatar}
        fallback={user().username}
        decoration={worn()?.decoration}
      />{" "}
      {/* Konkord: no VIP badge after the name (who is VIP shows through the
          profile customizations) */}
      <PreviewUsername>
        <StyledName
          style={worn()?.namestyle?.style}
          play={false}
          name={user().username}
          fallback={user().username}
        />
      </PreviewUsername>
      {/* Konkord: how long each person has been in the call isn't shown here,
          the channel shows the call's time (one place) and the list is in
          joining order */}
      {/* Konkord: over a nameplate the muted/deafened icons
          get lost in the art: a dark backing behind them then */}
      <Row gap="sm" class={worn()?.nameplate ? onPlate : undefined}>
        <Show when={rest.elsewhere}>
          <Symbol
            size={16}
            color="var(--md-sys-color-error)"
            use:floating={{
              tooltip: {
                placement: "top",
                content: t`On another voice server: this is a separate call, they can't hear the others`,
              },
            }}
          >
            call_split
          </Symbol>
        </Show>
        {/* the TV on the left already says they're streaming */}
        <VoiceStatefulUserIcons
          {...iconProps}
          screenshare={false}
          userId={rest.userId}
        />
      </Row>
    </div>
  );
}

/**
 * Konkord: a clock ticking every 30 s, shared by every row showing time in a
 * call. It starts on first use and never stops (it costs nothing; counting
 * users went wrong when a row was removed before it mounted, and times froze)
 */
const [clock, setClock] = createSignal(Date.now());
let clockStarted = false;

function useMinuteClock() {
  if (!clockStarted) {
    clockStarted = true;
    setClock(Date.now());
    setInterval(() => setClock(Date.now()), 30_000);
  }
  return clock;
}

/** Konkord: times in a call show from 5 min ("0 min", "1 min" looked odd) */
const SHOW_TIME_AFTER_MS = 5 * 60_000;

/**
 * Konkord: how long the call in a channel has been going (since it began;
 * else since the one there the longest joined), next to its name, from 5 min
 */
export function CallDuration(props: { channel: Channel }) {
  const voice = useVoice();
  const room = useKonkordRoom(() => props.channel);
  const now = useMinuteClock();

  const since = () => {
    // Konkord: when the call began (it never emptied since), like the call's
    // preview card; the one there the longest is only a fallback (they may
    // have come after the call began: 1h55 here, 3h04 on the card)
    const began = room()?.since;
    if (began) return began;
    const times =
      voice.channel()?.id === props.channel.id
        ? voice
            .vidTracks()
            .map((track) => track.participant.joinedAt?.getTime())
        : (room()?.participants ?? []).map((person) => person.joinedAt);
    const known = times.filter((at): at is number => !!at);
    return known.length ? Math.min(...known) : undefined;
  };

  return (
    <Show
      when={(() => {
        const at = since();
        return at && now() - at >= SHOW_TIME_AFTER_MS ? at : undefined;
      })()}
    >
      {(at) => (
        <span
          class={callTime}
          use:floating={{
            tooltip: {
              placement: "top",
              content: `Chamada desde ${new Date(at()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
            },
          }}
        >
          {timeInCall(at(), now())}
        </span>
      )}
    </Show>
  );
}

/** Konkord: unknown join times go last */
const joinTime = (at?: number) => at || Number.MAX_SAFE_INTEGER;

/** Konkord: longest in the call first (rejoining puts you last) */
function sortByJoinTime<T extends { joinedAt?: number }>(people: T[]) {
  return [...people].sort(
    (a, b) => joinTime(a.joinedAt) - joinTime(b.joinedAt),
  );
}

/**
 * Konkord: "12 min" or "1h05" in the call
 */
export function timeInCall(joinedAt: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - joinedAt) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

const callTime = css({
  flexShrink: 0,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  color: "var(--md-sys-color-outline)",
});

const Base = styled("div", {
  base: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",

    marginBlock: "var(--gap-sm)",
    marginInlineStart: "var(--gap-xl)",
    marginInlineEnd: "var(--gap-md)",

    color: "var(--md-sys-color-outline)",

    borderRadius: "var(--borderRadius-md)",
  },
});

/** Konkord: the status icons over a nameplate (see above) */
const onPlate = css({
  position: "relative",
  padding: "2px 5px",
  borderRadius: "999px",
  background: "rgba(10, 8, 24, 0.72)",
  boxShadow: "0 0 0 1px rgba(255, 255, 255, 0.12)",
  color: "var(--md-sys-color-on-surface)",
  "&:empty": { display: "none" },
});

/**
 * Konkord: people in a call, one under the other: their
 * nameplates touching as before, the picture a bit smaller in the same
 * height (decorations reaching the next one less)
 */
const IN_CALL_AVATAR = PERSON_AVATAR - 6;

const previewUser = cva({
  base: {
    // (as tall as with PERSON_AVATAR and 4 px, the nameplate the same; a
    // literal: the styles are read when building, an imported number isn't)
    padding: "7px 4px",
    position: "relative", // ... <Ripple />
    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "center",
    borderRadius: "var(--borderRadius-md)",

    // Konkord: a green glow, no ring (a ring was taken for
    // the picture's frame); lights up at once, fades out slowly. Behind the
    // picture (the row's first 4 px in, IN_CALL_AVATAR wide) and over the
    // nameplate; only its opacity changes (see AvatarOnly in ParticipantTile)
    "&::after": {
      content: '""',
      position: "absolute",
      zIndex: -1,
      left: "4px",
      top: "calc(50% - 15px)",
      width: "30px",
      height: "30px",
      borderRadius: "50%",
      pointerEvents: "none",
      boxShadow:
        "0 0 10px 4px color-mix(in srgb, var(--konkord-speaking, #23a55a) 95%, transparent), 0 0 24px 9px color-mix(in srgb, var(--konkord-speaking, #23a55a) 60%, transparent), 0 0 44px 16px color-mix(in srgb, var(--konkord-speaking, #23a55a) 28%, transparent)",
      opacity: 0,
      willChange: "opacity",
      transition: "opacity .9s steps(12)",
    },
  },
  variants: {
    speaking: {
      true: {
        color: "var(--md-sys-color-on-surface)",

        "&::after": { opacity: 1, transition: "opacity .1s ease-out" },
      },
    },
  },
});

const streamMark = css({
  position: "absolute",
  // in the indent left of the picture
  left: "-14px",
  top: "50%",
  transform: "translateY(-50%)",
  display: "flex",
  color: "var(--md-sys-color-error)",
});

const PreviewUsername = styled("span", {
  base: {
    ...typography.raw(),

    // Konkord: takes the row's free room, cut with "…" when too long
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
});
