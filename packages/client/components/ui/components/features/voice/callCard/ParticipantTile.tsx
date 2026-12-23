import { createEffect, createSignal, on, Show } from "solid-js";
import {
  TrackReference,
  useEnsureParticipant,
  useIsMuted,
  useTrackRefContext,
  VideoTrack,
} from "solid-livekit-components";

import { useLingui } from "@lingui/solid/macro";
import { Track } from "livekit-client";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { UserContextMenu } from "@revolt/app";
import { useUser } from "@revolt/markdown/users";
import { useFastSpeaking, useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { Avatar } from "@revolt/ui/components/design";
import { Row } from "@revolt/ui/components/layout";
import { OverflowingText } from "@revolt/ui/components/utils";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { GameChip } from "../games/GameNotices";
import { VoiceStatefulUserIcons } from "../VoiceStatefulUserIcons";

import { isStandIn } from "../../../../../rtc/hiddenVideo";

import { DirectVideo } from "./DirectVideo";
import { keepOverControls } from "./overControls";
import { OwnStreamPreview } from "./OwnStreamPreview";
import { StreamerPreview } from "./StreamerPreview";
import { StreamMixer, WatchedStreamActions } from "./StreamMixer";
import { StreamQualityMenu } from "./StreamQualityMenu";
import { setStatsVisible, statsVisible, StreamStats } from "./StreamStats";
import { NameList, ViewerCount, WatchPrompt } from "./WatchControls";

type TileProps = {
  focus?: boolean;
  /**
   * Konkord: the streamer's own picture has no tile (crowded call): their
   * stream lights up while they talk
   */
  voiceOnStream?: boolean;
};

const videoStyle = {
  "grid-area": "1/1",
  "object-fit": "contain",
  width: "100%",
  height: "100%",
  overflow: "hidden",
} as const;

/**
 * Individual participant tile
 */
export function ParticipantTile(props: TileProps) {
  const voice = useVoice();
  const state = useState();
  const { t } = useLingui();
  const participant = useEnsureParticipant();
  const track = useTrackRefContext();
  const user = useUser(participant.identity);

  let videoRef: HTMLVideoElement | undefined;

  const [tileRef, setTileRef] = createSignal<HTMLDivElement>();
  keepOverControls(tileRef, () => voice.layout() === "fullscreen");

  const [videoDims, setVideoDims] = createSignal<{
    height: number;
    width: number;
  }>({ height: 0, width: 0 });

  const isMuted = useIsMuted({
    participant,
    source: Track.Source.Microphone,
  });

  const isScreenShareAudioMuted = useIsMuted({
    participant,
    source: Track.Source.ScreenShareAudio,
  });

  const isRemoteScreenShareMuted = useIsMuted({
    participant,
    source: Track.Source.ScreenShare,
  });

  const isScreenShareAudioUserMuted = () => {
    // Konkord: no user yet while the profile is being fetched: it broke the tile
    const person = user().user;
    if (person && !person.self && state.voice.getScreenShareMuted(person.id))
      return "by-user";
    // Konkord: on our voice server the sound is held back from the server on
    // purpose, so "muted" there says nothing: it has sound if some arrives
    if (!participant.isLocal && voice.provider() === "konkord")
      return (
        !!direct() &&
        !voice
          .directSounds()
          .some((sound) => sound.identity === participant.identity)
      );
    return isScreenShareAudioMuted() || false;
  };

  const isVideoMuted = useIsMuted({
    participant,
    source: Track.Source.Camera,
  });

  // Konkord: the viewer chose not to see this person's video: their tile is
  // the one of a camera that is off (rtc/hiddenVideo.ts)
  const isVideo = () =>
    !isVideoMuted() &&
    (participant.isLocal ||
      !state.voice.getCameraBlocked(participant.identity));
  // Konkord: their camera is on but waits for the viewer to accept it (not
  // left out on purpose): the tile offers "Ver câmera" (rtc/hiddenVideo.ts)
  // (the list, not `track`: the tile stays the same when the camera turns on
  // and keeps the reference it got first, a camera that is off)
  const cameraWaiting = () =>
    !participant.isLocal &&
    track.source === Track.Source.Camera &&
    voice
      .vidTracks()
      .some(
        (each) =>
          each.participant.identity === participant.identity &&
          each.source === Track.Source.Camera &&
          isStandIn(each),
      ) &&
    !state.voice.getUserVideoHidden(participant.identity) &&
    state.voice.getCameraBlocked(participant.identity);
  const isScreenShare = () => track.source === Track.Source.ScreenShare;

  // Konkord: remote streams are only received after clicking "watch"
  const watched = () =>
    participant.isLocal || voice.watching().has(participant.identity);
  const viewers = () => voice.viewersOf(participant.identity);
  const watchingOthers = () => voice.watchingBy(participant.identity);
  const [qualityMenu, setQualityMenu] = createSignal(false);
  const [mixer, setMixer] = createSignal(false);
  const isSpeaking = useFastSpeaking(participant);

  // Konkord: on our voice server cameras come directly too
  const direct = () =>
    participant.isLocal
      ? undefined
      : isScreenShare()
        ? voice.directStream(participant.identity)
        : voice.provider() === "konkord"
          ? voice.directCamera(participant.identity)
          : undefined;
  const updateDims = () =>
    setVideoDims({
      height: videoRef?.videoHeight || 0,
      width: videoRef?.videoWidth || 0,
    });
  // Konkord (print): a stream no longer watched kept the size
  // of its last picture; one square or tall (the stand-in a closing link
  // sends) left the tile in focus a narrow column, "Assistir transmissão"
  // cut. Without the picture it has no size: the 16:9 box again (and
  // watching again counts as connecting until the picture comes)
  createEffect(
    on(watched, (now) => {
      if (!now) setVideoDims({ height: 0, width: 0 });
    }),
  );

  const getHeight = () => {
    if (!props.focus) return {};
    // Konkord: no picture yet (a stream not watched, a camera
    // connecting): a 16:9 box. Without one its size came from what is drawn
    // in it, nothing: a strip 42 px tall that cut "Assistir transmissão"
    if (videoDims().height == 0)
      return {
        height: "min(var(--vc-w) * 9 / 16, 100%)",
        "aspect-ratio": "16 / 9",
        "max-width": "100%",
      };
    // Calculate the aspect ratio
    const ratio = videoDims().width / videoDims().height;

    return ratio > 1
      ? { height: `min(var(--vc-w) / ${ratio}, 100%)` }
      : { height: "100%" };
  };

  return (
    <Show when={!isScreenShare() || !isRemoteScreenShareMuted()}>
      <div
        ref={setTileRef}
        class={
          tile({
            // Konkord: without video the ring is on the picture instead
            speaking:
              (isScreenShare()
                ? !!props.voiceOnStream && !isVideo()
                : isVideo()) && isSpeaking(),
            video: isVideo() || isScreenShare(),
            // Konkord: without video only the round picture shows, no box
            bare: !isVideo() && !isScreenShare(),
            fullscreen: voice.layout() === "fullscreen",
            focus: props.focus,
          }) + (isScreenShare() ? " vc_tile group" : " vc_tile")
        }
        onClick={() => voice.toggleFocus(track)}
        use:floating={{
          // TODO: Conflicts with focusing, maybe only show if clicking name itself
          //   userCard: {
          //     user: user().user!,
          //     member: user().member,
          //   },
          contextMenu: () => (
            <UserContextMenu
              user={user().user!}
              member={user().member}
              inVoice={!isScreenShare()}
              isScreenshare={isScreenShare()}
              onStopWatching={
                isScreenShare() && !participant.isLocal && watched()
                  ? () => voice.toggleWatch(participant.identity, false)
                  : undefined
              }
            />
          ),
        }}
        style={{
          ...getHeight(),
        }}
      >
        <Show
          when={isVideo() || isScreenShare()}
          fallback={
            // Konkord: only the round picture (animated when it is), no
            // banner: that shows on the profile (hover or click)
            <AvatarOnly speaking={isSpeaking()} data-call-avatar>
              {/* Konkord: shown big, so the size asks for the sharp original */}
              <Avatar
                src={user().avatar}
                fallback={user().username}
                size={256}
                interactive={false}
              />
            </AvatarOnly>
          }
        >
          <Show
            when={!isScreenShare() || watched()}
            fallback={
              <WatchPrompt
                viewers={viewers()}
                // Konkord: on our voice server, say whose stream it is and
                // show its latest picture
                preview={
                  <Show
                    when={voice.provider() === "konkord" && voice.channel()}
                  >
                    {(channel) => (
                      <StreamerPreview
                        id={participant.identity}
                        channel={channel()}
                      />
                    )}
                  </Show>
                }
                onWatch={() => {
                  voice.toggleWatch(participant.identity, true);
                  if (!voice.isFocus(track)) voice.toggleFocus(track);
                }}
              />
            }
          >
            {/* Konkord: the picture straight from the streamer when it comes directly */}
            <Show
              when={direct()}
              fallback={
                <Show
                  when={isScreenShare() && participant.isLocal}
                  fallback={
                    <Show
                      when={
                        participant.isLocal || voice.provider() !== "konkord"
                      }
                      fallback={
                        // Konkord: on our voice server a stream only comes
                        // directly; say why it hasn't yet
                        <DirectWaiting
                          camera={!isScreenShare()}
                          status={
                            isScreenShare()
                              ? voice.directStatus(participant.identity)
                              : voice.directCameraStatus(participant.identity)
                          }
                          place={
                            isScreenShare()
                              ? voice.placeInLine(participant.identity)
                              : undefined
                          }
                        />
                      }
                    >
                      <VideoTrack
                        style={videoStyle}
                        trackRef={track as TrackReference}
                        manageSubscription={true}
                        ref={videoRef}
                        on:resize={updateDims}
                      />
                    </Show>
                  }
                >
                  {/* Konkord: our own stream, one picture a second (see
                      OwnStreamPreview) */}
                  <OwnStreamPreview
                    track={track.publication?.track}
                    reshaped={voice.streamReshaped()}
                    style={videoStyle}
                    ref={(element) => (videoRef = element)}
                    onResize={updateDims}
                  />
                </Show>
              }
            >
              {(stream) => (
                <DirectVideo
                  identity={participant.identity}
                  stream={stream()}
                  camera={!isScreenShare()}
                  style={videoStyle}
                  ref={(element) => (videoRef = element)}
                  onResize={updateDims}
                />
              )}
            </Show>
            <Show when={statsVisible()}>
              <StreamStats
                track={track.publication?.track}
                identity={participant.identity}
              />
            </Show>
          </Show>
        </Show>
        {/* Konkord: a camera that waits for the viewer (someone new): one
            click shows it, now and in every later call */}
        <Show when={cameraWaiting()}>
          <button
            type="button"
            class={seeCamera}
            data-see-camera={participant.identity}
            onClick={(event) => {
              event.stopPropagation();
              state.voice.setCameraSeen(participant.identity, true);
            }}
            use:floating={{
              tooltip: {
                placement: "top",
                content:
                  "Câmera ligada. Ao clicar, a câmera desta pessoa passa a abrir sozinha nas próximas chamadas.",
              },
            }}
          >
            <Symbol size={16}>videocam</Symbol>
            Ver câmera
          </button>
        </Show>
        <Show
          when={
            isScreenShare() &&
            participant.isLocal &&
            isScreenShareAudioMuted() &&
            // Konkord desktop: programs' sound joins on its own when they play
            !voice.appAudio.mode()
          }
        >
          <div
            class={noAudioHint}
            use:floating={{
              tooltip: {
                placement: "top",
                content:
                  'O navegador só envia som ao compartilhar a Tela inteira (com "Compartilhar áudio do sistema" marcado) ou uma guia. Janelas são transmitidas sem som.',
              },
            }}
          >
            <Symbol size={16}>volume_off</Symbol>
            Sua transmissão está sem som
          </div>
        </Show>
        {/* Konkord: who watches our own stream, in its corner (names on
            hover); a stream we watch has it in its bar */}
        <Show when={isScreenShare() && participant.isLocal}>
          <ViewerCount ids={viewers()} />
        </Show>
        <Show when={qualityMenu() && isScreenShare() && participant.isLocal}>
          <StreamQualityMenu onClose={() => setQualityMenu(false)} />
        </Show>
        <Show when={isScreenShare() && !participant.isLocal && watched()}>
          {/* Konkord: everything about it in one bar along
              its bottom; who watches counts us once the picture came ("1"
              while still connecting) */}
          <WatchedStreamActions
            identity={participant.identity}
            open={mixer()}
            compact={!props.focus}
            connecting={videoDims().height === 0}
            name={user().username}
            viewers={
              videoDims().height > 0
                ? viewers()
                : viewers().filter(
                    (id) => id !== voice.room()?.localParticipant.identity,
                  )
            }
            stats={statsVisible()}
            onSound={() => setMixer((open) => !open)}
            onStop={() => voice.toggleWatch(participant.identity, false)}
            onReload={() => voice.reloadStream(participant.identity)}
            onStats={() => setStatsVisible((visible) => !visible)}
          />
        </Show>
        <Show
          when={mixer() && isScreenShare() && !participant.isLocal && watched()}
        >
          <StreamMixer
            identity={participant.identity}
            onClose={() => setMixer(false)}
          />
        </Show>
        {/* (a stream we watch has all of this in its bar) */}
        <Show when={!(isScreenShare() && !participant.isLocal && watched())}>
          <Overlay
            showOnHover={isScreenShare()}
            centered={!isVideo() && !isScreenShare()}
          >
            <OverlayInner>
              <NameBadge>
                <Show when={isScreenShare()}>
                  <Symbol size={14}>desktop_windows</Symbol>
                </Show>
                <OverflowingText>{user().username}</OverflowingText>
                {/* Konkord: playing a game of the call: click to watch */}
                <Show when={!isScreenShare()}>
                  <GameChip userId={participant.identity} />
                </Show>
              </NameBadge>
              <Row gap="md">
                <Show when={isScreenShare() && participant.isLocal}>
                  <span
                    data-stream-menu-toggle
                    style={{ display: "inline-flex", cursor: "pointer" }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setQualityMenu((open) => !open);
                    }}
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: "Qualidade da transmissão",
                      },
                    }}
                  >
                    <Symbol size={18} fill={qualityMenu()}>
                      settings
                    </Symbol>
                  </span>
                </Show>
                <Show
                  when={isScreenShare() && !participant.isLocal && watched()}
                >
                  {/* Konkord: a stuck picture is fixed by watching it again */}
                  <span
                    style={{ display: "inline-flex", cursor: "pointer" }}
                    onClick={(event) => {
                      event.stopPropagation();
                      voice.reloadStream(participant.identity);
                    }}
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: "Recarregar transmissão (se travou)",
                      },
                    }}
                  >
                    <Symbol size={18}>refresh</Symbol>
                  </span>
                </Show>
                {/* Konkord: stop seeing someone's camera without
                  the menu (a long touch on the phone): back to "Ver câmera",
                  and nothing more of it comes in */}
                <Show
                  when={
                    !isScreenShare() &&
                    !participant.isLocal &&
                    isVideo() &&
                    state.settings.getValue("konkord:camera_ask") !== false
                  }
                >
                  <button
                    type="button"
                    class={closeCamera}
                    aria-label="Fechar câmera"
                    onClick={(event) => {
                      event.stopPropagation();
                      state.voice.setCameraSeen(participant.identity, false);
                    }}
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content:
                          "Fechar a câmera desta pessoa (para de chegar). Para ver de novo, clique em Ver câmera.",
                      },
                    }}
                  >
                    <Symbol size={18}>videocam_off</Symbol>
                  </button>
                </Show>
                <Show when={!isScreenShare() && watchingOthers().length}>
                  <span
                    style={{ display: "inline-flex" }}
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: () => (
                          <NameList
                            ids={watchingOthers()}
                            title={t`Watching`}
                          />
                        ),
                        aria: t`Watching`,
                      },
                    }}
                  >
                    <Symbol size={18}>visibility</Symbol>
                  </span>
                </Show>
                <Show when={isVideo() || isScreenShare()}>
                  <span
                    style={{ display: "inline-flex", cursor: "pointer" }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setStatsVisible((visible) => !visible);
                    }}
                    use:floating={{
                      tooltip: {
                        placement: "top",
                        content: t`Stream stats`,
                      },
                    }}
                  >
                    <Symbol size={18} fill={statsVisible()}>
                      info
                    </Symbol>
                  </span>
                </Show>
                {isScreenShare() ? (
                  <Show when={isScreenShareAudioUserMuted()}>
                    <Symbol
                      size={18}
                      color={
                        isScreenShareAudioUserMuted() === "by-user"
                          ? "var(--md-sys-color-error)"
                          : undefined
                      }
                    >
                      no_sound
                    </Symbol>
                  </Show>
                ) : (
                  <VoiceStatefulUserIcons
                    userId={participant.identity}
                    muted={isMuted()}
                    deafened={voice.isDeafened(participant.identity)}
                    camera={isVideo()}
                  />
                )}
              </Row>
            </OverlayInner>
          </Overlay>
        </Show>
      </div>
    </Show>
  );
}

