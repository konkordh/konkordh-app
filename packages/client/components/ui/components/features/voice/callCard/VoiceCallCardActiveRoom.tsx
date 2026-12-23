import { useLingui } from "@lingui/solid/macro";
import { createResizeObserver } from "@solid-primitives/resize-observer";
import { Track } from "livekit-client";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  TrackLoop,
  TrackReferenceOrPlaceholder,
} from "solid-livekit-components";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useDevice } from "@revolt/common";
import { canFullscreen } from "@revolt/common/lib/browserSupport";
import { callGames, InRoom, useVoice } from "@revolt/rtc";
import { soundboard } from "@revolt/rtc/soundboard";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import { IconButton } from "@revolt/ui/components/design";
import { SlideState } from "@revolt/ui/components/navigation/SlideDrawer";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { scrollableStyles } from "@revolt/ui/directives";

import { CallChat } from "../CallChat";
import { CallGamesView } from "../games/CallGamesView";
import { GameNotices, shownOnCall } from "../games/GameNotices";
import { GameTile } from "../games/GameTile";
import { SoundboardTray } from "../soundboard/SoundboardTray";

import { CallButton } from "./CallButton";
import { CallMembers } from "./CallMembers";
import {
  type CrowdLevel,
  bestTileWidth,
  CROWD_MEMBERS_ROW,
  crowdLevel,
  focusPlace,
  SIDE_MEMBERS_WIDTH,
  SIDE_VIDEO_WIDTH,
  testTiles,
  tileFloor,
} from "./crowd";
import { FallbackBanner } from "./FallbackBanner";
import { createFlipGuard } from "./flipGuard";
import { MicTestPanel } from "./MicTestPanel";
import { ParticipantTile, tile } from "./ParticipantTile";
import { VoiceCallCardActions } from "./VoiceCallCardActions";
import { VoiceCallCardStatus } from "./VoiceCallCardStatus";

/**
 * Call card (active)
 */
