import { useNavigate } from "@solidjs/router";
import { Show } from "solid-js";
import {
  TrackLoop,
  TrackReference,
  useEnsureParticipant,
  useIsMuted,
  useTrackRefContext,
  useTracks,
  VideoTrack,
} from "solid-livekit-components";

import { Track } from "livekit-client";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import { useFastSpeaking, useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Avatar } from "@revolt/ui/components/design";
import { Row } from "@revolt/ui/components/layout";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { DirectVideo } from "./DirectVideo";
import { OwnStreamPreview } from "./OwnStreamPreview";
import { VoiceCallCardActions } from "./VoiceCallCardActions";
import { VoiceCallCardStatus } from "./VoiceCallCardStatus";

export function VoiceCallCardPiP() {
  const voice = useVoice();
  const state = useState();
  const audTracks = useTracks(
    [{ source: Track.Source.Microphone, withPlaceholder: true }],
    { onlySubscribed: false },
  );

  // Konkord: a picture the small card can draw, or none (the pictures of
  // the people then): what is in focus, else our own stream while streaming
  const shown = (track: ReturnType<typeof voice.focusTrack>) => {
    if (!track) return false;
    // a stream on our voice server only comes directly: nothing to draw
    // until it does (it was a black card)
    if (
      track.source === Track.Source.ScreenShare &&
      !track.participant.isLocal &&
      voice.provider() === "konkord" &&
      !voice.directStream(track.participant.identity)
    )
      return false;
    // Konkord: the viewer left this person's video out (camera and stream)
    if (
      !track.participant.isLocal &&
      state.voice.getUserVideoHidden(track.participant.identity)
    )
      return false;
    // Konkord: a camera the viewer hasn't accepted yet ("Ver câmera")
    if (
      !track.participant.isLocal &&
      track.source === Track.Source.Camera &&
      state.voice.getCameraBlocked(track.participant.identity)
    )
      return false;

    return (
      track.source === Track.Source.ScreenShare ||
      !useIsMuted({
        participant: track.participant,
        source: Track.Source.Camera,
      })()
    );
  };
  const ownStream = () =>
    voice.screenshare()
      ? voice
          .vidTracks()
          .find(
            (track) =>
              track.source === Track.Source.ScreenShare &&
              track.participant.isLocal,
          )
      : undefined;
  const pipTrack = () => {
    const focus = voice.focusTrack();
    if (shown(focus)) return focus;
    const own = ownStream();
    return shown(own) ? own : undefined;
  };

  // Konkord (the back button wasn't clear to people): a double
  // click on the small window goes back to the call, with what it shows in
  // focus there
  const navigate = useNavigate();
  const backToCall = (event: Event) => {
    if ((event.target as Element).closest?.("[data-pip-actions]")) return;
    const track = pipTrack();
    if (track && !voice.isFocus(track)) voice.toggleFocus(track);
    navigate(voice.channel()?.path ?? "");
    state.appDrawer()?.setShown(true);
  };
  // (a phone may not turn two taps into a double click, Safari on the
  // iPhone above all: two taps close in time and place count too; both
  // coming is harmless, the second finds it in focus already). Counted on the
  // click, a tap's last event: going back as the finger lifted, the click
  // landed on the stream in the call and took it out of focus
  let touch = false;
  let lastTap: { at: number; x: number; y: number } | undefined;
  const tapped = (event: MouseEvent) => {
    if (!touch) return;
    const last = lastTap;
    lastTap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
    if (
      last &&
      event.timeStamp - last.at < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < 30
    ) {
      lastTap = undefined;
      backToCall(event);
    }
  };

  return (
    <MiniCard
      onDblClick={backToCall}
      onPointerUp={(event) => (touch = event.pointerType === "touch")}
      onClick={tapped}
    >
      <VoiceCallCardStatus pip />
      <Show when={!pipTrack()} fallback={<MiniVideoTile track={pipTrack()!} />}>
        <Row align justify grow wrap gap="md">
          <TrackLoop tracks={audTracks}>
            {() => <ConnectedUser size={pipAvatarSize(audTracks().length)} />}
          </TrackLoop>
        </Row>
      </Show>
      {/* Konkord: the buttons only with the pointer on the
          card (always on touch screens, and while a button has the focus) */}
      <div data-pip-actions>
        <VoiceCallCardActions size="mini" />
      </div>
    </MiniCard>
  );
}

/** Konkord: two taps this close in time are a double tap */
const DOUBLE_TAP_MS = 350;