export const tile = cva({
  base: {
    display: "grid",
    aspectRatio: "16/9",
    // Konkord: the speaking ring lights up instantly and fades out
    transition: "all .3s ease, width 0s, height 0s, outline-color .2s ease-out",
    borderRadius: "var(--borderRadius-lg)",
    width: "var(--vc-tile-width)",
    maxWidth: "calc(var(--vc-h) * 16 / 9)",
    cursor: "pointer",

    color: "var(--md-sys-color-on-surface)",
    // Konkord: the tile is the only box left, on the channel area itself
    background: "var(--md-sys-color-surface-container)",

    overflow: "hidden",
    outlineWidth: "3px",
    outlineStyle: "solid",
    outlineOffset: "-3px",
    outlineColor: "transparent",
  },
  variants: {
    speaking: {
      true: {
        outlineColor: "var(--konkord-speaking, #23a55a)",
        transition: "all .3s ease, width 0s, height 0s, outline-color 0s",
      },
    },
    focus: {
      true: {
        width: "auto",
        maxWidth: "none",
      },
    },
    video: {
      true: {},
    },
    fullscreen: {
      true: {
        minWidth: "20%",
      },
    },
    // Konkord: no video, just the picture (the ring goes around it)
    bare: {
      true: {
        background: "transparent",
        outlineColor: "transparent",
      },
    },
  },
  compoundVariants: [
    {
      video: [false],
      focus: [true],
      css: {
        height: "100%",
        maxHeight: "calc(var(--vc-w) * 9 / 16)",
      },
    },
    {
      video: [true],
      focus: [true],
      css: {
        aspectRatio: "auto",
      },
    },
  ],
});