export function VoiceCallCardActiveRoom() {
  const voice = useVoice();
  const { t } = useLingui();
  const collapsed = createMemo(() => voice.layout() === "collapsed");
  const state = useState();
  // Konkord: the channel sidebar (and its call panel) is on screen. On a
  // phone the sidebar is another screen: with the channel on screen the call
  // was left without microphone, camera and hang up buttons; with the
  // channel list on screen the call is a small window over the sidebar's
  // call panel, which has them
  const device = useDevice();
  const sidebarShown = () => {
    if (voice.layout() === "fullscreen") return false;
    if (device.layout() === "phone") {
      const drawer = state.appDrawer();
      return !!drawer && drawer.state !== SlideState.SHOWN;
    }
    return state.layout.getSectionState(LAYOUT_SECTIONS.PRIMARY_SIDEBAR, true);
  };

  // Konkord: full screen covers the channel (and its call chat): the chat
  // opens beside the call there, and an X shows near the top to leave
  const fullscreen = () => voice.layout() === "fullscreen";
  const [nearTop, setNearTop] = createSignal(false);
  let outer: HTMLDivElement | undefined;

  // Konkord: in full screen the buttons and the pointer go away when the
  // mouse rests, and come back as soon as it moves (only what
  // is being watched on screen). Never while the pointer is on the buttons.
  const [idle, setIdle] = createSignal(false);
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let overControls = false;
  let overStreamButtons = false;
  const wake = () => {
    setIdle(false);
    clearTimeout(idleTimer);
    if (fullscreen() && !overControls && !overStreamButtons)
      idleTimer = setTimeout(() => setIdle(true), FULLSCREEN_IDLE_MS);
  };
  createEffect(
    on(fullscreen, (on) => {
      if (on) {
        wake();
        document.addEventListener("keydown", wake);
        onCleanup(() => document.removeEventListener("keydown", wake));
      } else {
        clearTimeout(idleTimer);
        setIdle(false);
      }
    }),
  );
  onCleanup(() => clearTimeout(idleTimer));
  const resting = () => fullscreen() && idle();

  return (
    <Outer
      ref={outer}
      idle={resting()}
      data-call-idle={resting() ? "" : undefined}
      onMouseMove={(event) => {
        if (!fullscreen() || !outer) return;
        // (the stream's own buttons: the bar around them lets the pointer by)
        overStreamButtons = !!(event.target as Element).closest(
          "[data-stream-actions]",
        );
        wake();
        setNearTop(event.clientY - outer.getBoundingClientRect().top < 80);
      }}
      onPointerDown={() => fullscreen() && wake()}
      onMouseLeave={() => {
        setNearTop(false);
        overStreamButtons = false;
        wake();
      }}
    >
      <Show when={fullscreen()}>
        <ExitFullscreen visible={nearTop()}>
          <CallButton
            size="sm"
            tooltip={t`Exit full screen`}
            onPress={() => voice.toggleLayout("fullscreen")}
          >
            <Symbol>close</Symbol>
          </CallButton>
        </ExitFullscreen>
      </Show>
      <View collapsed={collapsed()} data-call-view>
        {/* Konkord: the games screen takes the place of the participants */}
        <Show
          when={callGames.open() && voice.callChatAvailable()}
          fallback={<Participants />}
        >
          <CallGamesView />
        </Show>
        {/* Konkord: "started a game" / "wants to play", over the call */}
        <Show when={!callGames.open() && voice.callChatAvailable()}>
          <GameNotices />
        </Show>
        <Show when={voice.onFallback()}>
          <FallbackBanner />
        </Show>
        {/* Konkord: the voice bridge to Stoat's app shut */}
        <Show when={!voice.onFallback() && voice.stoatUnheard()}>
          <StoatUnheard role="status">
            <Symbol size={20}>call_split</Symbol>
            Quem está no app do Stoat ainda não te ouve: conectando com a
            chamada de lá…
          </StoatUnheard>
        </Show>
        <PanelAnchor>
          <Show when={voice.micTest()}>
            <MicTestPanel />
          </Show>
          {/* Konkord: soundboard tray over the call controls */}
          <Show when={soundboard.open() && voice.callChatAvailable()}>
            <SoundboardTray />
          </Show>
        </PanelAnchor>
        <VoiceCallControls
          data-call-controls
          overlay={fullscreen()}
          away={resting()}
          onMouseEnter={() => {
            overControls = true;
            wake();
          }}
          onMouseLeave={() => {
            overControls = false;
            wake();
          }}
        >
          {/* Konkord: with the sidebar shown its call panel has these buttons */}
          <Show when={!sidebarShown()}>
            <VoiceCallControlHolder left collapsed={collapsed()}>
              <VoiceCallCardStatus />
            </VoiceCallControlHolder>
            <VoiceCallCardActions size="sm" />
          </Show>
          <VoiceCallControlHolder right collapsed={collapsed()}>
            <LayoutButtons />
          </VoiceCallControlHolder>
        </VoiceCallControls>
      </View>
      <Show when={fullscreen() && voice.callChatOpen()}>
        <FullscreenChat>
          <CallChat />
        </FullscreenChat>
      </Show>
    </Outer>
  );
}