/**
 * Konkord: pictures as large as the small card allows: two people alone
 * were two dots in an empty card
 * @param people How many are in the call
 * @returns Picture size in px
 */
export function pipAvatarSize(people: number) {
  return people <= 2 ? 72 : people <= 4 ? 56 : people <= 8 ? 40 : 28;
}

function ConnectedUser(props: { size: number }) {
  const participant = useEnsureParticipant();

  const isMuted = useIsMuted({
    participant,
    source: Track.Source.Microphone,
  });

  const isSpeaking = useFastSpeaking(participant);
  const user = useUser(participant.identity);

  return (
    <UserIcon
      speaking={isSpeaking()}
      style={{ width: `${props.size}px`, height: `${props.size}px` }}
    >
      <Avatar
        size={props.size}
        src={user().avatar}
        fallback={user().username}
        shape="square"
      />
      <Show when={isMuted()}>
        <Symbol background="rgba(0,0,0,.5)">mic_off</Symbol>
      </Show>
    </UserIcon>
  );
}

function MiniVideoTile(props: {
  track: NonNullable<ReturnType<ReturnType<typeof useVoice>["focusTrack"]>>;
}) {
  return (
    <TrackLoop tracks={() => [props.track]}>{() => <MiniVideo />}</TrackLoop>
  );
}

const miniVideoStyle = {
  position: "absolute",
  top: 0,
  left: 0,
  width: "100%",
  height: "100%",
  "border-radius": "inherit",
  "object-fit": "cover",
  overflow: "hidden",
} as const;

function MiniVideo() {
  const voice = useVoice();
  const track = useTrackRefContext();

  // Konkord: the picture straight from the streamer when it comes directly
  const direct = () =>
    track.source === Track.Source.ScreenShare && !track.participant.isLocal
      ? voice.directStream(track.participant.identity)
      : undefined;

  return (
    <Show
      when={direct()}
      fallback={
        // Konkord: our own stream as in the call (a picture a second; the
        // track itself showed black here)
        <Show
          when={
            !(
              track.source === Track.Source.ScreenShare &&
              track.participant.isLocal
            )
          }
          fallback={
            <OwnStreamPreview
              track={track.publication?.track}
              reshaped={voice.streamReshaped()}
              style={miniVideoStyle}
            />
          }
        >
          {/* Konkord: on our voice server a stream never comes through it */}
          <Show
            when={
              !(
                track.source === Track.Source.ScreenShare &&
                !track.participant.isLocal &&
                voice.provider() === "konkord"
              )
            }
          >
            <VideoTrack
              style={miniVideoStyle}
              trackRef={track as TrackReference}
              manageSubscription={true}
            />
          </Show>
        </Show>
      }
    >
      {(stream) => (
        <DirectVideo
          identity={track.participant.identity}
          stream={stream()}
          style={miniVideoStyle}
        />
      )}
    </Show>
  );
}

const UserIcon = styled("div", {
  base: {
    display: "grid",
    placeItems: "center",
    color: "#fffb",
    overflow: "hidden",
    borderRadius: "var(--borderRadius-circle)",

    "& *": {
      gridArea: "1/1",
    },
  },
  variants: {
    speaking: {
      true: {
        outlineOffset: "1px",
        outline: "2px solid var(--konkord-speaking, #23a55a)",
      },
    },
  },
});

const MiniCard = styled("div", {
  base: {
    userSelect: "none",

    pointerEvents: "all",
    width: "100%",
    height: "100%",

    display: "flex",
    alignItems: "center",
    flexDirection: "column",
    justifyContent: "end",

    gap: "var(--gap-md)",
    padding: "var(--gap-md)",

    borderRadius: "var(--borderRadius-lg)",
    background: "var(--md-sys-color-secondary-container)",

    position: "relative",
    "& [data-pip-actions]": {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: "6px",
      zIndex: 3,
      display: "flex",
      justifyContent: "center",
      opacity: 0,
      transform: "translateY(4px)",
      pointerEvents: "none",
      transition: "opacity 0.15s ease-out, transform 0.15s ease-out",
    },
    "&:hover [data-pip-actions], & [data-pip-actions]:focus-within": {
      opacity: 1,
      transform: "none",
      pointerEvents: "auto",
    },
    "@media (hover: none)": {
      "& [data-pip-actions]": {
        opacity: 1,
        transform: "none",
        pointerEvents: "auto",
      },
    },
  },
});