const WAITING_TEXT = {
  connecting: "Conectando direto com quem transmite…",
  full: "Live cheia: quem transmite escolheu quantas pessoas assistem. Você entra assim que abrir uma vaga.",
  failed:
    "A rede não deixou conectar direto com quem transmite. Tentando de novo…",
  off: "Quem transmite desligou a conexão direta.",
  // Konkord: on its way through Stoat's voice server (rtc/stoatBackup.ts)
  // while the direct link keeps trying (it often wins)
  stoat:
    "A ligação direta está demorando: tentando de novo e, ao mesmo tempo, pelo servidor do Stoat. Vale a que chegar primeiro…",
};

const CAMERA_WAITING_TEXT = {
  connecting: "Conectando a câmera…",
  full: "Muita gente com a câmera: tentando de novo…",
  failed: "A rede não deixou conectar a câmera direto. Tentando de novo…",
  off: "Câmera indisponível.",
  stoat: "Conectando a câmera…",
};

/**
 * Konkord: a full stream, with our place in line
 * @param place 1: next to get in
 * @returns Text
 */
export function placeText(place: number) {
  return place === 1
    ? "Live cheia: você é o próximo da fila. Entra sozinho quando abrir uma vaga."
    : `Live cheia: você é o ${place}º da fila. Entra sozinho quando abrir uma vaga.`;
}