function LayoutButtons() {
  const voice = useVoice();
  const { t } = useLingui();

  return (
    <>
      {/* Konkord: sounds everyone in the call hears (same data channel as the chat) */}
      <Show when={voice.callChatAvailable()}>
        <div data-soundboard-toggle style={{ display: "flex" }}>
          <CallButton
            size="sm"
            on={soundboard.open()}
            tooltip={soundboard.open() ? "Fechar sons" : "Sons"}
            onPress={() => soundboard.setOpen(!soundboard.open())}
          >
            <Symbol fill={soundboard.open()}>music_note</Symbol>
          </CallButton>
        </div>
      </Show>
      {/* Konkord: games with the people in the call (same data channel as the chat) */}
      <Show when={voice.callChatAvailable()}>
        <BadgeHolder>
          <CallButton
            size="sm"
            on={callGames.open()}
            tooltip={callGames.open() ? t`Back to the call` : t`Games`}
            onPress={() => {
              // the list of games (a game opens from its tile or the list)
              if (!callGames.open()) callGames.select(undefined);
              callGames.setOpen(!callGames.open());
            }}
          >
            <Symbol fill={callGames.open()}>sports_esports</Symbol>
          </CallButton>
          <Show
            when={!callGames.open() && Object.keys(callGames.games()).length}
          >
            <UnreadBadge count={Object.keys(callGames.games()).length} />
          </Show>
        </BadgeHolder>
      </Show>
      {/* Konkord: in a Stoat group's call, its channel's messages hide from here
          (not in a group of ours fallen back to Stoat: no messages there) */}
      <Show
        when={
          voice.state() === "CONNECTED" &&
          voice.provider() !== "konkord" &&
          !voice.onFallback() &&
          voice.channel()?.type === "TextChannel"
        }
      >
        <CallButton
          size="sm"
          on={!voice.channelChatHidden()}
          tooltip={
            voice.channelChatHidden()
              ? "Mostrar o chat do canal"
              : "Ocultar o chat do canal"
          }
          onPress={() => voice.toggleChannelChat()}
        >
          <Symbol fill={!voice.channelChatHidden()}>chat_bubble</Symbol>
        </CallButton>
      </Show>
      {/* Konkord: the call chat opens from here, new messages show as a badge */}
      <Show when={voice.callChatAvailable()}>
        <BadgeHolder>
          <CallButton
            size="sm"
            on={voice.callChatOpen()}
            tooltip={
              voice.callChatOpen() ? t`Close call chat` : t`Open call chat`
            }
            onPress={() => voice.toggleCallChat()}
          >
            <Symbol fill={voice.callChatOpen()}>chat_bubble</Symbol>
          </CallButton>
          <Show when={voice.callChatUnread()}>
            <UnreadBadge count={voice.callChatUnread()} />
          </Show>
        </BadgeHolder>
      </Show>
      {/* Konkord: no collapse / maximize buttons (the call already fills the
          channel, full screen stays). The iPhone has no full screen for page
          elements, only the iPad: no button there */}
      <Show when={canFullscreen()}>
        <CallButton
          size="sm"
          tooltip={
            voice.layout() === "fullscreen"
              ? t`Exit full screen`
              : t`Full screen`
          }
          onPress={() => voice.toggleLayout("fullscreen")}
        >
          <Show
            when={voice.layout() === "fullscreen"}
            fallback={<Symbol>fullscreen</Symbol>}
          >
            <Symbol>fullscreen_exit</Symbol>
          </Show>
        </CallButton>
      </Show>
    </>
  );
}

/**
 * Konkord: unread call chat messages; a new one makes it pulse (the call chat
 * has no sound, people found it too loud)
 */
function UnreadBadge(props: { count: number }) {
  let badge: HTMLSpanElement | undefined;
  createEffect(
    on(
      () => props.count,
      (count, previous) => {
        if (previous === undefined || count <= previous) return;
        badge?.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.4)" },
            { transform: "scale(1)" },
          ],
          { duration: 450, iterations: 3, easing: "ease-out" },
        );
      },
    ),
  );
  return <Badge ref={badge}>{props.count > 99 ? "99+" : props.count}</Badge>;
}

/** Konkord: space between tiles when the theme's --gap-md can't be read */
const TILE_GAP = 8;

const TILE_MIN_WIDTH = "250px",
  TILE_MIN_FOCUS_HEIGHT = "100px";

/**
 * Show a grid of participants
 */
function Participants() {
  const voice = useVoice();
  const { t } = useLingui();

  // Empty tiles for testing (see testTiles)
  const testTrackCount = testTiles();

  let callRef: HTMLDivElement | undefined;
  const [box, setBox] = createSignal({ width: 0, height: 0 });

  // Konkord: a game running in the call shows up as one more tile for whoever
  // chose to watch it (not for its players, nor for the rest of the call)
  const gameIds = createMemo(() =>
    voice.callChatAvailable()
      ? Object.values(callGames.games())
          .filter(
            (game) =>
              game.board.status !== "won" &&
              game.board.status !== "lost" &&
              callGames.present().has(game.host) &&
              shownOnCall(game),
          )
          .map((game) => game.id)
      : [],
  );

  /** The theme's gap, read once the call is on screen */
  const gap = () =>
    (callRef &&
      parseFloat(getComputedStyle(callRef).getPropertyValue("--gap-md"))) ||
    TILE_GAP;

  const hasVideo = (t: TrackReferenceOrPlaceholder) =>
    t.source === Track.Source.ScreenShare ||
    (!!t.publication && !t.publication.isMuted);
  /** A person's own tile with no camera in it (their picture) */
  const isPicture = (t: TrackReferenceOrPlaceholder) =>
    t.source === Track.Source.Camera && !hasVideo(t);
  const streamers = createMemo(
    () =>
      new Set(
        voice
          .vidTracks()
          // a paused stream has no tile: its owner keeps their picture
          .filter(
            (t) =>
              t.source === Track.Source.ScreenShare && !t.publication?.isMuted,
          )
          .map((t) => t.participant.identity),
      ),
  );

  // Konkord: with more tiles than the space takes well (nothing focused),
  // first whoever streams is only their stream, then the people without
  // video go to the row of small pictures (see crowd.ts). Follows the size
  // and the shape of the call area
  const crowd = createMemo<CrowdLevel>(() => {
    if (voice.focusId()) return 0;
    const tracks = voice.vidTracks();
    const pictures = tracks.filter(isPicture);
    const streaming = pictures.filter((t) =>
      streamers().has(t.participant.identity),
    ).length;
    const { width, height } = box();
    return crowdLevel({
      width,
      height,
      gap: gap(),
      video:
        tracks.length - pictures.length + gameIds().length + testTrackCount,
      streamersWithoutCamera: streaming,
      others: pictures.length - streaming,
    });
  });
  const inGrid = (t: TrackReferenceOrPlaceholder) =>
    !isPicture(t) ||
    crowd() === 0 ||
    (crowd() === 1 && !streamers().has(t.participant.identity));

  // Konkord: while a stream is focused, the strip below only shows other video
  // (streams and cameras); people are already listed in the sidebar
  const stripTracks = () =>
    voice
      .vidTracks()
      .filter(
        (t) => !voice.isFocus(t) && (voice.focusId() ? hasVideo(t) : inGrid(t)),
      );
  // Konkord: ...and the people without video as small pictures that light up
  // while they talk (with the sidebar hidden they'd be nowhere to be seen).
  // The same row takes them when the grid is crowded
  const members = () =>
    voice.focusId()
      ? voice
          .vidTracks()
          .filter((t) => isPicture(t) && !voice.isFocus(t))
          .map((t) => t.participant)
      : crowd() === 2
        ? voice
            .vidTracks()
            .filter(
              (t) => isPicture(t) && !streamers().has(t.participant.identity),
            )
            .map((t) => t.participant)
        : [];

  // Konkord: with a stream focused in a wide window, the
  // people's pictures (and the other video, when that pays) go in a column
  // beside it instead of below, so the stream comes out bigger
  const place = createMemo(() => {
    const { width, height } = box();
    return voice.focusId() && voice.showBar()
      ? focusPlace({
          width,
          height,
          gap: gap(),
          strip: stripTracks().length + gameIds().length,
          members: members().length,
        })
      : ({ strip: "below", members: "below" } as const);
  });
  const stripBeside = () =>
    place().strip === "beside" && stripTracks().length + gameIds().length > 0;
  const membersBeside = () =>
    place().members === "beside" && members().length > 0;
  const beside = () => stripBeside() || membersBeside();
  // Konkord: with a stream focused, the people's pictures go
  // in the strip's row below, next to the other video (your own stream's
  // preview), instead of a row of their own
  const membersInStrip = () =>
    !!voice.focusId() &&
    voice.showBar() &&
    !stripBeside() &&
    !membersBeside() &&
    members().length > 0 &&
    stripTracks().length + gameIds().length > 0;

  /** The other video's tiles (in the strip below, or in the column beside) */
  const stripTiles = () => (
    <>
      <TrackLoop tracks={stripTracks}>
        {() => <ParticipantTile voiceOnStream={crowd() > 0} />}
      </TrackLoop>
      <For each={gameIds()}>
        {(id) => (
          <Show when={callGames.games()[id]}>
            {(game) => (
              <GameTile
                game={game()}
                class={
                  tile({ fullscreen: voice.layout() === "fullscreen" }) +
                  " vc_tile"
                }
              />
            )}
          </Show>
        )}
      </For>
      <For each={Array(testTrackCount)}>
        {() => (
          <div
            class={
              tile({ fullscreen: voice.layout() === "fullscreen" }) + " vc_tile"
            }
          />
        )}
      </For>
    </>
  );

  // Konkord: as many columns as make the tiles biggest (4 people on a wide
  // screen: 2 above, 2 below, instead of 4 small ones in a row)
  const tileWidth = () => {
    const count =
      (voice.focusId() ? voice.vidTracks().length : stripTracks().length) +
      gameIds().length +
      testTrackCount;
    const { width, height } = box();
    if (!count || !width || !height) {
      const vidWidth = Math.round(100 / Math.max(1, count));
      return `max(${TILE_MIN_WIDTH}, ${vidWidth}% - var(--gap-md))`;
    }
    const best = bestTileWidth(
      count,
      width,
      height - (crowd() === 2 ? CROWD_MEMBERS_ROW : 0),
      gap(),
    );
    // a crowded grid fits its tiles instead of scrolling: smaller floor (and
    // on a phone two always side by side, see tileFloor)
    const floor = tileFloor(width, gap(), !!crowd());
    return `max(${floor}px, ${Math.floor(best) - 2}px)`;
  };

  // Clear out any focus when the track that was focused is no longer available.
  createEffect(() => {
    if (!voice.focusTrack()) voice.toggleFocus();
  });

  onMount(() => {
    const useSize = createFlipGuard();
    createResizeObserver(callRef, ({ width, height }, el) => {
      if (el === callRef && useSize({ width, height })) {
        el.style.setProperty("--vc-w", `${width}px`);
        el.style.setProperty("--vc-h", `${height}px`);
        setBox({ width, height });
      }
    });
  });

  return (
    <Call ref={callRef} class={voice.focusId() ? "" : scrollableStyles()}>
      <InRoom>
        <Show when={voice.focusId()}>
          <FocusRow>
            <FocusColumn>
              <FocusedParticipant />
            </FocusColumn>
            <Show when={beside()}>
              <Side
                data-call-side
                style={{
                  width: `${stripBeside() ? SIDE_VIDEO_WIDTH : SIDE_MEMBERS_WIDTH}px`,
                }}
              >
                <Show when={stripBeside()}>
                  <SideStrip class={scrollableStyles({ direction: "y" })}>
                    {stripTiles()}
                  </SideStrip>
                </Show>
                <Show when={membersBeside()}>
                  <CallMembers members={members()} vertical />
                </Show>
              </Side>
            </Show>
          </FocusRow>
        </Show>
        <Show
          when={
            voice.focusId() &&
            (stripTracks().length || members().length || gameIds().length)
          }
        >
          <ShowBarButtonHolder>
            <div style={{ "margin-bottom": "10px" }}>
              <IconButton
                size="xs"
                variant={"tonal"}
                onPress={() => voice.toggleShowBar()}
                use:floating={{
                  tooltip: {
                    placement: "top",
                    content: voice.showBar() ? t`Hide Others` : t`Show Others`,
                  },
                }}
              >
                {/* Konkord: everything beside the stream: the arrow says so */}
                <Show
                  when={voice.showBar()}
                  fallback={
                    <Symbol>
                      {stripBeside() ||
                      (membersBeside() && !stripTracks().length)
                        ? "keyboard_arrow_left"
                        : "keyboard_arrow_up"}
                    </Symbol>
                  }
                >
                  <Symbol>
                    {stripBeside() || (membersBeside() && !stripTracks().length)
                      ? "keyboard_arrow_right"
                      : "keyboard_arrow_down"}
                  </Symbol>
                </Show>
              </IconButton>
            </div>
          </ShowBarButtonHolder>
        </Show>
        <div class={membersInStrip() ? bottomRow : asItWas}>
          <Grid
            focus={!!voice.focusId()}
            show={
              voice.showBar() &&
              !stripBeside() &&
              (!voice.focusId() ||
                stripTracks().length > 0 ||
                gameIds().length > 0)
            }
            class={voice.focusId() ? scrollableStyles({ direction: "x" }) : ""}
            style={{
              "--vc-tile-width": tileWidth(),
              ...(membersInStrip() ? { height: "100%", flex: "1 1 0" } : {}),
              ...(crowd() === 2
                ? {
                    "min-height": `calc(100% - ${CROWD_MEMBERS_ROW}px - var(--gap-sm))`,
                  }
                : {}),
            }}
          >
            {/* the same tiles never twice: beside, the strip is empty */}
            <Show when={!stripBeside()}>{stripTiles()}</Show>
          </Grid>
          <Show when={membersInStrip()}>
            <div class={stripMembers}>
              <CallMembers members={members()} fitHeight />
            </div>
          </Show>
        </div>
        <Show
          when={
            (voice.focusId() ? voice.showBar() : crowd() === 2) &&
            !membersBeside() &&
            !membersInStrip() &&
            members().length
          }
        >
          <CallMembers members={members()} />
        </Show>
      </InRoom>
    </Call>
  );
}