/**
 * Konkord: in place of a stream that hasn't arrived directly yet
 */
function DirectWaiting(props: {
  status?: "connecting" | "full" | "failed" | "off" | "stoat";
  camera?: boolean;
  /** Konkord: our place in the streamer's line (1: next) */
  place?: number;
}) {
  return (
    <div class={waiting}>
      <Symbol size={28}>
        {props.status === "full"
          ? "group"
          : props.status === "failed"
            ? "wifi_off"
            : "sync"}
      </Symbol>
      <span>
        {props.camera
          ? CAMERA_WAITING_TEXT[props.status ?? "connecting"]
          : props.status === "full" && props.place
            ? placeText(props.place)
            : WAITING_TEXT[props.status ?? "connecting"]}
      </span>
    </div>
  );
}

const waiting = css({
  gridArea: "1/1",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "var(--gap-sm)",
  padding: "var(--gap-lg)",
  textAlign: "center",
  fontSize: "14px",
  color: "#fff",
  background: "#111",
});

/**
 * Konkord: the name on a dark label at the bottom left of a tile
 */
const NameBadge = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    minWidth: 0,
    maxWidth: "100%",
    padding: "3px 8px",
    borderRadius: "6px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#fff",
    background: "#000000a6",
  },
});

const AvatarOnly = styled("div", {
  base: {
    gridArea: "1/1",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    // Konkord: the picture in the middle, as tall as half the tile; on a short
    // tile (a phone's) the name keeps its line below and the picture moves up
    // (it covered the name)
    gridTemplateRows:
      "minmax(0, 1fr) max(28px, min(max(52%, 64px), 100% - 36px)) minmax(36px, 1fr)",

    // TODO: Refactor the avatar component to be reactive later.
    // Konkord: big enough to see (and to watch an animated picture move)
    // (a small tile shrinks the picture, always round: a fixed minimum cut
    // it into a flat oval when the phone's tile was short)
    "& > *": {
      width: "auto !important",
      height: "100% !important",
      aspectRatio: "1",
      borderRadius: "50%",
      gridArea: "2/1",
    },

    // Konkord: who talks glows green, fading out at the edge;
    // a solid ring was taken for the picture's frame. Lit at once, it fades
    // away slowly. A layer of its own behind the picture, always drawn, and
    // only its opacity changes: the shadow itself fading was drawn again at
    // every frame, for as long as people talked. In 12 steps: not a new
    // picture at every frame of a fast screen
    isolation: "isolate",
    "&::after": {
      content: '""',
      zIndex: -1,
      gridArea: "2/1",
      height: "100%",
      aspectRatio: "1",
      borderRadius: "50%",
      pointerEvents: "none",
      boxShadow:
        "0 0 24px 10px color-mix(in srgb, var(--konkord-speaking, #23a55a) 85%, transparent), 0 0 60px 26px color-mix(in srgb, var(--konkord-speaking, #23a55a) 45%, transparent), 0 0 110px 46px color-mix(in srgb, var(--konkord-speaking, #23a55a) 20%, transparent)",
      opacity: 0,
      willChange: "opacity",
      transition: "opacity .9s steps(12)",
    },
  },
  variants: {
    speaking: {
      true: {
        "&::after": { opacity: 1, transition: "opacity .1s ease-out" },
      },
    },
  },
});