function FocusedParticipant() {
  const voice = useVoice();

  return (
    <Show when={voice.focusTrack()}>
      <TrackLoop tracks={() => [voice.focusTrack()!]}>
        {() => (
          <FocusBox>
            <ParticipantTile focus />
          </FocusBox>
        )}
      </TrackLoop>
    </Show>
  );
}

/**
 * Konkord: the call and, in full screen, its chat beside it
 */
/** Konkord: in full screen, a resting mouse hides the buttons after this */
export const FULLSCREEN_IDLE_MS = 2_500;

const StoatUnheard = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    marginInline: "var(--gap-md)",
    padding: "var(--gap-sm) var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",
    background: "var(--md-sys-color-surface-container-high)",
    color: "var(--md-sys-color-on-surface)",
    fontSize: "14px",
  },
});

const Outer = styled("div", {
  base: {
    position: "relative",
    display: "flex",
    minHeight: 0,
    height: "100%",
    width: "100%",
  },
  variants: {
    // Konkord: full screen with the mouse resting: no pointer, and the
    // stream's own buttons go too
    idle: {
      true: {
        cursor: "none",
        "& *": { cursor: "none !important" },
        "& [data-stream-actions]": { opacity: "0 !important" },
      },
    },
  },
});

const FullscreenChat = styled("div", {
  base: {
    width: "340px",
    maxWidth: "40%",
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    // Konkord: see-through (a bit darker) over gradient themes
    background: "var(--konkord-pane-low)",
    // the call card turns selection off, messages can be copied
    userSelect: "text",
    borderLeft:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
  },
});

/**
 * Konkord: the X at the top centre, shown while the mouse is near the top
 */
const ExitFullscreen = styled("div", {
  base: {
    position: "absolute",
    top: "var(--gap-md)",
    left: "50%",
    transform: "translate(-50%, -8px)",
    zIndex: 5,
    opacity: 0,
    pointerEvents: "none",
    transition: "opacity .15s ease-out, transform .15s ease-out",
  },
  variants: {
    visible: {
      true: {
        opacity: 1,
        transform: "translate(-50%, 0)",
        pointerEvents: "auto",
      },
    },
  },
});

const View = styled("div", {
  base: {
    position: "relative",
    minHeight: 0,
    height: "100%",
    width: "100%",
    minWidth: 0,
    flex: 1,

    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    transition: "padding var(--transitions-medium)",
  },
  variants: {
    collapsed: {
      true: { padding: 0 },
    },
  },
});

/**
 * Konkord: zero height spot above the controls where the mic test opens
 */
const PanelAnchor = styled("div", {
  base: {
    position: "relative",
    height: 0,
    flexShrink: 0,
  },
});

const BadgeHolder = styled("div", {
  base: {
    position: "relative",
    display: "flex",
  },
});

const Badge = styled("span", {
  base: {
    position: "absolute",
    top: "-2px",
    right: "-2px",
    minWidth: "18px",
    height: "18px",
    padding: "0 5px",
    borderRadius: "var(--borderRadius-full)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "11px",
    fontWeight: 700,
    lineHeight: 1,
    pointerEvents: "none",
    background: "var(--md-sys-color-error)",
    color: "var(--md-sys-color-on-error)",
  },
});