const Overlay = styled("div", {
  base: {
    minWidth: 0,
    gridArea: "1/1",

    padding: "var(--gap-md) var(--gap-lg)",
    paddingBottom: "calc(var(--gap-md) + var(--konkord-over-controls, 0px))",

    opacity: 1,
    display: "flex",
    alignItems: "end",
    flexDirection: "row",

    transition: "var(--transitions-fast) all",
    transitionTimingFunction: "ease",
  },
  variants: {
    showOnHover: {
      true: {
        opacity: 0,

        _groupHover: {
          opacity: 1,
        },
      },
      false: {
        opacity: 1,
      },
    },
    // Konkord: with only the picture, the name sits centred under it
    centered: {
      true: {
        justifyContent: "center",
        // (!important: OverlayInner's own first-child grow is more specific and
        // stretched it, leaving the name at the left under a centred picture)
        "& > *": { flexGrow: "0 !important" },
      },
    },
  },
  defaultVariants: {
    showOnHover: false,
  },
});

const OverlayInner = styled("div", {
  base: {
    minWidth: 0,

    display: "flex",
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",

    _first: {
      flexGrow: 1,
    },
  },
});

/**
 * Konkord: warns the streamer that their stream has no audio
 */
// a class on a plain element: the tooltip directive doesn't run on styled
// components; centred, the corner holds who is watching
const seeCamera = css({
  gridArea: "1/1",
  alignSelf: "end",
  justifySelf: "center",
  zIndex: 2,
  margin: "var(--gap-md)",
  marginBottom: "calc(var(--gap-md) + var(--konkord-over-controls, 0px))",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  padding: "6px 12px",
  borderRadius: "var(--borderRadius-full)",
  fontSize: "13px",
  fontWeight: 600,
  color: "var(--md-sys-color-on-primary)",
  background: "var(--md-sys-color-primary)",
  border: "none",
  cursor: "pointer",
  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
  transition: "transform 0.15s ease-out, filter 0.15s ease-out",
  "&:hover": { filter: "brightness(1.1)", transform: "translateY(-1px)" },
});

// Konkord: big enough for a finger, dark behind it to show on any picture
const closeCamera = css({
  // (above the video: a touch there hit the video, the phone tour)
  position: "relative",
  zIndex: 2,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "32px",
  height: "32px",
  padding: 0,
  border: "none",
  borderRadius: "var(--borderRadius-full)",
  color: "#fff",
  background: "rgba(0, 0, 0, 0.55)",
  cursor: "pointer",
  transition: "background 0.15s ease-out",
  "&:hover": { background: "rgba(0, 0, 0, 0.8)" },
});

const noAudioHint = css({
  gridArea: "1/1",
  alignSelf: "start",
  justifySelf: "center",
  zIndex: 1,
  margin: "var(--gap-md)",
  display: "flex",
  alignItems: "center",
  gap: "4px",
  padding: "4px 10px",
  borderRadius: "var(--borderRadius-full)",
  fontSize: "12px",
  color: "#fff",
  background: "#b3261ecc",
  cursor: "help",
});