const VoiceCallControls = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    overflow: "hidden",
    transition: "opacity .25s ease-out, transform .25s ease-out",

    // Konkord: a phone has no room for the three groups side by side: they
    // go one under the other, centred (they used to be cut on the left)
    _phone: {
      flexWrap: "wrap",
      justifyContent: "center",
    },
  },
  variants: {
    // Konkord: in full screen they float over the bottom of what is being
    // watched, which takes the whole screen
    overlay: {
      true: {
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 3,
        paddingTop: "24px",
        background: "linear-gradient(transparent, rgba(0, 0, 0, 0.55))",
      },
    },
    away: {
      true: {
        opacity: 0,
        transform: "translateY(8px)",
        pointerEvents: "none",
      },
    },
  },
});

const VoiceCallControlHolder = styled("div", {
  base: {
    display: "flex",
    flex: 1,
    alignSelf: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md)",
    opacity: 1,
    transition: "opacity var(--transitions-medium)",

    _phone: {
      flex: "0 0 auto",
      padding: "var(--gap-sm)",
    },
  },
  variants: {
    left: {
      true: {
        justifyContent: "flex-start",
        overflow: "hidden",
      },
    },
    right: {
      true: {
        justifyContent: "flex-end",
      },
    },
    collapsed: {
      true: {
        opacity: 0,
        pointerEvents: "none",
      },
    },
  },
});

const ShowBarButtonHolder = styled("div", {
  base: {
    height: 0,
    alignSelf: "center",
    overflow: "visible",
    display: "flex",
    flexDirection: "column-reverse",
  },
});

const Call = styled("div", {
  base: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    flexGrow: 1,
    minHeight: 0,
  },
});

const Grid = styled("div", {
  base: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "safe center",
    alignContent: "safe center",
    minHeight: "100%",
    gap: "var(--gap-md)",
  },

  variants: {
    focus: {
      true: {
        flexDirection: "column",
        height: `max(20%, ${TILE_MIN_FOCUS_HEIGHT})`,
        minHeight: 0,
        transition: "height .3s ease",

        "& .vc_tile": {
          width: "auto",
          height: "100%",
        },
      },
    },
    show: {
      false: {
        height: 0,
      },
    },
  },
});

/** Konkord: the strip below a focused stream with the people's pictures */
const bottomRow = css({
  display: "flex",
  gap: "var(--gap-md)",
  flexShrink: 0,
  height: `max(20%, ${TILE_MIN_FOCUS_HEIGHT})`,
  minHeight: 0,
});
/** (no box of its own: the strip and the pictures as they always were) */
const asItWas = css({ display: "contents" });
/** the pictures' half of that row, centred in its height (the pictures' row
 * spans the half's width: their size comes from that width, not their own) */
const stripMembers = css({
  flex: "1 1 0",
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
});

/** Konkord: the focused stream and the column beside it */
const FocusRow = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    height: 0,
    flexGrow: 1,
    minHeight: 0,
  },
});

/** Konkord: where the focused stream sits (as it did on the call itself) */
const FocusColumn = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minWidth: 0,
  },
});

/** Konkord: the column beside a focused stream: other video, then people */
const Side = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-md)",
    flexShrink: 0,
    minHeight: 0,
  },
});

const SideStrip = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    // half the side with the people's column, all of it alone
    flex: "1 1 0",
    minHeight: 0,
    width: "100%",
    "& .vc_tile": {
      width: "100%",
      maxWidth: "none",
      flexShrink: 0,
    },
  },
});

const FocusBox = styled("div", {
  base: {
    height: 0,
    flexGrow: 1,
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    margin: "0 auto",
  },
});
