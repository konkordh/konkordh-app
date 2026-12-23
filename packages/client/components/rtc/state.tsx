import {
  Accessor,
  batch,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  JSX,
  on,
  onCleanup,
  Setter,
  untrack,
  useContext,
} from "solid-js";
import { Portal } from "solid-js/web";
import {
  RoomContext,
  TrackReferenceOrPlaceholder,
  useTracks,
} from "solid-livekit-components";

import { useLingui } from "@lingui/solid/macro";
import { Channel } from "@stoat/lib";
import {
  AudioProcessorOptions,
  ConnectionState,
  DisconnectReason,
  LocalAudioTrack,
  LocalTrackPublication,
  LocalVideoTrack,
  Participant,
  RemoteAudioTrack,
  Room,
  RoomEvent,
  ScreenShareCaptureOptions,
  ScreenSharePresets,
  Track,
  TrackEvent,
  TrackPublishOptions,
  VideoEncoding,
  VideoPresets,
} from "livekit-client";
import { ulid } from "ulid";

import { SoundController, useClient, useSound } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { setCallKeys } from "@revolt/keybinds/callKeys";
import { ModalController, useModals } from "@revolt/modal";
import { useState } from "@revolt/state";
import {
  CameraHeight,
  HIGH_FPS,
  isEconomyStream,
  NoiseSuppresionState,
  ScreenShareQualityName,
  startsAt30,
  streamViewerLimit,
  Voice as VoiceSettings,
} from "@revolt/state/stores/Voice";
import { useSnackbar } from "@revolt/ui/components/design/Snackbar";
import { VoiceCallCardContext } from "@revolt/ui/components/features/voice/callCard/VoiceCallCard";

import { Device, useDevice } from "@revolt/common";
import { hasAndroidScreenPlugin } from "@revolt/common/lib/browserSupport";
import { AfkMove } from "./AfkMove";
import {
  androidCallAvailable,
  androidCallOnHangup,
  androidCallStart,
  androidCallStop,
} from "./androidCall";
import {
  androidScreenHeight,
  PHONE_STREAM_HEIGHTS,
  setAndroidScreenHeight,
} from "./androidScreen";
import { AppAudio, appAudioSupported } from "./appAudio";
import { keepCallAlive } from "./backgroundKeeper";
import { cameraPreset } from "./cameraLimit";
import { InRoom } from "./components/InRoom";
import { RoomAudioManager } from "./components/RoomAudioManager";
import { activeDeafenKey, deafenPresses } from "./deafenKey";
import {
  type DirectCopy,
  type SendSample,
  appName,
  captureFps,
  DirectStreams,
  senderEncoder,
  sendRates,
} from "./directStream";
import { type DirectVoiceTrack, DirectVoice } from "./directVoice";
import { cleanMessage, errorReportsOn } from "./errorReports";
import { ForceUpdate } from "./ForceUpdate";
import { freeEndedTracks } from "./freeEnded";
import { forgetFriendsActivity } from "./friendsActivity";
import { callGames } from "./games/session";
import { installH264Hardware, prefersH264Encoding } from "./h264Hardware";
import { cameraWanted, withoutHiddenVideo } from "./hiddenVideo";
import { keepParameterSets } from "./keepParameterSets";
import {
  AgeRequiredError,
  konkordVoice,
  UpdateRequiredError,
  VoiceProvider,
  VoiceServerFullError,
} from "./konkordVoice";
import { type MediaKind, mayPublish, mediaError, refused } from "./mediaError";
import {
  applyVoiceMove,
  MOVE_ATTRIBUTE,
  readMove,
  roomOfToken,
} from "./memberMove";
import { leftConversation, peopleChannel } from "./peopleCall";
import {
  type PushToTalkReach,
  pushToTalkDropsOnBlur,
  toPushToTalkReach,
} from "./pushToTalkReach";
import { reconnectWait } from "./reconnectWait";
import { BACK_MS, othersIn, ring, rings } from "./ringing";
import { isPerson, KONKORD_ROBOTS } from "./robots";
import { onScreenLost, sameSource } from "./screenBack";
import { setSenderEncoding } from "./senderEncoding";
import { BannerStack, SessionRestore } from "./SessionRestore";
import { soundboard } from "./soundboard";
import { BACKUP_BITRATE, StoatBackup } from "./stoatBackup";
import { StoatBridge } from "./stoatBridge";
import { joinStoatCall } from "./stoatJoin";
import { STREAM_BITRATES } from "./streamBitrates";
import {
  ALIVE_EVERY_MS,
  clearStreamAlive,
  clearStreamDied60,
  deathCause,
  deathMessage,
  gpuName,
  markStreamAlive,
  RAISE_AFTER_MS,
  STILL_RUNNING_MS,
  streamDied60,
  streamMarkFresh,
  streamRaisesBack,
  takeStreamDeath,
  trust60After,
} from "./streamCrash";
import { StreamCrashNotice } from "./StreamCrashNotice";
import { StreamEase } from "./streamEase";
import { StreamEaseNotice } from "./StreamEaseNotice";
import { FitLevel } from "./streamFit";
import { StreamFitNotice } from "./StreamFitNotice";
import {
  cardBusy,
  STREAM_INFO_IDLE_MS,
  streamInfoChanged,
} from "./streamInfo";
import { previewLoop } from "./streamPreview";
import { StreamWaitNotice } from "./StreamWaitNotice";
import { knownUpload, uploadBudget } from "./uploadSpeed";
import {
  type VoiceCounters,
  VOICE_WINDOW_MS,
  VoiceReports,
  voiceSummary,
  voiceWindow,
} from "./voiceHealth";
import { preloadDpdfnet, VoiceProcessor } from "./VoiceProcessor";

type State =
  "READY" | "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "RECONNECTING";

export type VoiceLayout = "fullscreen" | "expanded" | "collapsed" | undefined;

/**
 * Konkord: audio quality on our voice server (Stoat's servers keep their own limits)
 */
// 96 kbps like Discord's voice (its log on a test PC: target
// bitrate 96000); with RED and silence skipped, a few people talking cost the
// server little
const KONKORD_MIC_AUDIO = { maxBitrate: 96_000 };

/** Konkord: the first-time microphone test was done (or skipped) here */
const MIC_CHECKED_KEY = "konkord.micChecked";

/**
 * Konkord: whether the first-time microphone test was done (or skipped);
 * without storage it counts as done, so nobody is asked on every call
 * @returns Done
 */
export function micChecked() {
  try {
    return localStorage.getItem(MIC_CHECKED_KEY) === "1";
  } catch {
    return true;
  }
}

/**
 * Konkord: remember that the first-time microphone test was done (or skipped)
 */
export function setMicChecked() {
  try {
    localStorage.setItem(MIC_CHECKED_KEY, "1");
  } catch {
    // storage unavailable: asked again next time
  }
}

/**
 * Konkord: people who get someone's camera directly (the whole call, a
 * small group); one encode serves them all (see sharedEncode.ts)
 */
const MAX_CAMERA_VIEWERS = 9;
/** Konkord: a screen capture ending by itself this soon is reported as a failure */
const CAPTURE_ENDED_EARLY_MS = 15_000;
/** Konkord: a whole screen's capture ending by itself this soon is the
 * computer failing to capture, not the person */
const SCREEN_CAPTURE_FAILED_MS = 3_000;
/** Waits before each try at a screen whose capture ended (Windows is still
 * arranging the screens), and how many captures brought back in a minute */
const SCREEN_BACK_MS = [500, 1_500, 3_000, 5_000];
const SCREEN_BACK_LIMIT = 5;

/**
 * Konkord: participant attribute listing whose screen shares they are watching
 */
const WATCHING_ATTRIBUTE = "konkord.watching";

/**
 * Konkord: a stream watched when it ended is watched again on its own if it
 * comes back within this long (the streamer stopped and started again)
 */
const REWATCH_MS = 60_000;
/** Konkord: our door to Stoat's call shut this long, with someone only there: said */
const STOAT_UNHEARD_AFTER_MS = 15_000;

/**
 * Konkord: participant attribute with what the streamer is actually sending
 */
const STREAM_ATTRIBUTE = "konkord.stream";

/**
 * Konkord: participant attribute set while deafened ("1"), so others see it
 */
export const DEAFENED_ATTRIBUTE = "konkord.deafened";
const STREAM_INFO_MS = 3000;

/**
 * Konkord: stream resolution (height) and frame rate picked while streaming
 */
export type StreamFormat = {
  height: 720 | 1080 | 1440;
  fps: 30 | typeof HIGH_FPS;
};

/**
 * Konkord: a stream's picks in the desktop app (screen or window, quality, audio)
 */
export type ShareChoice = {
  source: string;
  /** a whole screen's own id (desktop app 0.3.35), see sameSource */
  display?: string;
  quality: ScreenShareQualityName;
  audio: boolean;
};

const QUALITY_FORMATS: Partial<Record<ScreenShareQualityName, StreamFormat>> = {
  low: { height: 720, fps: 30 },
  low60: { height: 720, fps: HIGH_FPS },
  high: { height: 1080, fps: 30 },
  hd60: { height: 1080, fps: HIGH_FPS },
  ultra30: { height: 1440, fps: 30 },
  ultra: { height: 1440, fps: HIGH_FPS },
};

/**
 * Konkord: the quality options as the stream pickers show them: resolution
 * and frame rate, when the option has them (the text mode has neither)
 */
function pickerQualities(
  qualities: Partial<Record<ScreenShareQualityName, ScreenShareQuality>>,
) {
  return Object.keys(qualities).map((k) => {
    const name = k as ScreenShareQualityName;
    return {
      name: k,
      fullName: qualities[name]!.fullName,
      ...QUALITY_FORMATS[name],
    };
  });
}
// Konkord: when a stream's preview is made and sent: see streamPreview.ts
// (only while someone looks at it)
const THUMBNAIL_WIDTH = 480;

/**
 * Konkord: what a streamer reports about their outgoing stream
 */
export type StreamInfo = {
  /** Sent resolution and frame rate */
  width: number;
  height: number;
  fps: number;
  /** Encoder target bitrate (bits per second) */
  bitrate: number;
  /** Why the browser lowered quality: cpu, bandwidth, other or none */
  limit: string;
  /** Upload packet loss reported by the server (0..1) */
  loss: number;
  /** Chosen quality option and what the screen capture itself delivers */
  quality?: string;
  capture?: string;
  /** Viewers getting the stream straight from the streamer */
  direct?: number;
  /** Encoded on the GPU / integrated graphics (false: on the processor) */
  hardware?: boolean;
  /** Frames per second the screen capture delivers, and the chosen rate */
  captureFps?: number;
  targetFps?: number;
  /** Their graphics card is busy, frames take too long (streamInfo.ts) */
  busy?: boolean;
  /** The copy for the voice server is being sent (false: nobody there) */
  server?: boolean;
  /** Whole video upload of the stream, bits per second */
  upload?: number;
};

/**
 * Konkord: call chat, only delivered to people connected to the call
 */
const CALL_CHAT_TOPIC = "konkord.chat";
/**
 * Konkord: how long after the server takes us out a move's entry to the new
 * call still counts (and "you left this call" waits)
 */
const MOVED_AFTER_REMOVED_MS = 3000;
const CALL_CHAT_MAX_MESSAGES = 200;
/** Konkord: no call for this long ends the Android app's call service */
const ANDROID_CALL_END_MS = MOVED_AFTER_REMOVED_MS + 1000;
const CALL_CHAT_MAX_LENGTH = 2000;

export type CallMessage = {
  id: string;
  from: string;
  text: string;
  at: number;
};

const watchingOf = (participant: Participant) =>
  (participant.attributes[WATCHING_ATTRIBUTE] ?? "").split(",").filter(Boolean);
const KONKORD_STREAM_AUDIO = { maxBitrate: 128_000 };

/**
 * Konkord: stream sound on our voice server, stereo and never cut on silence
 */
const KONKORD_STREAM_AUDIO_OPTIONS: TrackPublishOptions = {
  audioPreset: KONKORD_STREAM_AUDIO,
  forceStereo: true,
  dtx: false,
  red: false,
};

/**
 * Konkord: a device switch taking longer than this no longer holds the next ones
 */
const DEVICE_SWITCH_TIMEOUT_MS = 8000;

/**
 * Konkord: wait for device changes to settle (Bluetooth profile switches fire several)
 */
const DEVICE_CHANGE_DEBOUNCE_MS = 1000;

/**
 * Konkord: how often a call on our voice server re-checks access with the
 * gateway (it removes people not re-checked within 5.5 min)
 */
const REVALIDATE_MS = 2 * 60_000;

/**
 * Konkord: getDisplayMedia rejected because the picker was closed (browser:
 * NotAllowedError, desktop app denying the request: AbortError)
 */
function isCancelledCapture(error: unknown) {
  const { name, message } = (error ?? {}) as {
    name?: string;
    message?: string;
  };
  return (
    name === "NotAllowedError" ||
    name === "AbortError" ||
    /permission denied|invalid capture constraints|cancel/i.test(message ?? "")
  );
}

/**
 * Konkord: the settings page is waiting for a key to use for push to talk
 */
const [recordingPushToTalkKey, setRecordingPushToTalkKey] = createSignal(false);
export { recordingPushToTalkKey, setRecordingPushToTalkKey };

/**
 * Konkord: how far the desktop app hears the push to talk key (see
 * pushToTalkReach.ts). undefined: a browser, or an older app, which never said
 */
const [pushToTalkReach, setPushToTalkReach] = createSignal<PushToTalkReach>();
export { pushToTalkReach };

/**
 * Konkord: reconnecting to our voice server this long means it's down, not a
 * network blip: the call moves to Stoat's (and comes back once ours is healthy)
 */
const KONKORD_RECONNECT_GIVE_UP_MS = 8000;

/**
 * Konkord: ...unless our voice server answers when asked: then the trouble is
 * on the way here (his internet out for 8 s carried him alone
 * to Stoat's call, where he heard nobody, and the robot told him to use
 * Konkordh). The call keeps trying ours, asking again this often, for this
 * long at most
 */
const KONKORD_RECONNECT_RECHECK_MS = 4000;
const KONKORD_RECONNECT_HOLD_MS = 20_000;

/**
 * Konkord: the link to our call lost for good while our server answers: the
 * call joins ours again once, not again within this time (Stoat's then)
 */
const KONKORD_REJOIN_EVERY_MS = 120_000;

/**
 * Konkord: the mic stays open this long after the push to talk key is released
 */
const PUSH_TO_TALK_RELEASE_MS = 200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Konkord: the microphone's capture itself. LiveKit's `mediaStreamTrack` is
 * what goes out, the sound after our processing (VoiceProcessor), which stays
 * "live" when the capture behind it has ended: asked there, an ended
 * microphone was never noticed
 */
function microphoneCapture(track?: { mediaStreamTrack: MediaStreamTrack }) {
  return (
    (track as { _mediaStreamTrack?: MediaStreamTrack } | undefined)
      ?._mediaStreamTrack ?? track?.mediaStreamTrack
  );
}

/**
 * Konkord: whether the browser lists a device called "default" for this kind
 * (Chromium does; Firefox and Safari list only the real ones). Yes when no
 * device of the kind can be read at all (no permission yet)
 */
async function hasDefaultDevice(kind: MediaDeviceKind) {
  const devices = (
    await navigator.mediaDevices
      .enumerateDevices()
      .catch(() => [] as MediaDeviceInfo[])
  ).filter((device) => device.kind === kind && device.deviceId);
  return (
    !devices.length || devices.some((device) => device.deviceId === "default")
  );
}

type ScreenShareQuality = Required<
  Pick<ScreenShareCaptureOptions, "contentHint" | "resolution">
> & {
  name: ScreenShareQualityName;
  fullName: string;
  encoding: VideoEncoding;
};

/**
 * Voice call state and controls
 */
export class Voice {
  #settings: VoiceSettings;

  channel: Accessor<Channel | undefined>;
  #setChannel: Setter<Channel | undefined>;

  room: Accessor<Room | undefined>;
  #setRoom: Setter<Room | undefined>;

  /** The call's tiles (Konkord: minus the video the viewer left out) */
  vidTracks: Accessor<TrackReferenceOrPlaceholder[]>;
  /** Konkord: every camera and stream in the call, whoever sees them */
  #everyVidTrack: Accessor<TrackReferenceOrPlaceholder[]> = () => [];

  state: Accessor<State>;
  #setState: Setter<State>;

  deafen: Accessor<boolean>;
  microphone: Accessor<boolean>;

  video: Accessor<boolean>;
  #setVideo: Setter<boolean>;

  screenshare: Accessor<boolean>;
  #setScreenshare: Setter<boolean>;

  layout: Accessor<VoiceLayout>;
  #setLayout: Setter<VoiceLayout>;

  focusId: Accessor<string | undefined>;
  #setFocus: Setter<string | undefined>;

  showBar: Accessor<boolean>;
  #setShowBar: Setter<boolean>;

  private sound: SoundController;
  private device: Device;

  private openModal;

  /**
   * Konkord: the server took us out of the call (set by VoiceContext to say so)
   */
  onRemoved?: () => void;

  /** Konkord: whether this user is a user of ours (set by the provider) */
  isFriend: (id: string) => boolean = () => false;
  /**
   * Konkord: whether Stoat shows this account in a call other than this
   * channel's (set by VoiceContext; unknown counts as yes). In this same
   * channel's call it is let through: a leftover of ours, or Stoat's own app
   * on another device in the very same call, which Stoat's app itself would
   * push out too
   */
  inStoatCallElsewhere: (channelId: string) => boolean = () => true;
  /**
   * Konkord: the call the server just took us out of: a move on Stoat's
   * voice server may take us out before its entry to the new call arrives
   * (movedTo), and then "you left this call" isn't said
   */
  #removedFrom?: { channel: Channel; at: number };
  /**
   * Konkord: this connection is a switch from another call (clicked, dragged
   * or moved by someone): one sound of its own, not the leave + join pair
   */
  #switchedCall = false;
  private config;
  private limits;
  private screenShareTracks: Set<string>;
  private voiceProcessor?: VoiceProcessor;
  // Konkord: the light one, the call card's button turned the
  // heaviest (AI max) on for someone who never picked it
  #lastNoiseSuppression: NoiseSuppresionState = "enhanced";

  /**
   * Konkord: which infrastructure the current call runs on
   */
  provider: Accessor<VoiceProvider | undefined>;
  #setProvider: Setter<VoiceProvider | undefined>;
  #getAuthHeader: () => [string, string];

  /**
   * Konkord: bumped on every connect / disconnect so stale async work can tell it was superseded
   */
  #connectGen = 0;
  /** Konkord: the channel a join is waiting for the age answer for (see connect) */
  #askingAgeFor?: string;

  /**
   * Konkord: identities whose screen share we are watching
   */
  watching: Accessor<ReadonlySet<string>>;
  #setWatching: Setter<ReadonlySet<string>>;

  /**
   * Konkord: screen shares sent straight to the first viewers (peer to peer)
   */
  #direct: Accessor<DirectStreams | undefined>;
  #setDirect: Setter<DirectStreams | undefined>;
  /** Konkord: streams we can't get directly, through Stoat (stoatBackup.ts) */
  #backup: Accessor<StoatBackup | undefined>;
  /** Konkord (one call): voices to and from Stoat's app */
  #bridge: Accessor<StoatBridge | undefined>;
  #setBridge: Setter<StoatBridge | undefined>;
  /**
   * Konkord: someone is only on Stoat's app and our door to
   * Stoat's call has been shut a while (joining again, refused): they don't
   * hear us yet
   */
  stoatUnheard: Accessor<boolean>;
  #setStoatUnheard: Setter<boolean>;
  /**
   * Konkord: the voice server of Stoat that answers first, kept 10
   * minutes: a copy through Stoat joins without asking all of them first
   */
  #stoatNode?: { at: number; node: Promise<string | undefined> };

  #pickStoatNode() {
    const now = Date.now();
    if (this.#stoatNode && now - this.#stoatNode.at < 10 * 60_000)
      return this.#stoatNode.node;
    const node = Promise.any(
      this.config.features.livekit.nodes.map(async (node) => {
        await fetch(node.public_url.replace("wss", "https"), {
          signal: AbortSignal.timeout(3000),
        });
        return node.name;
      }),
    ).catch(() => undefined);
    const picked = { at: now, node };
    this.#stoatNode = picked;
    // (none answered: asked again next time)
    void node.then((name) => {
      if (!name && this.#stoatNode === picked) this.#stoatNode = undefined;
    });
    return node;
  }

  #setBackup: Setter<StoatBackup | undefined>;
  /** Konkord: our stream lowered for the upload (see StreamFit) */
  streamFit: Accessor<FitLevel | undefined>;
  #setStreamFit: Setter<FitLevel | undefined>;
  /**
   * Konkord: how fast this computer's internet sends, in bits per second
   * (measured when a stream starts, uploadSpeed.ts): a stream uses up to 70 %
   */
  #uploadBps?: number;
  /** Konkord: our stream started at 30 FPS after one at 60 froze the app */
  streamHeldTo30: Accessor<boolean>;
  #setStreamHeldTo30: Setter<boolean>;
  /** Konkord: a call waiting for the first-time microphone test */
  askMicCheck: Accessor<Channel | undefined>;
  #setAskMicCheck: Setter<Channel | undefined>;
  /** Konkord: cameras, also straight between computers on our voice server */
  #directCam: Accessor<DirectStreams | undefined>;
  #setDirectCam: Setter<DirectStreams | undefined>;
  /** Konkord: voice straight between people whose way to the server is long */
  #directVoice: Accessor<DirectVoice | undefined>;
  #setDirectVoice: Setter<DirectVoice | undefined>;
  #attributesVersion: Accessor<number>;
  #bumpAttributes: () => void;
  #myViewers = new Set<string>();

  /**
   * Konkord: messages of the call chat (not stored anywhere, only for the people connected)
   */
  callMessages: Accessor<CallMessage[]>;
  #setCallMessages: Setter<CallMessage[]>;

  /**
   * Konkord: the call chat stays closed until opened; messages from others that
   * arrive while it is closed are counted
   */
  callChatOpen: Accessor<boolean>;
  #setCallChatOpen: Setter<boolean>;
  /**
   * Konkord: in a call of a Stoat group, the voice channel's
   * own messages beside the call are hidden (the call's chat button)
   */
  channelChatHidden: Accessor<boolean>;
  #setChannelChatHidden: Setter<boolean>;
  callChatUnread: Accessor<number>;
  /** how many call chats are on screen right now (open but on another page = 0) */
  #callChatViews = 0;
  #setCallChatUnread: Setter<number>;

  /**
   * Konkord: microphone test (hear yourself) while muted in the call
   */
  micTest: Accessor<MediaStream | undefined>;
  #setMicTest: Setter<MediaStream | undefined>;
  #micTestRestoreMic = false;
  /**
   * Konkord: push to talk key held right now (released a moment after letting go)
   */
  pushToTalkHeld: Accessor<boolean>;
  #setPushToTalkHeld: Setter<boolean>;
  #pushToTalkRelease?: ReturnType<typeof setTimeout>;
  /**
   * Konkord: push to mute key held right now (released a moment after letting go)
   */
  pushToMuteHeld: Accessor<boolean>;
  #setPushToMuteHeld: Setter<boolean>;
  #pushToMuteRelease?: ReturnType<typeof setTimeout>;
  /**
   * Konkord: raw capture and processor behind each mic test stream
   */
  #micTestParts = new WeakMap<
    MediaStream,
    { raw: MediaStream; processor: VoiceProcessor }
  >();

  /**
   * Konkord: output device the call actually plays on (set once the switch finished)
   */
  outputDevice: Accessor<string>;
  #setOutputDevice: Setter<string>;
  /**
   * Konkord: bumped when the system default output changes, so audio playing
   * on "default" is recreated on the new device
   */
  outputEpoch: Accessor<number>;
  #setOutputEpoch: Setter<number>;
  /**
   * Konkord: device switches run one at a time, in the order they were asked for
   */
  #deviceQueue: Promise<void> = Promise.resolve();
  /**
   * Konkord: label of the "default" device per kind, to notice the system default changing
   */
  #defaultLabels: Partial<Record<MediaDeviceKind, string>> = {};
  #deviceChangeTimer?: ReturnType<typeof setTimeout>;
  #deviceChangeGen = 0;
  #micTestPending = false;
  #micTestGen = 0;
  #streamQuality?: string;

  /**
   * Konkord: quality of our running screen share
   */
  streamQuality: Accessor<ScreenShareQualityName | undefined>;
  #setStreamQuality: Setter<ScreenShareQualityName | undefined>;
  /**
   * Konkord: what was picked for the last stream in the desktop app (screen
   * or window, quality, audio), to start it again by itself after a reload
   */
  lastShare: Accessor<ShareChoice | undefined>;
  #setLastShare: Setter<ShareChoice | undefined>;

  /**
   * Konkord: resolution and frame rate of our running stream ("text" for text mode)
   */
  streamFormat: Accessor<StreamFormat | "text" | undefined>;
  #setStreamFormat: Setter<StreamFormat | "text" | undefined>;
  /**
   * Konkord: counts the changes of size / frame rate made on our running
   * capture; our own preview draws anew at each (OwnStreamPreview)
   */
  streamReshaped: Accessor<number>;
  #setStreamReshaped: Setter<number>;

  /**
   * Konkord: our stream went from 60 to 30 FPS by itself, the computer
   * couldn't keep up (streamEase.ts); the size it kept, while it shows
   */
  streamEased: Accessor<number | undefined>;
  #setStreamEased: Setter<number | undefined>;
  #ease = new StreamEase();

  /**
   * Konkord: the browser blocked audio playback until the user interacts with the page
   */
  audioBlocked: Accessor<boolean>;
  #setAudioBlocked: Setter<boolean>;

  /**
   * Konkord desktop: the sound of single programs in our stream
   */
  readonly appAudio: AppAudio;

  constructor(
    voiceSettings: VoiceSettings,
    modals: ModalController,
    sound: SoundController,
    device: Device,
    getAuthHeader: () => [string, string],
  ) {
    this.#settings = voiceSettings;
    // Konkord: H.264 encoded on the GPU instead of the processor where possible
    installH264Hardware();
    this.sound = sound;
    this.device = device;
    this.#getAuthHeader = getAuthHeader;
    konkordVoice.setAuth(getAuthHeader);
    this.appAudio = new AppAudio((key) => voiceSettings.isStreamAppOff(key));

    const [provider, setProvider] = createSignal<VoiceProvider>();
    this.provider = provider;
    this.#setProvider = setProvider;

    const [watching, setWatching] = createSignal<ReadonlySet<string>>(
      new Set(),
    );
    this.watching = watching;
    this.#setWatching = setWatching;

    [this.#direct, this.#setDirect] = createSignal<DirectStreams>();
    [this.#backup, this.#setBackup] = createSignal<StoatBackup>();
    [this.#bridge, this.#setBridge] = createSignal<StoatBridge>();
    [this.stoatUnheard, this.#setStoatUnheard] = createSignal(false);
    [this.streamFit, this.#setStreamFit] = createSignal<FitLevel>();
    [this.streamHeldTo30, this.#setStreamHeldTo30] = createSignal(false);
    [this.#directCam, this.#setDirectCam] = createSignal<DirectStreams>();
    [this.#directVoice, this.#setDirectVoice] = createSignal<DirectVoice>();
    const [askMicCheck, setAskMicCheck] = createSignal<Channel>();
    this.askMicCheck = askMicCheck;
    this.#setAskMicCheck = setAskMicCheck;

    const [streamQuality, setStreamQuality] =
      createSignal<ScreenShareQualityName>();
    this.streamQuality = streamQuality;
    this.#setStreamQuality = setStreamQuality;
    const [lastShare, setLastShare] = createSignal<ShareChoice>();
    this.lastShare = lastShare;
    onScreenLost((ended) => this.#bringScreenBack(ended));
    this.#setLastShare = setLastShare;

    const [streamFormat, setStreamFormat] = createSignal<
      StreamFormat | "text"
    >();
    this.streamFormat = streamFormat;
    this.#setStreamFormat = setStreamFormat;
    const [streamReshaped, setStreamReshaped] = createSignal(0);
    this.streamReshaped = streamReshaped;
    this.#setStreamReshaped = setStreamReshaped;
    [this.streamEased, this.#setStreamEased] = createSignal<number>();

    const [audioBlocked, setAudioBlocked] = createSignal(false);
    this.audioBlocked = audioBlocked;
    this.#setAudioBlocked = setAudioBlocked;

    const [callMessages, setCallMessages] = createSignal<CallMessage[]>([]);
    this.callMessages = callMessages;
    this.#setCallMessages = setCallMessages;

    const [callChatOpen, setCallChatOpen] = createSignal(false);
    this.callChatOpen = callChatOpen;
    this.#setCallChatOpen = setCallChatOpen;
    const [channelChatHidden, setChannelChatHidden] = createSignal(false);
    this.channelChatHidden = channelChatHidden;
    this.#setChannelChatHidden = setChannelChatHidden;

    const [callChatUnread, setCallChatUnread] = createSignal(0);
    this.callChatUnread = callChatUnread;
    this.#setCallChatUnread = setCallChatUnread;

    const [outputDevice, setOutputDevice] = createSignal(
      voiceSettings.preferredAudioOutputDevice ?? "default",
    );
    this.outputDevice = outputDevice;
    this.#setOutputDevice = setOutputDevice;

    const [pushToTalkHeld, setPushToTalkHeld] = createSignal(false);
    this.pushToTalkHeld = pushToTalkHeld;
    this.#setPushToTalkHeld = setPushToTalkHeld;

    const [pushToMuteHeld, setPushToMuteHeld] = createSignal(false);
    this.pushToMuteHeld = pushToMuteHeld;
    this.#setPushToMuteHeld = setPushToMuteHeld;

    const [outputEpoch, setOutputEpoch] = createSignal(0);
    this.outputEpoch = outputEpoch;
    this.#setOutputEpoch = setOutputEpoch;

    const [micTest, setMicTest] = createSignal<MediaStream>();
    this.micTest = micTest;
    this.#setMicTest = setMicTest;

    const [attributesVersion, setAttributesVersion] = createSignal(0);
    this.#attributesVersion = attributesVersion;
    this.#bumpAttributes = () => setAttributesVersion((v) => v + 1);

    const [channel, setChannel] = createSignal<Channel>();
    this.channel = channel;
    this.#setChannel = setChannel;

    const [room, setRoom] = createSignal<Room>();
    this.room = room;
    this.#setRoom = setRoom;

    this.vidTracks = () => [];

    const [state, setState] = createSignal<State>("READY");
    this.state = state;
    this.#setState = setState;

    this.deafen = () => voiceSettings.deafen;
    this.microphone = () => voiceSettings.micOn && !voiceSettings.deafen;

    const [video, setVideo] = createSignal(false);
    this.video = video;
    this.#setVideo = setVideo;

    const [screenshare, setScreenshare] = createSignal(false);
    this.screenshare = screenshare;
    this.#setScreenshare = setScreenshare;

    const [layout, setLayout] = createSignal<VoiceLayout>();
    this.layout = layout;
    this.#setLayout = setLayout;

    const [focus, setFocus] = createSignal<string>();
    this.focusId = focus;
    this.#setFocus = setFocus;

    const [showBar, setShowBar] = createSignal(true);
    this.showBar = showBar;
    this.#setShowBar = setShowBar;

    const inst = useInstance();
    this.config = inst.config;
    this.limits = inst.limits;
    this.openModal = modals.openModal;

    this.screenShareTracks = new Set();

    // Setup settings listeners
    this.settingsListeners();
    this.pushToTalkListeners();
    this.konkordListeners();
  }

  /**
   * Konkord: move calls back to our voice server once it is healthy again.
   * Calls with camera or screen share are left alone so streams aren't cut.
   */
  private konkordListeners() {
    // Konkord: Android app: foreground service while in a call (androidCall.ts)
    if (androidCallAvailable()) {
      androidCallOnHangup(() => this.disconnect());
      // (a move leaves one call and joins the next: the service goes on, with
      // the app in the background Android refuses to start it again)
      let ending: ReturnType<typeof setTimeout> | undefined;
      createEffect(
        on(this.channel, (channel) => {
          clearTimeout(ending);
          if (channel) androidCallStart(channel.name ?? "");
          else ending = setTimeout(androidCallStop, ANDROID_CALL_END_MS);
        }),
      );
    }

    // The programs' sound ends with the stream (or the call)
    createEffect(
      on(
        [this.room, this.screenshare, this.state],
        ([room, sharing, state]) => {
          if (!room || !sharing || state === "DISCONNECTED") {
            void this.appAudio.stop();
          }
          // ask the desktop app early, sharing only waits a moment for it
          if (room) void appAudioSupported();
        },
      ),
    );

    // Konkord: when the voice goes bad, a note to our server saying whose
    // side it is (sending, receiving, one person), in ranges (voiceHealth.ts)
    createEffect(() => {
      const room = this.room();
      if (!room) return;
      const reports = new VoiceReports();
      let previous: VoiceCounters | undefined;
      let alive = true;

      const read = async (): Promise<VoiceCounters> => {
        const counters: VoiceCounters = { at: Date.now(), remotes: {} };
        const mic = room.localParticipant.getTrackPublication(
          Track.Source.Microphone,
        )?.track;
        if (mic instanceof LocalAudioTrack && mic.sender) {
          const report = await mic.sender.getStats().catch(() => undefined);
          report?.forEach((entry) => {
            if (entry.type === "remote-inbound-rtp") {
              if (typeof entry.packetsLost === "number")
                counters.sentLost = entry.packetsLost;
              if (typeof entry.roundTripTime === "number")
                counters.rtt = entry.roundTripTime * 1000;
              if (typeof entry.jitter === "number")
                counters.jitter = entry.jitter * 1000;
            } else if (
              entry.type === "outbound-rtp" &&
              typeof entry.packetsSent === "number"
            ) {
              counters.sent = entry.packetsSent;
            }
          });
        }
        for (const participant of room.remoteParticipants.values()) {
          const track = participant.getTrackPublication(
            Track.Source.Microphone,
          )?.track;
          if (!(track instanceof RemoteAudioTrack)) continue;
          const stats = await track.getReceiverStats().catch(() => undefined);
          if (stats?.packetsReceived === undefined) continue;
          counters.remotes[`${participant.identity}:${track.sid}`] = {
            got: stats.packetsReceived,
            lost: stats.packetsLost ?? 0,
          };
        }
        counters.signalRtt = room.engine?.client?.rtt || undefined;
        return counters;
      };

      const timer = setInterval(async () => {
        if (this.room() !== room || this.state() !== "CONNECTED") {
          previous = undefined;
          return;
        }
        const now = await read();
        if (!alive) return;
        const before = previous;
        previous = now;
        if (!before || !errorReportsOn()) return;
        const heard = voiceWindow(before, now);
        // talking directly (directVoice.ts): the round trip to the server
        // isn't what they hear
        heard.direct = !!untrack(() => this.#directVoice());
        if (!reports.shouldSend(heard, now.at)) return;
        konkordVoice.reportError({
          kind: "error",
          name: "VoiceHealth",
          message: voiceSummary(heard, {
            server: untrack(() => this.provider()),
            hidden: document.hidden,
          }),
        });
      }, VOICE_WINDOW_MS);
      onCleanup(() => {
        alive = false;
        clearInterval(timer);
      });
    });

    // Konkord: a stream the direct link gave up on comes
    // through Stoat; the direct picture, when it comes, takes over
    createEffect(() => {
      const backup = this.#backup();
      const direct = this.#direct();
      if (!backup || !direct) return;
      const ours = this.provider() === "konkord";
      const watching = ours ? this.watching() : new Set<string>();
      const want = [...watching].map((identity) => ({
        identity,
        direct: !!direct.stream(identity),
        // (or known not to connect: asked at once)
        failed:
          direct.status(identity) === "failed" || direct.unlikely(identity),
      }));
      untrack(() => {
        for (const { identity, direct: came, failed } of want)
          if (came)
            backup.directCame(identity, () => !!direct.stream(identity));
          else if (failed) backup.need(identity);
        for (const identity of backup.asking())
          if (!watching.has(identity)) backup.done(identity);
      });
    });

    // Konkord: streaming on our server while someone on
    // Stoat's own app is in Stoat's call of this channel (not in ours: Stoat's
    // list has our people who are there too), our stream goes up there for
    // them (stoatBackup.ts setAudience; conversations too since)
    createEffect(() => {
      const backup = this.#backup();
      const channel = this.channel();
      if (!backup) return;
      const streaming =
        this.provider() === "konkord" && this.screenshare() && !!channel;
      const onStoat = streaming ? [...channel!.voiceParticipants.keys()] : [];
      untrack(() => {
        const room = this.room();
        const me = room?.localParticipant.identity;
        backup.setAudience(
          onStoat.some(
            (id) =>
              isPerson(id) && id !== me && !room?.remoteParticipants.has(id),
          ),
        );
      });
    });

    // Konkord (one call): in our call on our server, also in
    // the channel's call on Stoat's, for people on Stoat's own app to see us
    // and talk with us (stoatBridge.ts)
    createEffect(() => {
      const backup = this.#backup();
      if (!backup) return;
      const present =
        this.provider() === "konkord" && this.state() === "CONNECTED";
      untrack(() => backup.setPresent(present));
    });

    // Konkord: said in the call when someone only on Stoat's
    // app doesn't hear us for a while (see stoatUnheard)
    createEffect(() => {
      const bridge = this.#bridge();
      const channel = this.channel();
      const shut =
        !!bridge &&
        !bridge.connected() &&
        !!channel &&
        this.provider() === "konkord" &&
        this.state() === "CONNECTED" &&
        [...channel.voiceParticipants.keys()].some((id) => {
          const room = untrack(() => this.room());
          return (
            isPerson(id) &&
            id !== room?.localParticipant.identity &&
            !room?.remoteParticipants.has(id)
          );
        });
      if (!shut) return this.#setStoatUnheard(false);
      const timer = setTimeout(
        () => this.#setStoatUnheard(true),
        STOAT_UNHEARD_AFTER_MS,
      );
      onCleanup(() => clearTimeout(timer));
    });

    // Konkord: streaming on our server, Stoat's voice server is
    // picked now, for a copy through Stoat to start sooner (stoatBackup.ts)
    createEffect(() => {
      if (this.provider() === "konkord" && this.screenshare())
        untrack(() => void this.#pickStoatNode());
    });

    // Share what our stream is actually sending so viewers can tell whose side has problems
    createEffect(() => {
      const room = this.room();
      if (!room || !this.screenshare() || this.provider() !== "konkord") return;

      let previous: { sent: number; lost: number } | undefined;
      let serverSample: SendSample | undefined;
      // Konkord: what went out last (see streamInfoChanged)
      let lastSent: { info: StreamInfo; at: number } | undefined;
      let easeShape = untrack(() => this.streamReshaped());
      let alive = true;
      const timer = setInterval(async () => {
        const track = room.localParticipant.getTrackPublication(
          Track.Source.ScreenShare,
        )?.videoTrack;
        if (!(track instanceof LocalVideoTrack)) return;

        const layers = await track.getSenderStats().catch(() => []);
        const encoder = await senderEncoder(track.sender);
        const capture = await captureFps(track.sender);
        if (!alive) return;
        const top = layers.sort(
          (a, b) => (b.frameWidth ?? 0) - (a.frameWidth ?? 0),
        )[0];
        if (!top) return;

        // with everyone watching directly the server copy is paused, the
        // numbers then come from the best direct copy
        const server = layers.some((l) => (l.framesPerSecond ?? 0) > 0);
        const direct = untrack(() => this.#direct()?.sending());
        const best = direct?.copies.reduce<DirectCopy | undefined>(
          (top, copy) => (copy.height > (top?.height ?? -1) ? copy : top),
          undefined,
        );
        const serverNow: SendSample = {
          at: Date.now(),
          bytes: layers.reduce((sum, l) => sum + (l.bytesSent ?? 0), 0),
          encodeTime: 0,
          frames: 0,
        };
        const serverRate = sendRates(serverSample, serverNow).bitrate;
        serverSample = serverNow;
        const format = untrack(() => this.streamFormat());

        const sent = layers.reduce((sum, l) => sum + (l.packetsSent ?? 0), 0);
        const lost = layers.reduce((sum, l) => sum + (l.packetsLost ?? 0), 0);
        const loss =
          previous && sent > previous.sent
            ? Math.max(0, lost - previous.lost) /
              (sent - previous.sent + Math.max(0, lost - previous.lost))
            : 0;
        previous = { sent, lost };

        const useDirect = !server && !!best;
        const info: StreamInfo = {
          width: useDirect ? best.width : (top.frameWidth ?? 0),
          height: useDirect ? best.height : (top.frameHeight ?? 0),
          fps: useDirect ? best.fps : Math.round(top.framesPerSecond ?? 0),
          bitrate: useDirect ? best.bitrate : (top.targetBitrate ?? 0),
          limit: useDirect
            ? (direct?.reason ?? "none")
            : (top.qualityLimitationReason ?? "none"),
          loss: Math.round(loss * 1000) / 1000,
          quality: this.#streamQuality,
          capture: (() => {
            const settings = track.mediaStreamTrack.getSettings();
            return `${settings.width ?? 0}x${settings.height ?? 0}@${Math.round(settings.frameRate ?? 0)}`;
          })(),
          direct: direct?.viewers,
          hardware: encoder?.hardware ?? direct?.hardware,
          // (with the card busy the page's own track gets fewer frames than
          // the encoder does: what goes out was captured)
          captureFps:
            capture === undefined
              ? undefined
              : Math.round(Math.max(capture, useDirect ? best.fps : 0)),
          targetFps: Math.round(
            format === "text"
              ? 5
              : (format?.fps ??
                  track.mediaStreamTrack.getSettings().frameRate ??
                  0),
          ),
          busy: useDirect && cardBusy(best.encodeMs),
          server,
          upload: Math.round(
            serverRate +
              (direct?.copies.reduce((sum, copy) => sum + copy.bitrate, 0) ??
                0),
          ),
        };

        // Konkord: 60 FPS the computer can't keep up with goes to 30, the
        // same size (streamEase.ts); a change of quality starts over
        const shape = untrack(() => this.streamReshaped());
        if (shape !== easeShape) {
          easeShape = shape;
          this.#ease.restart(Date.now());
        }
        // (while the upload holds the stream down, streamFit's frame rate is
        // not the computer's: nothing counts)
        if (untrack(() => this.streamFit())) this.#ease.restart(Date.now());
        else if (
          format &&
          format !== "text" &&
          this.#ease.check(
            {
              fps: info.fps,
              targetFps: info.targetFps ?? 0,
              captureFps: info.captureFps,
              limit: info.limit,
            },
            Date.now(),
          )
        )
          void this.#easeTo30(format, info);

        // Konkord: only when it changes for real (or every 15 s): each send
        // re-renders the call of everyone in it
        const now = Date.now();
        if (
          lastSent &&
          !streamInfoChanged(lastSent.info, info) &&
          now - lastSent.at < STREAM_INFO_IDLE_MS
        )
          return;
        lastSent = { info, at: now };
        room.localParticipant
          .setAttributes({ [STREAM_ATTRIBUTE]: JSON.stringify(info) })
          .catch(() => {});
      }, STREAM_INFO_MS);

      // Preview of our screen for people looking at the channel before joining
      const channelId = this.channel()?.id;
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      const snapshot = async () => {
        const track = room.localParticipant.getTrackPublication(
          Track.Source.ScreenShare,
        )?.videoTrack?.mediaStreamTrack;
        if (!track || !channelId || !alive) return;

        const current = (
          video.srcObject as MediaStream | null
        )?.getVideoTracks()[0];
        if (current !== track) video.srcObject = new MediaStream([track]);
        // Konkord: played only for the moment of the picture (a hidden video
        // left playing handles every frame of the stream, 60 per second)
        await video.play().catch(() => {});
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 1000);
          video.requestVideoFrameCallback?.(() => {
            clearTimeout(timeout);
            resolve();
          });
        });
        if (!video.videoWidth || !alive) {
          video.pause();
          return;
        }

        const canvas = document.createElement("canvas");
        canvas.width = THUMBNAIL_WIDTH;
        canvas.height = Math.round(
          (THUMBNAIL_WIDTH * video.videoHeight) / video.videoWidth,
        );
        canvas
          .getContext("2d")
          ?.drawImage(video, 0, 0, canvas.width, canvas.height);
        video.pause();
        await konkordVoice
          .uploadThumbnail(channelId, canvas.toDataURL("image/jpeg", 0.7))
          .catch(() => {});
      };
      // Konkord: only while someone looks at it (the voice gateway holds the
      // question until someone does): a stream nobody looks at, or with
      // nobody there, makes no picture and sends nothing
      const ended = new AbortController();
      if (channelId)
        void previewLoop({
          alive: () => alive,
          wanted: () => konkordVoice.previewWanted(channelId, ended.signal),
          snapshot,
          pause: (ms) =>
            new Promise<void>((resolve) => {
              const done = () => {
                clearTimeout(wait);
                ended.signal.removeEventListener("abort", done);
                resolve();
              };
              const wait = setTimeout(done, ms);
              ended.signal.addEventListener("abort", done);
            }),
        });

      onCleanup(() => {
        alive = false;
        ended.abort();
        video.srcObject = null;
        clearInterval(timer);
        room.localParticipant
          .setAttributes({ [STREAM_ATTRIBUTE]: "" })
          .catch(() => {});
      });
    });

    // Konkord: leaving a group conversation (or being taken
    // out) ends its call here at once, on either voice server
    createEffect(() => {
      const channel = this.channel();
      if (channel && this.state() !== "READY" && leftConversation(channel)) {
        untrack(() => this.disconnect());
      }
    });

    createEffect(() => {
      const channel = this.channel();
      if (
        channel &&
        this.state() === "CONNECTED" &&
        this.provider() === "stoat" &&
        konkordVoice.activeFor(channel) &&
        konkordVoice.allowed(channel.id) &&
        !this.screenshare() &&
        !this.video() &&
        // Konkord: nor while someone else streams or has the camera on here,
        // they would stay behind on Stoat's server (everyone counts, also
        // those whose video this viewer left out)
        !this.#everyVidTrack().some(
          (track) =>
            !track.participant.isLocal &&
            !!track.publication &&
            !track.publication.isMuted,
        )
      ) {
        untrack(() => void this.connect(channel));
      }
    });

    // Konkord: who is in a conversation's call on our server, kept while in
    // it (the call may have started without the conversation open)
    createEffect(() => {
      const channel = this.channel();
      if (channel && peopleChannel(channel) && konkordVoice.enabledFor(channel))
        onCleanup(konkordVoice.watchRoom(channel.id));
    });
  }

  /**
   * Konkord: push to talk / push to mute follow the key and the settings
   * being switched
   */
  private pushToTalkListeners() {
    createEffect(
      on(
        () =>
          [
            this.#keyControlsMic(),
            this.pushToTalkHeld(),
            this.pushToMuteHeld(),
            this.state(),
          ] as const,
        ([enabled], previous) => {
          // switched off: back to the normal mute state
          if (!enabled && !previous?.[0]) return;
          void this.#syncPushToTalk();
        },
      ),
    );
  }

  // Dynamically set echo cancellation and gain control when the settings are changed
  // These functions are needed to maintain reactivity. Don't ask me why but if you make them not functions it breaks.
  private settingsListeners() {
    const getSettings = () => this.#settings;

    const setEchoCancellation = (echoCancellation: boolean) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        track.constraints.echoCancellation = echoCancellation;
      }
    };

    const setAutoGainControl = (autoGainControl: boolean) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        track.constraints.autoGainControl = autoGainControl;
      }
    };

    const setNoiseSuppression = (noiseSuppression: NoiseSuppresionState) => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track) {
        if (noiseSuppression === "browser") {
          track.constraints.noiseSuppression = true;
          //@ts-expect-error voiceIsolation is not yet standard, but it supported by livekit and most chromium based browsers, including electron.
          track.constraints.voiceIsolation = true;
        } else {
          track.constraints.noiseSuppression = false;
          //@ts-expect-error voiceIsolation is not yet standard, but it supported by livekit and most chromium based browsers, including electron.
          track.constraints.voiceIsolation = false;
        }
      }
    };

    const restartTrack = () => {
      const track = this.getMicrophoneTrack()?.audioTrack;
      // Konkord: a call closing meanwhile rejects it ("The peer connection
      // is closed"): nothing to restart then
      if (track) {
        void track.restartTrack().catch(() => {});
      }
    };

    // Konkord: only restart the track when the browser constraints change,
    // machine learning engines are switched inside VoiceProcessor without a restart
    const browserNoiseSuppression = createMemo(
      () => (getSettings().noiseSupression ?? "browser") === "browser",
    );

    createEffect(() => {
      setEchoCancellation(getSettings().echoCancellation ?? true);
      setAutoGainControl(getSettings().autoGainControl ?? true);
      setNoiseSuppression(browserNoiseSuppression() ? "browser" : "disabled");
      restartTrack();
    });
  }

  async connect(
    channel: Channel,
    auth?: { url: string; token: string },
    options?: {
      forceStoat?: boolean;
      moved?: boolean;
      /** Konkord: the second try on our voice server (see below) */
      again?: boolean;
    },
  ): Promise<void> {
    // Konkord: before the first call on this computer, offer the microphone
    // test (hearing the noise suppressors); reconnects aren't asked
    if (!micChecked() && !options?.moved && !untrack(() => this.channel())) {
      this.#setAskMicCheck(channel);
      return;
    }

    // Konkord: calls from 14 years old, after telling the birth date (on
    // Stoat's voice server too); known before joining (and before leaving the current call)
    // (a second click on the same channel while the age is asked: nothing on
    // screen says the first was taken. Both went on once it was answered,
    // and the second left the call the first had just started: the "left"
    // sound on joining, and the call connected twice)
    const plain = !auth && !options;
    if (plain && this.#askingAgeFor === channel.id) return;
    if (plain) this.#askingAgeFor = channel.id;
    try {
      await konkordVoice.ensureAge();
    } finally {
      if (plain && this.#askingAgeFor === channel.id)
        this.#askingAgeFor = undefined;
    }
    if (!konkordVoice.callsAllowed()) {
      konkordVoice.setAskAge(true);
      return;
    }
    // Konkord: a second try or the way to Stoat's, after the person
    // left or went to another call while the age was asked: not joined back
    if (
      (options?.again || options?.forceStoat) &&
      untrack(() => this.channel()?.id) !== channel.id
    )
      return;

    // Konkord: reconnecting to the same channel (provider switch, restore) keeps
    // the streams being watched and the call chat
    // Konkord: joining a call: "you left that call" isn't said any more
    this.#removedFrom = undefined;
    const sameChannel = untrack(() => this.channel()?.id === channel.id);
    const keepWatching = untrack(() => this.watching());
    const keepMessages = untrack(() => this.callMessages());
    const keepChat = untrack(
      () => [this.callChatOpen(), this.callChatUnread()] as const,
    );

    // (a switch that failed on our voice server and goes on through Stoat's
    // reconnects to the same channel, before ever connecting: still a switch)
    const switching = sameChannel
      ? this.#switchedCall && untrack(() => this.state()) !== "CONNECTED"
      : !!untrack(() => this.channel()) || !!options?.moved;
    // (a second try or the way to Stoat's: the person never left, no sound)
    this.disconnect({
      silent: switching || !!options?.again || !!options?.forceStoat,
    });
    this.#switchedCall = switching;
    if (sameChannel) {
      this.#setWatching(keepWatching);
      this.#setCallMessages(keepMessages);
      this.#setCallChatOpen(keepChat[0]);
      this.#setCallChatUnread(keepChat[1]);
    }
    const gen = ++this.#connectGen;
    const superseded = () => gen !== this.#connectGen;
    let reachedConnected = false;

    this.device.setWakeLocked();

    // Konkord: start fetching the DPDFNet2 model while the room connects
    if (
      this.#settings.noiseSupression === "dpdfnet" ||
      this.#settings.noiseSupression === "deepfilter"
    )
      preloadDpdfnet();

    const room = new Room({
      audioCaptureDefaults: {
        deviceId: this.#settings.preferredAudioInputDevice,
        echoCancellation: this.#settings.echoCancellation,
        noiseSuppression: this.#settings.noiseSupression === "browser",
        autoGainControl: this.#settings.autoGainControl,
        voiceIsolation: this.#settings.noiseSupression === "browser",
      },
      audioOutput: {
        deviceId: this.#settings.preferredAudioOutputDevice,
      },
      videoCaptureDefaults: {
        // Konkord: cameras up to Full HD at 30 FPS (they go directly, so the
        // server carries none of it)
        resolution: VideoPresets.h1080.resolution,
        deviceId: this.#settings.preferredVideoDevice,
      },
      publishDefaults: {
        videoEncoding: VideoPresets.h1080.encoding,
        screenShareEncoding: ScreenSharePresets.h720fps30.encoding,
      },
      // Konkord: nothing is uploaded for video nobody receives through the
      // server (e.g. everyone watching a stream directly)
      dynacast: true,
      reconnectPolicy: reconnectWait,
    });
    freeEndedTracks(room);

    // Konkord: the streamer picks 1 to 8, changed live, so
    // the stream doesn't weigh on their PC; in economy mode no more than
    // 5. The copy for Stoat's app is one of them
    const viewerLimit = () =>
      streamViewerLimit(
        this.#settings.streamViewers,
        this.#settings.streamEconomy,
        untrack(() => {
          const format = this.streamFormat();
          return format && format !== "text" ? format : undefined;
        }),
      );
    /** the copy for Stoat's app goes out now: a place and its upload taken */
    const copyGoing = () => !!untrack(() => this.#backup())?.copyGoing();

    // Konkord: the first viewers of a stream get it straight from the streamer
    const direct = new DirectStreams(room, {
      // Konkord: on our voice server streams only go directly
      enabled: () =>
        this.provider() === "konkord" || this.#settings.directStream,
      serverFallback: () => this.provider() !== "konkord",
      // Konkord: the stream's sound too (nothing of a stream on the server)
      directSound: () => this.provider() === "konkord",
      // Konkord: the link with each streamer is tested before
      // Watch, so a click asks through Stoat at once when it won't connect
      precheck: () => this.provider() === "konkord",
      friend: (identity) => this.isFriend(identity),
      onPrecheck: (identity, result, ms) => {
        console.info(
          `[konkord] direct link test with ${identity}: ${result} (${ms} ms)`,
        );
        // (a Watch would go through Stoat: its server picked already)
        if (result === "failed") void this.#pickStoatNode();
      },
      // Konkord: counted (anonymously) to know how often and why direct
      // links fail
      onResult: (result) => {
        if (this.provider() === "konkord")
          void konkordVoice.reportDirect({ ...result, kind: "stream" });
      },
      // Konkord: how the picture arrives, in ranges (see streamHealth.ts)
      onHealth: (summary) => {
        if (this.provider() === "konkord" && errorReportsOn())
          konkordVoice.reportError({
            kind: "error",
            name: "StreamHealth",
            message: summary,
          });
      },
      // Konkord: connected but no picture in time, what arrived (ranges)
      onStuck: (summary) => {
        if (this.provider() === "konkord" && errorReportsOn())
          konkordVoice.reportError({
            kind: "error",
            name: "StreamStuck",
            message: summary,
          });
      },
      onSharedFailed: (error, detail) =>
        konkordVoice.reportCapture({
          name: `shared encode ${(error as Error | undefined)?.name ?? ""}`,
          message: detail,
          surface: "stream",
          audio: false,
          appAudio: false,
        }),
      // (the last to start watching beyond it wait in line)
      maxViewers: () => viewerLimit() - (copyGoing() ? 1 : 0),
      copyTakers: () => untrack(() => this.#backup())?.needing ?? new Set(),
      // (a free place: the copy for Stoat's app may take it)
      onPlaces: () => untrack(() => this.#backup())?.refresh(),
      onFit: (level) => this.#setStreamFit(level),
      uploadBudget: () => {
        if (this.provider() !== "konkord") return undefined;
        const budget = uploadBudget(this.#uploadBps);
        return budget === undefined
          ? undefined
          : Math.max(0, budget - (copyGoing() ? BACKUP_BITRATE : 0));
      },
      onChange: () => this.applyWatching(),
      onSlot: (identity) => {
        if (
          untrack(() => this.watching()).has(identity) &&
          room.remoteParticipants
            .get(identity)
            ?.getTrackPublication(Track.Source.ScreenShare)
        )
          direct.watch(identity);
      },
    });
    this.#setDirect(direct);

    // Konkord (one call): voices to and from people on
    // Stoat's own app, through the same connection to Stoat's call
    const bridge = new StoatBridge(room, () => {
      // (someone only there came, left, or turned a camera or stream on/off)
      this.applyWatching();
      this.#applyCameras();
    });
    this.#setBridge(bridge);

    // Konkord (no relay server): a stream we can't get
    // directly comes through Stoat's voice server, for us only
    this.#setBackup(
      new StoatBackup(room, {
        enabled: () => this.provider() === "konkord",
        onStoat: (stoat, why) => bridge.setStoat(stoat, why),
        // Konkord: the copy for Stoat's app is one viewer
        // more: only with a place free, and while it goes out the direct
        // places are one fewer (and its upload counts)
        // (someone asking for the copy doesn't hold a place with a direct
        // try going on)
        copyPlace: (needers) => direct.places(needers) < viewerLimit(),
        onCopyGoing: () => direct.applyLimit(),
        // Konkord: as the direct links' (see DirectStreams' onHealth)
        onHealth: (summary) => {
          if (this.provider() === "konkord" && errorReportsOn())
            konkordVoice.reportError({
              kind: "error",
              name: "StreamHealth",
              message: summary,
            });
        },
        // Konkord: why a copy through Stoat didn't happen, this side
        onProblem: (name, message) => {
          if (this.provider() === "konkord" && errorReportsOn())
            konkordVoice.reportError({
              kind: "error",
              name,
              message: cleanMessage(message),
            });
        },
        onResult: (ok, ms, step) =>
          void konkordVoice.reportDirect({
            kind: "stream",
            ok,
            ...(!ok && { stage: "stoat" as const }),
            via: "stoat",
            ...(step && { stoatStep: step }),
            attempt: 0,
            local: "",
            remote: "",
            app: appName(),
            sameNetwork: false,
            ms,
          }),
        join: async () => {
          const channel = untrack(() => this.channel());
          if (!channel) throw new Error("not in a call");
          const node = await this.#pickStoatNode();
          // (forced only past a call Stoat just thinks we are in, never out
          // of a real one on another device: stoatJoin.ts). Konkord: in a conversation,
          // the first one in Stoat's call rings everyone in it on Stoat's app
          // and phone (voice-ingress, DmCallStart); a copy of a stream is not
          // a call. Stoat rings who `recipients` lists, minus anyone not in
          // the conversation: listing only our robot rings nobody (an empty
          // list would ring everyone)
          const recipients = peopleChannel(channel)
            ? [...KONKORD_ROBOTS]
            : undefined;
          return joinStoatCall(
            (force) => channel.joinCall(node, force, recipients),
            // (nor once we went to another call meanwhile)
            () =>
              untrack(() => this.channel())?.id !== channel.id ||
              this.inStoatCallElsewhere(channel.id),
          );
        },
      }),
    );

    // Konkord: cameras go straight between computers too on our voice server
    // (nothing through it); everyone gets every camera that is on, no click
    const directCam = new DirectStreams(room, {
      kind: Track.Source.Camera,
      // Konkord: up to the size the person chose (720p to 2K)
      cameraMaxHeight: () => this.#settings.cameraHeight,
      enabled: () => this.provider() === "konkord",
      serverFallback: () => this.provider() !== "konkord",
      onResult: (result) => {
        if (this.provider() === "konkord")
          void konkordVoice.reportDirect({ ...result, kind: "camera" });
      },
      maxViewers: () => MAX_CAMERA_VIEWERS,
      onChange: () => this.#applyCameras(),
      onSlot: () => this.#applyCameras(),
    });
    this.#setDirectCam(directCam);

    // Konkord: voice always goes through our voice server (the
    // direct voice failed 79 times out of 83 and made calls worse); only
    // streams, their sound and cameras go straight between computers. Kept
    // off rather than removed: it answers "no" to apps that still ask for it
    // (see directVoice.ts), so they stop asking at once instead of timing out
    const directVoice = new DirectVoice(room, {
      enabled: () => false,
      // the microphone as the server gets it (after noise suppression)
      track: () =>
        room.localParticipant.getTrackPublication(Track.Source.Microphone)
          ?.audioTrack?.sender?.track ?? undefined,
      onEvent: (event, identity, detail) => {
        console.info(
          `[konkord] direct voice ${event} ${identity} ${detail ?? ""}`,
        );
        // how often it works, nothing about who: see errorReports.ts
        if ((event === "connected" || event === "failed") && errorReportsOn())
          konkordVoice.reportError({
            kind: "error",
            name: "DirectVoice",
            message:
              event === "failed" ? `failed ${detail ?? ""}` : "connected",
          });
      },
    });
    this.#setDirectVoice(directVoice);
    const cameraChanged = (publication: { source: Track.Source }) => {
      if (publication.source === Track.Source.Camera) this.#applyCameras();
    };
    room.on(RoomEvent.TrackPublished, cameraChanged);
    room.on(RoomEvent.TrackUnpublished, cameraChanged);
    room.on(RoomEvent.TrackMuted, cameraChanged);
    room.on(RoomEvent.TrackUnmuted, cameraChanged);
    room.on(RoomEvent.Connected, () => this.#applyCameras());
    // Konkord: in a call again: an older "taken out" no longer speaks
    room.on(RoomEvent.Connected, () => (this.#removedFrom = undefined));
    // our own camera back on: a new capture to send (TrackUnmuted is also
    // emitted for our own tracks)
    room.on(RoomEvent.TrackUnmuted, (publication, participant) => {
      if (participant.isLocal && publication.source === Track.Source.Camera)
        directCam.refreshSource();
    });

    // Konkord: our camera's capture started again while on (another camera
    // picked in the call, or the library's own new start after the capture
    // ended): the cameras sent directly take the new capture. Without this
    // they kept sending the old one, which is ended: a frozen picture
    const cameraRestarted = () => directCam.refreshSource();
    // Konkord: SPS/PPS in front of every key frame (AMD's encoder: no
    // picture for who started watching later, see keepParameterSets.ts), set
    // as the sender is made, before its first key frame
    room.localParticipant.on("localSenderCreated", keepParameterSets);
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      // (the same track is published again after a full reconnection)
      if (publication.source === Track.Source.Camera)
        publication.track
          ?.off(TrackEvent.Restarted, cameraRestarted)
          .on(TrackEvent.Restarted, cameraRestarted);
    });

    // Konkord: a camera that stopped by itself (unplugged, taken by another
    // program, failed to start: the library mutes it) no longer leaves the
    // button on "stop camera" with nothing being sent
    const ownCameraChanged = (
      publication: { source: Track.Source },
      participant?: { isLocal: boolean },
    ) => {
      if (
        publication.source === Track.Source.Camera &&
        participant?.isLocal !== false &&
        this.room() === room
      )
        this.#setVideo(room.localParticipant.isCameraEnabled);
    };
    room.on(RoomEvent.TrackMuted, ownCameraChanged);
    room.on(RoomEvent.TrackUnmuted, ownCameraChanged);
    room.on(RoomEvent.LocalTrackUnpublished, ownCameraChanged);

    const everyTrack = useTracks(
      [
        { source: Track.Source.Camera, withPlaceholder: true },
        { source: Track.Source.ScreenShare, withPlaceholder: false },
      ],
      { room, onlySubscribed: false },
    );
    this.#everyVidTrack = everyTrack;
    // Konkord: the tiles leave out the video of people the viewer chose not
    // to see (hiddenVideo.ts)
    const standIns = new Map<string, TrackReferenceOrPlaceholder>();
    this.vidTracks = () =>
      withoutHiddenVideo(
        // Konkord (one call): and people only on Stoat's app
        [...everyTrack(), ...(this.#bridge()?.tracks() ?? [])],
        (identity) => this.#settings.getUserVideoHidden(identity),
        standIns,
        // Konkord: cameras not accepted yet are a camera that is off too
        (identity) => this.#settings.getCameraBlocked(identity),
      );

    batch(() => {
      this.#setRoom(room);
      this.#setChannel(channel);
      this.#setState("CONNECTING");
      this.#setVideo(false);
      this.#setScreenshare(false);
    });

    let revalidate: ReturnType<typeof setInterval> | undefined;

    room.addListener("connected", () => {
      reachedConnected = true;
      this.#setState("CONNECTED");
      this.#checkStreamDeath();
      // Konkord: never open the mic while deafened (matters on automatic provider switches)
      if (this.speakingPermission) {
        const want = this.#wantMic();
        room.localParticipant
          .setMicrophoneEnabled(want)
          .then((track) => {
            if (superseded()) return;
            // only an attempt to open it says whether the mic works (closed
            // for deafen / push to talk / push to mute isn't muted)
            // (muted while it was opening stays muted)
            if (want && !track) this.#settings.micOn = false;
            // the key, mute or deafen may have been pressed / let go while it
            // was opening
            void this.#syncPushToTalk();
            // Konkord: before the microphone opens a browser hides the
            // devices' names (no permission yet): read them again now
            if (track) this.noteDevices();
          })
          // Konkord: no permission / no device, show the mic as off instead of on
          .catch((err) => {
            console.error("[konkord] couldn't open the microphone", err);
            if (superseded()) return;
            this.#settings.micOn = false;
            this.#micFailed(err);
          });
      }

      // Konkord: prove every 2 min that we may still be here, the gateway
      // removes whoever got banned / timed out / lost access (or stops asking)
      clearInterval(revalidate);
      if (this.provider() === "konkord") {
        revalidate = setInterval(() => {
          if (superseded()) return clearInterval(revalidate);
          konkordVoice
            .token(channel.id, this.#getAuthHeader(), true)
            .catch((err) =>
              console.warn("[konkord] voice access check failed", err),
            );
        }, REVALIDATE_MS);
      }

      // Konkord: a stable call on our server clears the client's failure backoff
      if (this.provider() === "konkord") {
        setTimeout(() => {
          if (!superseded() && this.state() === "CONNECTED") {
            konkordVoice.reportSuccess();
          }
        }, 120_000);
      }
      for (const p of room.remoteParticipants.values()) {
        const screenShareTrack = p.getTrackPublication(
          Track.Source.ScreenShare,
        );
        if (screenShareTrack) {
          this.screenShareTracks.add(screenShareTrack.trackSid);
        }
      }
      this.sound.playSound(this.#switchedCall ? "userMoved" : "userJoinVoice");
      this.#switchedCall = false;

      // Konkord: re-apply what we were watching (e.g. after a provider switch),
      // forgetting people who stopped streaming meanwhile
      const streaming = new Set(
        [...room.remoteParticipants.values()]
          .filter((p) => p.getTrackPublication(Track.Source.ScreenShare))
          .map((p) => p.identity),
      );
      this.#setWatching(
        new Set([...this.watching()].filter((id) => streaming.has(id))),
      );
      this.#setAudioBlocked(!room.canPlaybackAudio);
      this.applyWatching();
      this.publishDeafened();
      konkordVoice.refreshRooms();
      this.#bumpAttributes();
    });

    room.addListener("participantAttributesChanged", () =>
      this.onAttributesChanged(),
    );

    room.addListener("dataReceived", (payload, participant, _kind, topic) => {
      if (topic !== CALL_CHAT_TOPIC || !participant) return;
      try {
        const { id, text } = JSON.parse(new TextDecoder().decode(payload));
        if (typeof id !== "string" || typeof text !== "string") return;
        this.addCallMessage({
          id,
          from: participant.identity,
          text: text.slice(0, CALL_CHAT_MAX_LENGTH),
          at: Date.now(),
        });
      } catch {
        // ignore malformed messages
      }
    });

    room.addListener("disconnected", (reason) => {
      this.#setState("DISCONNECTED");
      clearInterval(revalidate);

      // Konkord: the server took us out (the same account joined a call on
      // another device, one call per account; or we may no longer be there):
      // leave the call for real and say why, instead of "Connecting…"
      // forever. Also while still connecting: the
      // connect() then fails, and that failure was taken for our voice server
      // being down, moving the call to Stoat's; leaving here first makes it
      // superseded, so that failure is ignored
      if (
        !superseded() &&
        (reason === DisconnectReason.PARTICIPANT_REMOVED ||
          reason === DisconnectReason.DUPLICATE_IDENTITY)
      ) {
        console.info(
          `[konkord] taken out of the call by the server (${reason})`,
        );
        const removed = { channel, at: Date.now() };
        this.#removedFrom = removed;
        // (the leave sound waits too: moved to another call, it's the
        // switch sound instead)
        this.disconnect({ silent: true });
        setTimeout(() => {
          if (this.#removedFrom !== removed) return;
          this.sound.playSound("userLeaveVoice");
          this.onRemoved?.();
        }, MOVED_AFTER_REMOVED_MS);
        return;
      }

      // Konkord: our voice server went away mid-call, move the call to Stoat's.
      // Failures while still connecting are handled where room.connect() rejects.
      if (
        reachedConnected &&
        !superseded() &&
        this.provider() === "konkord" &&
        reason !== DisconnectReason.CLIENT_INITIATED &&
        reason !== DisconnectReason.DUPLICATE_IDENTITY &&
        reason !== DisconnectReason.PARTICIPANT_REMOVED
      ) {
        void this.#afterLostLink(channel, superseded);
      }
    });

    // Konkord (one call): the voice sent to Stoat's call is
    // muted, back or gone with ours, at once
    const micToBridge = () => {
      // (the processing of a call already left may finish starting late)
      if (superseded()) return;
      const pub = room.localParticipant.getTrackPublication(
        Track.Source.Microphone,
      );
      const track = pub?.audioTrack;
      this.#bridge()?.setMic(
        track ? (track.sender?.track ?? track.mediaStreamTrack) : undefined,
        !pub || pub.isMuted,
      );
    };

    room.addListener("localTrackPublished", (pub) => {
      if (pub.audioTrack && pub.audioTrack.source === Track.Source.Microphone) {
        pub.audioTrack
          .off(TrackEvent.Restarted, micToBridge)
          .on(TrackEvent.Restarted, micToBridge)
          .off(TrackEvent.TrackProcessorUpdate, micToBridge)
          .on(TrackEvent.TrackProcessorUpdate, micToBridge);
        if (!pub.audioTrack.getProcessor()) {
          const processor = (this.voiceProcessor = new VoiceProcessor(
            this.#settings,
          ));
          // Konkord: while the processing lags behind real time, the
          // microphone goes out untouched (see audioClock.ts)
          processor.onSend = (track) => {
            void pub.audioTrack?.sender?.replaceTrack(track).catch(() => {});
            // Konkord: the direct voice links send the same
            this.#directVoice()?.setTrack(track);
            // ...and the voice bridge to Stoat's call
            this.#bridge()?.setMic(track, pub.isMuted);
          };
          void pub.audioTrack
            ?.setProcessor(processor)
            .then(micToBridge)
            .catch((err) => console.warn("[konkord] voice processor:", err));
        }
        this.#directVoice()?.setTrack(
          pub.audioTrack.sender?.track ?? pub.audioTrack.mediaStreamTrack,
        );
        micToBridge();
      }
    });

    room.on(RoomEvent.TrackMuted, micToBridge);
    room.on(RoomEvent.TrackUnmuted, micToBridge);
    room.on(RoomEvent.LocalTrackUnpublished, micToBridge);
    // ...and our camera's copy there, while it is on
    const cameraToBridge = () => {
      const pub = room.localParticipant.getTrackPublication(
        Track.Source.Camera,
      );
      this.#bridge()?.setCamera(
        pub && !pub.isMuted ? pub.videoTrack?.mediaStreamTrack : undefined,
      );
    };
    room.on(RoomEvent.LocalTrackPublished, cameraToBridge);
    room.on(RoomEvent.LocalTrackUnpublished, cameraToBridge);
    room.on(RoomEvent.TrackMuted, cameraToBridge);
    room.on(RoomEvent.TrackUnmuted, cameraToBridge);

    // Konkord: a full reconnect (network change, sleep) drops and re-adds
    // everyone, that isn't people leaving: keep what we watch and stay quiet
    // (participants and tracks come back in the first moments after it)
    let settledAt = 0;
    const reconnecting = () =>
      room.state !== ConnectionState.Connected || Date.now() < settledAt;

    // Konkord: our voice server gone for more than a moment (restart, outage):
    // carry on in Stoat's voice instead of "reconnecting" until it's back
    let stuck: ReturnType<typeof setTimeout> | undefined;
    // (each loss of the link its own count: a look still asking the server
    // when the link came back and went again must not carry on)
    let episode = 0;
    room.addListener("reconnecting", () => {
      this.#setState("RECONNECTING");
      clearTimeout(stuck);
      const current = ++episode;
      if (this.provider() !== "konkord") return;
      let holdUntil = Date.now() + KONKORD_RECONNECT_HOLD_MS;
      const stillStuck = () =>
        current === episode &&
        !superseded() &&
        room.state === ConnectionState.Reconnecting;
      let missed = 0;
      let lastAnswer = false;
      const look = (wait: number) => {
        stuck = setTimeout(async () => {
          if (!stillStuck()) return;
          // (this computer without a network: nowhere to go, Stoat's call
          // can't be reached either, and going there ended the call; LiveKit
          // goes on trying and gives up by itself); the wait for our server
          // counts from when the network is back
          if (!navigator.onLine) {
            holdUntil = Date.now() + KONKORD_RECONNECT_HOLD_MS;
            return look(KONKORD_RECONNECT_RECHECK_MS);
          }
          if (Date.now() < holdUntil) {
            lastAnswer = await konkordVoice.answersNow();
            if (!stillStuck()) return;
            if (lastAnswer) missed = 0;
            // (no answer: our server down, or this computer's internet still
            // out: asked once more before Stoat's)
            if (lastAnswer || ++missed < 2) {
              if (lastAnswer)
                console.info(
                  "[konkord] voice server answers: still reconnecting to it",
                );
              return look(KONKORD_RECONNECT_RECHECK_MS);
            }
          }
          console.warn("[konkord] voice server not answering, moving to Stoat");
          // (it answered to the end: not marked down, the call comes back
          // once the wait after a failure is over)
          if (!lastAnswer) konkordVoice.markOffline();
          void this.fallbackToStoat(channel);
        }, wait);
      };
      look(KONKORD_RECONNECT_GIVE_UP_MS);
    });
    room.addListener("disconnected", () => {
      episode++;
      clearTimeout(stuck);
    });
    room.addListener("reconnected", () => {
      episode++;
      clearTimeout(stuck);
      settledAt = Date.now() + 3000;
      this.#setState("CONNECTED");
      // the server may hold a new participant for us, without our attributes
      this.applyWatching();
      this.publishDeafened();
      this.#bumpAttributes();
    });

    room.addListener("participantConnected", () => {
      if (!reconnecting()) this.sound.playSound("userJoinVoice");
    });

    room.addListener("participantDisconnected", (participant) => {
      this.#myViewers.delete(participant.identity);
      this.onAttributesChanged();
      // a full restart emits these before switching to "reconnecting"
      setTimeout(() => {
        if (reconnecting() || superseded()) return;
        this.sound.playSound("userLeaveVoice");
        this.#stoppedWatching(participant.identity);
      });
    });

    // Konkord: e.g. after an automatic reconnect without a user gesture
    room.addListener("audioPlaybackChanged", () =>
      this.#setAudioBlocked(!room.canPlaybackAudio),
    );

    room.addListener("trackPublished", (pub, participant) => {
      if (pub.source === Track.Source.ScreenShare) {
        // Konkord: streams are only received after clicking "watch", so announce
        // a new stream as soon as it is published (not the stream of someone
        // whose video the viewer left out: there is nothing to watch)
        if (
          !reconnecting() &&
          !this.#settings.getUserVideoHidden(participant.identity)
        )
          this.sound.playSound("streamStart");
        this.screenShareTracks.add(pub.trackSid);
      }

      // Konkord: resume streams we were already watching (the picture only
      // when it isn't coming directly)
      if (
        this.provider() !== "konkord" &&
        (pub.source === Track.Source.ScreenShareAudio ||
          (pub.source === Track.Source.ScreenShare &&
            !direct.covers(participant.identity))) &&
        this.watching().has(participant.identity)
      ) {
        pub.setSubscribed(true);
      }
      if (
        pub.source === Track.Source.ScreenShare &&
        this.watching().has(participant.identity)
      ) {
        direct.watch(participant.identity);
      }

      // Konkord: the stream we were watching is back within a minute (stopped
      // and started again, or the streamer rejoined): keep watching it
      if (
        pub.source === Track.Source.ScreenShare &&
        !this.watching().has(participant.identity)
      ) {
        const endedAt = this.#rewatch.get(participant.identity);
        this.#rewatch.delete(participant.identity);
        if (endedAt !== undefined && Date.now() - endedAt < REWATCH_MS)
          this.toggleWatch(participant.identity, true);
      }
    });

    room.addListener("trackUnpublished", (unpub, participant) => {
      const wasStream = this.screenShareTracks.delete(unpub.trackSid);

      // same as above: a full restart unpublishes everything first
      setTimeout(() => {
        if (reconnecting() || superseded()) return;
        if (wasStream) this.sound.playSound("streamEnd");
        // a new stream may already be up (stopped and started in one
        // server update): that one is being watched, leave it be
        const current = participant.getTrackPublication(
          Track.Source.ScreenShare,
        );
        if (
          unpub.source === Track.Source.ScreenShare &&
          (!current || current.trackSid === unpub.trackSid)
        ) {
          this.#stoppedWatching(participant.identity);
        }
      });
    });

    // Konkord: every call is on our voice server (on Stoat's only while ours
    // is down), whoever is already in it; people on Stoat's own app are in
    // the same call through each of our apps (stoatBridge.ts)
    let provider: VoiceProvider = "stoat";
    if (!auth && !options?.forceStoat && konkordVoice.enabledFor(channel)) {
      await konkordVoice.ready();
      if (superseded()) return;
    }
    if (
      !auth &&
      !options?.forceStoat &&
      konkordVoice.activeFor(channel) &&
      konkordVoice.allowed(channel.id)
    ) {
      try {
        auth = await konkordVoice.token(
          channel.id,
          this.#getAuthHeader(),
          false,
          () => !superseded(),
        );
        provider = "konkord";
      } catch (err) {
        // (left or switched while asking: nothing to report, see below)
        if (superseded()) return;
        // Konkord: no birth date or under 14, not a server problem
        if (err instanceof AgeRequiredError) {
          konkordVoice.setAskAge(true);
          this.disconnect();
          return;
        }
        // Konkord: this app is too old: it updates, this call would break
        if (err instanceof UpdateRequiredError) {
          this.disconnect();
          return;
        }
        // full: this call goes to Stoat, our server isn't marked as down
        if (err instanceof VoiceServerFullError) {
          konkordVoice.reportFull();
        } else {
          console.warn("[konkord] voice gateway unavailable, using Stoat", err);
          konkordVoice.reportFailure();
        }
      }
      if (superseded()) return;
    }

    if (!auth) {
      try {
        // Gather latency
        const selected = await Promise.any(
          this.config.features.livekit.nodes.map(async (node) => {
            return fetch(node.public_url.replace("wss", "https")).then(() => {
              return node.name;
            });
          }),
        );

        auth = await channel.joinCall(selected);
      } catch (err) {
        // Konkord: it stayed on "Connecting" for good, without a word
        if (superseded()) return;
        console.warn("[konkord] couldn't join the call through Stoat", err);
        this.disconnect();
        this.openModal({
          type: "error2",
          error: new Error(
            "Não deu para entrar na chamada agora. Confira sua internet e tente de novo.",
          ),
        });
        return;
      }
      if (superseded()) return;
    }

    this.#setProvider(provider);
    if (provider === "konkord") {
      room.options.publishDefaults!.audioPreset = KONKORD_MIC_AUDIO;
    }

    try {
      await room.connect(auth.url, auth.token, {
        autoSubscribe: false,
      });
    } catch (err) {
      // Left the call or switched channels while connecting
      if (superseded()) return;
      if (provider !== "konkord") {
        // Konkord: same as above: not left on "Connecting"
        console.warn("[konkord] couldn't connect to the call", err);
        this.disconnect();
        this.openModal({
          type: "error2",
          error: new Error(
            "Não deu para entrar na chamada agora. Confira sua internet e tente de novo.",
          ),
        });
        return;
      }
      // Konkord: one connect that timed out (a moment without
      // internet, the app opened again right after closing) carried this
      // person alone to Stoat's call, the others on ours, a stream there
      // keeping it split: once more while our server answers
      // (only when the link itself never came: a network that blocks the
      // call's traffic fails later, and would only wait twice for Stoat's)
      if (
        !options?.again &&
        /signal/i.test(String((err as Error | undefined)?.message)) &&
        (await konkordVoice.answersNow())
      ) {
        if (superseded()) return;
        console.warn(
          "[konkord] voice server didn't connect, it answers: trying again",
          err,
        );
        return this.connect(channel, undefined, { ...options, again: true });
      }
      if (superseded()) return;
      console.warn("[konkord] voice server unreachable, using Stoat", err);
      return this.fallbackToStoat(channel);
    }

    // (a DM / group conversation's "started a call" comes from Stoat: the
    // first one in also joins Stoat's call, stoatBackup.ts)
  }

  /**
   * Konkord: someone allowed to (Move Members) moved us to another call of
   * the group (memberMove.ts). Only while in a call there: another device of
   * ours that isn't in it ignores it
   * @param entry the entry Stoat sent with its move (its voice node and token)
   * @returns whether we're switching
   */
  movedTo(
    channel: Channel | undefined,
    entry?: { node: string; token: string },
  ): boolean {
    const removed =
      this.#removedFrom &&
      Date.now() - this.#removedFrom.at < MOVED_AFTER_REMOVED_MS
        ? this.#removedFrom.channel
        : undefined;
    const current = untrack(() => this.channel()) ?? removed;
    if (
      !channel?.isVoice ||
      !current ||
      channel.id === current.id ||
      channel.serverId !== current.serverId
    )
      return false;
    // (#removedFrom is cleared by connect itself: if it stops early, the
    // "you left" sound and notice still come)
    // (our server up: Stoat's entry would only join there and come straight
    // back, two connections and three sounds for one move)
    const ours =
      konkordVoice.activeFor(channel) && konkordVoice.allowed(channel.id);
    const node = entry
      ? this.config.features.livekit.nodes.find(
          (option: { name: string }) => option.name === entry.node,
        )
      : undefined;
    void this.connect(
      channel,
      node && entry && !ours
        ? { url: node.public_url, token: entry.token }
        : undefined,
      // (taken out of the old call first, it's no first call to test for)
      { moved: true },
    );
    return true;
  }

  private addCallMessage(message: CallMessage) {
    this.#setCallMessages((messages) =>
      [...messages, message].slice(-CALL_CHAT_MAX_MESSAGES),
    );
    const own = message.from === this.room()?.localParticipant.identity;
    if (!own && this.#callChatViews === 0) {
      this.#setCallChatUnread((count) => count + 1);
    }
  }

  /**
   * Konkord: open or close the call chat (opening it marks everything as read)
   */
  /**
   * Konkord: the call chat is on screen (call it from the chat component; the
   * returned function marks it as gone)
   */
  showingCallChat() {
    this.#callChatViews++;
    this.#setCallChatUnread(0);
    return () => {
      this.#callChatViews--;
    };
  }

  /** Konkord: hide or show the voice channel's messages beside the call */
  toggleChannelChat() {
    this.#setChannelChatHidden((hidden) => !hidden);
  }

  toggleCallChat(open = !untrack(() => this.callChatOpen())) {
    batch(() => {
      this.#setCallChatOpen(open);
      if (open) this.#setCallChatUnread(0);
    });
  }

  /**
   * Konkord: change the quality of our running screen share without restarting it
   * (also remembered for the next stream)
   */
  async setStreamQuality(name: ScreenShareQualityName) {
    const track = this.room()?.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    )?.videoTrack;
    const quality = this.getEnabledScreenShareQualities()[name];
    if (!(track instanceof LocalVideoTrack) || !quality) return;

    await track.applyScreenShareConstraints(
      {
        resolution: {
          frameRate: quality.resolution.frameRate,
          width: quality.resolution.width,
          height: quality.resolution.height,
        },
        contentHint: quality.contentHint,
      },
      quality.encoding,
    );
    await setSenderEncoding(track.sender, quality.encoding);
    this.#setStreamReshaped((n) => n + 1);
    await track
      .setDegradationPreference(
        quality.contentHint === "text"
          ? "maintain-resolution"
          : "maintain-framerate",
      )
      .catch(() => {});

    this.#streamQuality = quality.name;
    this.#setStreamQuality(quality.name);
    this.#setStreamFormat(
      quality.name === "text" ? "text" : QUALITY_FORMATS[quality.name],
    );
    this.#settings.screenShareQuality = quality.name;
  }

  /**
   * Konkord: resolutions and frame rates available for streams in this call
   * (Stoat's voice servers have their own limits)
   */
  streamFormatOptions(): {
    heights: StreamFormat["height"][];
    fps: StreamFormat["fps"][];
  } {
    // Konkord: the Android app: up to 1080p at 30 FPS (androidScreen.ts);
    // while it streams, only the size it captures (the capture keeps the size
    // it started with)
    if (this.provider() === "konkord" && hasAndroidScreenPlugin())
      return {
        heights: this.screenshare()
          ? [androidScreenHeight() as StreamFormat["height"]]
          : [...PHONE_STREAM_HEIGHTS],
        fps: [30],
      };
    if (this.provider() === "konkord") {
      // Konkord: 1440p and 60 FPS in the browser too (a project decision), even
      // though it copies the whole screen to memory for every frame, capped
      // at half a core; the stream menu says the desktop app is lighter.
      // (no VIP, no limits by plan: for everyone)
      return { heights: [720, 1080, 1440], fps: [30, HIGH_FPS] };
    }
    const limit = this.limits().video_resolution;
    const fullHd =
      (limit[0] === 0 || limit[0] >= 1920) &&
      (limit[1] === 0 || limit[1] >= 1080);
    return { heights: fullHd ? [720, 1080] : [720], fps: [30] };
  }

  /**
   * Konkord: in the desktop app, getDisplayMedia opens our picker (screens and
   * windows with previews, quality and audio)
   */
  #registerScreenPicker(
    qualities: ReturnType<Voice["getEnabledScreenShareQualities"]>,
    onPick: (
      qualityName: ScreenShareQualityName,
      audio: boolean,
      sourceId?: string,
    ) => void,
    appAudio = false,
    resume?: ShareChoice,
  ) {
    this.#picked = undefined;
    if (!window.native?.onceScreenPicker) return;
    window.native.onceScreenPicker((sources) => {
      // Konkord: starting again after a reload: the same screen / window,
      // quality and audio, no picker (it opens if that window is gone)
      const again = resume && sameSource(sources, resume);
      if (resume && again) {
        window.native.screenPickerCallback(
          again.idx,
          resume.audio && !appAudio,
        );
        this.#picked = resume;
        onPick(resume.quality, resume.audio, again.id);
        return;
      }
      this.openModal({
        type: "screen_share_picker",
        onCancel: () => {
          window.native.screenPickerCallback(-1, false);
        },
        callback: (
          idx: number,
          qualityName: ScreenShareQualityName,
          audio: boolean,
        ) => {
          // with the programs' own sound the desktop app shares the picture only
          window.native.screenPickerCallback(idx, audio && !appAudio);
          const picked = sources.find((source) => source.idx === idx);
          const source = picked?.id;
          if (source)
            this.#picked = {
              source,
              display: picked.displayId,
              quality: qualityName,
              audio,
            };
          onPick(qualityName, audio, source);
        },
        sources: sources,
        qualities: pickerQualities(qualities),
      });
    });
  }

  /** What was picked in the picker: ours once its capture is streaming */
  #picked?: ShareChoice;
  /** The picker is open to change what we stream */
  #picking = false;
  /** When a screen's capture was brought back, the last minute */
  #screenBack: number[] = [];

  /**
   * Konkord: the capture of the screen we stream ended by itself (another
   * screen turned on or off, see screenBack.ts): the same screen again, in the
   * same stream. Who watches keeps the last picture meanwhile; the sound is
   * another capture and goes on
   * @returns false when it didn't come back: the stream ends
   */
  async #bringScreenBack(ended: MediaStreamTrack) {
    const room = untrack(() => this.room());
    const share = untrack(() => this.lastShare());
    /** our stream, while the capture that ended is still its picture */
    const streaming = () => {
      const track = room?.localParticipant.getTrackPublication(
        Track.Source.ScreenShare,
      )?.videoTrack;
      return track instanceof LocalVideoTrack &&
        track.mediaStreamTrack === ended
        ? track
        : undefined;
    };
    const now = Date.now();
    this.#screenBack = this.#screenBack.filter((at) => now - at < 60_000);
    if (
      !share?.display ||
      // (not published yet, or not any more)
      !streaming() ||
      // (ending right at the start: this computer can't capture this way)
      now - this.#shareStartedAt < SCREEN_CAPTURE_FAILED_MS ||
      this.#screenBack.length >= SCREEN_BACK_LIMIT
    )
      return false;
    this.#screenBack.push(now);

    for (const wait of SCREEN_BACK_MS) {
      // (asking again would close the picker the person has open)
      do await new Promise((resolve) => setTimeout(resolve, wait));
      while (this.#picking);
      // (stopped, or another screen picked, meanwhile: nothing to bring back,
      // and livekit no longer listens to the capture that ended)
      if (!streaming()) return false;
      window.native.onceScreenPicker((sources) =>
        window.native.screenPickerCallback(
          sameSource(sources, share)?.idx ?? -1,
          false,
        ),
      );
      const stream = await navigator.mediaDevices
        .getDisplayMedia({ video: true })
        .catch(() => undefined);
      const picture = stream?.getVideoTracks()[0];
      if (!picture) continue;
      const track = streaming();
      if (track) {
        // the size and frame rate it had
        picture.contentHint = ended.contentHint;
        await picture.applyConstraints(ended.getConstraints()).catch(() => {});
        await track.replaceTrack(picture, true).catch(() => {});
      }
      if (
        !track ||
        track.mediaStreamTrack !== picture ||
        // (stopped while it was being swapped)
        room?.localParticipant.getTrackPublication(Track.Source.ScreenShare)
          ?.videoTrack !== track
      ) {
        picture.stop();
        continue;
      }
      this.#direct()?.refreshSource();
      this.#backup()?.refresh();
      console.warn("[konkord] the screen's capture ended: started again");
      return true;
    }
    return false;
  }

  /**
   * Konkord: share another screen or window without stopping the stream: the
   * same stream gets new pictures (and sound), viewers keep watching
   */
  async switchScreenshare() {
    const room = this.room();
    if (!room || !untrack(() => this.screenshare())) return;
    const videoPub = room.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    );
    const video = videoPub?.videoTrack;
    if (!(video instanceof LocalVideoTrack)) return;
    const audioPub = room.localParticipant.getTrackPublication(
      Track.Source.ScreenShareAudio,
    );

    const qualities = this.getEnabledScreenShareQualities();
    const appAudio =
      this.provider() === "konkord" && (await appAudioSupported());
    let picked:
      | { quality: ScreenShareQualityName; audio: boolean; source?: string }
      | undefined;
    this.#registerScreenPicker(
      qualities,
      (quality, audio, source) => {
        picked = { quality, audio, source };
      },
      appAudio,
    );

    let stream: MediaStream;
    this.#picking = true;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          autoGainControl: false,
          echoCancellation: false,
          noiseSuppression: false,
          // the call itself stays out of the stream
          restrictOwnAudio: true,
        } as MediaTrackConstraints,
        // offer "share system audio" for a whole screen too
        systemAudio: "include",
      } as DisplayMediaStreamOptions);
    } catch (e) {
      // Konkord: with a screen already picked it wasn't a cancel, see
      // toggleScreenshare
      if (!isCancelledCapture(e) || picked) {
        this.#reportCapture(e, picked?.source, !!picked?.audio, appAudio);
        this.openModal({ type: "error2", error: mediaError(e, "screen") });
      }
      return;
    } finally {
      this.#picking = false;
    }

    const [newVideo] = stream.getVideoTracks();
    const [newAudio] = stream.getAudioTracks();
    if (!newVideo || !untrack(() => this.screenshare())) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    // Konkord: the old capture is ended once the new one runs (replaceTrack
    // leaves tracks we gave it running: a hidden second capture eating the
    // processor, and the old screen still marked as shared)
    const oldVideo = video.mediaStreamTrack;
    const oldAudio = audioPub?.audioTrack?.mediaStreamTrack;
    // the whole PC's sound (a screen shared with system audio) is the same
    // whichever screen or window comes next
    const oldSystemAudio =
      !!oldAudio &&
      oldAudio.readyState === "live" &&
      (oldVideo.getSettings() as { displaySurface?: string }).displaySurface ===
        "monitor";
    let keepOldAudio = false;
    let replaced = false;

    try {
      await video.replaceTrack(newVideo, true);
      replaced = true;
      this.#setLastShare(this.#picked);
      this.#direct()?.refreshSource();
      // Konkord: the copy through Stoat too (nothing of the old window)
      this.#backup()?.refresh();
      // direct copies get the new track first, then the old capture ends
      if (oldVideo !== newVideo) setTimeout(() => oldVideo.stop(), 1000);
      // the quality picked now (or the one already streaming)
      const format = untrack(() => this.streamFormat());
      if (picked) await this.setStreamQuality(picked.quality);
      else if (format && format !== "text") await this.setStreamFormat(format);

      // Konkord: in the browser's dialog, ticking system audio is the choice
      const wantAudio = picked ? picked.audio : !!audioPub || !!newAudio;
      if (appAudio) {
        // the sound of the new window's program, or of the programs on the new screen
        newAudio?.stop();
        if (picked?.audio && picked.source) {
          await this.appAudio.start(
            room,
            picked.source,
            KONKORD_STREAM_AUDIO_OPTIONS,
          );
        } else {
          await this.appAudio.stop();
        }
      } else if (newAudio && wantAudio) {
        if (audioPub?.audioTrack) {
          await audioPub.audioTrack.replaceTrack(newAudio, true);
          this.#direct()?.refreshSound();
          this.#backup()?.refresh();
        } else {
          await room.localParticipant.publishTrack(newAudio, {
            source: Track.Source.ScreenShareAudio,
            ...(this.provider() === "konkord"
              ? KONKORD_STREAM_AUDIO_OPTIONS
              : {}),
          });
        }
      } else if (wantAudio && !newAudio && oldSystemAudio && audioPub?.track) {
        // the new pick came without "share system audio" (the browser's
        // picker leaves it unticked): keep the PC's sound instead of going
        // silent for everyone watching
        keepOldAudio = true;
      } else {
        newAudio?.stop();
        if (audioPub?.track) {
          await room.localParticipant.unpublishTrack(audioPub.track);
        }
      }
      // (the desktop app's programs' sound is ended by appAudio itself)
      if (!appAudio && oldAudio && !keepOldAudio && oldAudio !== newAudio)
        oldAudio.stop();
    } catch (e) {
      // once swapped in, the new picture is what everyone sees: keep it
      if (!replaced) stream.getTracks().forEach((track) => track.stop());
      this.onErr(e, "screen");
    }
  }

  /**
   * Konkord desktop: put a program's sound in our stream or leave it out (remembered)
   */
  setStreamAppOn(key: string, on: boolean) {
    this.#settings.setStreamAppOff(key, !on);
    this.appAudio.refresh();
  }

  /**
   * Konkord: change resolution and frame rate of our running stream live
   */
  async setStreamFormat(format: StreamFormat, how?: { auto?: boolean }) {
    // Konkord: a format picked by hand is kept: no going back to 60 FPS by
    // itself after it (see streamCrash.ts)
    this.#setStreamHeldTo30(false);
    // Konkord: picked by hand after easing to 30: the note goes, and it
    // doesn't ease again in this stream (the easing itself stopped it)
    if (!how?.auto) this.#setStreamEased();
    const track = this.room()?.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    )?.videoTrack;
    const options = this.streamFormatOptions();
    if (
      !(track instanceof LocalVideoTrack) ||
      !options.heights.includes(format.height) ||
      !options.fps.includes(format.fps)
    ) {
      return;
    }

    await track.applyScreenShareConstraints(
      {
        resolution: {
          frameRate: format.fps,
          width: Math.round((format.height * 16) / 9),
          height: format.height,
        },
        contentHint: "motion",
      },
      {
        maxBitrate: STREAM_BITRATES[`${format.height}-${format.fps}`],
        maxFramerate: format.fps,
      },
    );
    // Konkord: LiveKit writes these only with a new size (senderEncoding.ts)
    await setSenderEncoding(track.sender, {
      maxBitrate: STREAM_BITRATES[`${format.height}-${format.fps}`],
      maxFramerate: format.fps,
    });
    this.#setStreamReshaped((n) => n + 1);
    await track.setDegradationPreference("maintain-framerate").catch(() => {});

    this.#setStreamFormat(format);
    this.#streamQuality = `${format.height}p ${format.fps}`;

    // Remember it for the next stream when it matches a saved quality option
    const name = (
      Object.entries(QUALITY_FORMATS) as [
        ScreenShareQualityName,
        StreamFormat,
      ][]
    ).find(
      ([, preset]) =>
        preset.height === format.height && preset.fps === format.fps,
    )?.[0];
    this.#setStreamQuality(name);
    // Konkord: eased by itself: the next stream starts at what was picked
    if (name && !how?.auto) this.#settings.screenShareQuality = name;
  }

  /**
   * Konkord: our stream at 60 FPS that the computer can't keep up with goes
   * to 30 FPS, the same size, once (streamEase.ts); the streamer is told
   */
  async #easeTo30(format: StreamFormat, info: StreamInfo) {
    if (format.fps <= 30 || !this.streamFormatOptions().fps.includes(30))
      return;
    await this.setStreamFormat(
      { height: format.height, fps: 30 },
      { auto: true },
    ).catch(() => {});
    if (untrack(() => this.streamFormat()) === format) return;
    this.#setStreamEased(format.height);
    if (errorReportsOn())
      konkordVoice.reportError({
        kind: "error",
        name: "StreamEased",
        message: `eased ${format.fps}->30 h${format.height} limit ${info.limit} sent ${info.fps >= 40 ? "40+" : info.fps >= 24 ? "24-40" : "0-24"} capture ${
          info.captureFps === undefined
            ? "?"
            : info.captureFps >= 48
              ? "48+"
              : "0-48"
        } hw ${info.hardware === undefined ? "?" : info.hardware ? "yes" : "no"}`,
      });
  }

  /**
   * Konkord: resume audio playback blocked by the browser (needs a user gesture)
   */
  async startAudio() {
    await this.room()?.startAudio();
    this.#setAudioBlocked(false);
  }

  /**
   * Konkord: whether the call chat can be used (only on our voice server)
   */
  callChatAvailable() {
    return this.state() === "CONNECTED" && this.provider() === "konkord";
  }

  /**
   * Konkord: send a message to everyone connected to the call
   */
  async sendCallMessage(text: string) {
    const room = this.room();
    const trimmed = text.trim().slice(0, CALL_CHAT_MAX_LENGTH);
    if (!room || !trimmed || !this.callChatAvailable()) return;

    const id = ulid();
    await room.localParticipant.publishData(
      new TextEncoder().encode(JSON.stringify({ id, text: trimmed })),
      { reliable: true, topic: CALL_CHAT_TOPIC },
    );
    this.addCallMessage({
      id,
      from: room.localParticipant.identity,
      text: trimmed,
      at: Date.now(),
    });
  }

  /**
   * Konkord: start or stop watching a participant's screen share
   * (streams are only received while watched)
   */
  toggleWatch(identity: string, watch = !this.watching().has(identity)) {
    // a choice of the viewer's own replaces watching again on its own
    this.#rewatch.delete(identity);
    // Konkord: never the stream of someone whose video the viewer left out
    // (also stops the ways a stream comes back by itself)
    if (watch && this.#settings.getUserVideoHidden(identity)) return;
    if (this.watching().has(identity) === watch) return;

    const next = new Set(this.watching());
    if (watch) next.add(identity);
    else next.delete(identity);
    this.#setWatching(next);
    this.applyWatching();
  }

  /**
   * Konkord: watch a stream again from scratch when the picture got stuck: a
   * new direct connection and a fresh copy from the server
   */
  reloadStream(identity: string) {
    const room = this.room();
    if (!room || !untrack(() => this.watching()).has(identity)) return;
    // repeated clicks would look like hammering the streamer
    if (this.#reloading.has(identity)) return;
    this.#reloading.add(identity);

    // the server copy goes first, so dropping the direct one doesn't bring
    // the old server copy back
    // (someone only on Stoat's app isn't in our room)
    const participant = room.remoteParticipants.get(identity);
    for (const publication of participant?.trackPublications.values() ?? []) {
      if (publication.source === Track.Source.ScreenShare)
        publication.setSubscribed(false);
    }
    untrack(() => this.#direct())?.unwatch(identity);
    // the copy through Stoat too: asked again if the direct one fails
    untrack(() => this.#backup())?.done(identity);
    this.applyWatching();
    setTimeout(() => {
      this.#reloading.delete(identity);
      this.applyWatching();
    }, 1500);
  }

  /** Konkord: streams being watched again from scratch (see reloadStream) */
  #reloading = new Set<string>();

  /**
   * Konkord: streams we were watching when they ended, by when: watched
   * again on their own if they come back within REWATCH_MS
   */
  #rewatch = new Map<string, number>();

  /**
   * Konkord: a stream we may be watching ended (or its streamer left)
   */
  #stoppedWatching(identity: string) {
    // the stream's tracks go first, then the streamer leaving: only the
    // first one counts (a second call would forget the re-watch)
    if (!untrack(() => this.watching()).has(identity)) return;
    this.toggleWatch(identity, false);
    this.#rewatch.set(identity, Date.now());
  }

  /**
   * Konkord: subscribe to the streams we watch and tell everyone what we are watching
   */
  private applyWatching() {
    const room = this.room();
    if (!room) return;

    // Konkord (one call): someone only on Stoat's app whose
    // stream ended is no longer watched (that applies it all again)
    const bridge = untrack(() => this.#bridge());
    const there = untrack(() => bridge?.people() ?? []);
    const ended = there.find(
      (identity) =>
        untrack(() => this.watching()).has(identity) &&
        !bridge?.streams(identity),
    );
    if (ended) return this.#stoppedWatching(ended);

    const watching = untrack(() => this.watching());
    const direct = untrack(() => this.#direct());
    for (const participant of room.remoteParticipants.values()) {
      // Konkord: being watched again from scratch, picked up once it settles
      if (this.#reloading.has(participant.identity)) continue;
      const watch = watching.has(participant.identity);

      // Konkord: ask for the stream directly; on Stoat's servers their copy
      // of the picture is left out once it arrives (the sound comes through them)
      const streaming = !!participant.getTrackPublication(
        Track.Source.ScreenShare,
      );
      if (watch && streaming) direct?.watch(participant.identity);
      else direct?.unwatch(participant.identity);
      const covered = untrack(() => !!direct?.covers(participant.identity));

      // a stream can have several sound tracks (one per program)
      for (const publication of participant.trackPublications.values()) {
        // Konkord: on our voice server the picture never comes through it
        // (a project decision: no stream costs on the server), only directly
        const want =
          watch &&
          !(
            (publication.source === Track.Source.ScreenShare && covered) ||
            untrack(() => this.provider()) === "konkord"
          );
        if (
          (publication.source === Track.Source.ScreenShare ||
            publication.source === Track.Source.ScreenShareAudio) &&
          publication.isSubscribed !== want
        ) {
          publication.setSubscribed(want);
        }
      }
    }

    // Konkord (one call): people only on Stoat's app stream
    // there, straight from Stoat's call
    untrack(() => this.#backup())?.watchThere(
      new Set(
        there.filter(
          (identity) =>
            watching.has(identity) && !this.#reloading.has(identity),
        ),
      ),
    );

    if (room.state === ConnectionState.Connected) {
      room.localParticipant
        .setAttributes({ [WATCHING_ATTRIBUTE]: [...watching].join(",") })
        // Stoat's voice servers may not allow attributes
        .catch(() => {});
    }
  }

  /**
   * Konkord: on our voice server, receive every camera that is on directly
   * (never through the server); elsewhere cameras come as before
   */
  #applyCameras() {
    const room = this.room();
    if (!room) return;
    // Konkord (one call): the cameras of people only on
    // Stoat's app come from Stoat's call (stoatBridge.ts)
    const bridge = untrack(() => this.#bridge());
    bridge?.setSeen(
      new Set(
        untrack(() => bridge.people()).filter(
          (identity) => !this.#settings.getCameraBlocked(identity),
        ),
      ),
    );
    const cams = untrack(() => this.#directCam());
    const ours = untrack(() => this.provider()) === "konkord";
    for (const participant of room.remoteParticipants.values()) {
      const publication = participant.getTrackPublication(Track.Source.Camera);
      // Konkord: the viewer chose not to see this person's video, or hasn't
      // accepted their camera yet (cameraBlocked)
      const hidden = this.#settings.getCameraBlocked(participant.identity);
      // a camera the server was already sending (Stoat's voice servers, where
      // the tile asks for it) stops too: the tile that would cancel it is gone
      if (hidden && publication?.isSubscribed) publication.setSubscribed(false);
      if (!cams) continue;
      const on = cameraWanted({
        published: !!publication,
        muted: !!publication?.isMuted,
        hidden,
      });
      if (ours && on) {
        cams.watch(participant.identity);
        if (publication?.isSubscribed) publication.setSubscribed(false);
      } else cams.unwatch(participant.identity);
    }
  }

  /**
   * Konkord: the list of people whose video the viewer leaves out changed
   * (state.voice.setUserVideoHidden): stop watching their streams and
   * receiving their cameras, or receive the cameras again
   */
  applyHiddenVideo() {
    for (const identity of untrack(() => this.watching()))
      if (this.#settings.getUserVideoHidden(identity))
        this.toggleWatch(identity, false);
    this.#applyCameras();
  }

  /**
   * Konkord: identities watching the given participant's screen share
   */
  viewersOf(identity: string): string[] {
    this.#attributesVersion();
    const room = this.room();
    if (!room) return [];

    const viewers = [...room.remoteParticipants.values()]
      .filter((participant) => watchingOf(participant).includes(identity))
      .map((participant) => participant.identity);

    if (this.watching().has(identity)) {
      viewers.push(room.localParticipant.identity);
    }

    return viewers;
  }

  /**
   * Konkord: what the given streamer reports about their outgoing stream
   */
  streamInfo(identity: string): StreamInfo | undefined {
    this.#attributesVersion();
    const raw =
      this.room()?.remoteParticipants.get(identity)?.attributes[
        STREAM_ATTRIBUTE
      ];
    if (!raw) return;
    try {
      return JSON.parse(raw) as StreamInfo;
    } catch {
      return;
    }
  }

  /**
   * Konkord: the sounds of the streams we watch, arriving directly
   */
  directSounds() {
    return [
      ...(this.#direct()?.sounds() ?? []),
      // Konkord: a stream's sound coming through Stoat (stoatBackup.ts)
      ...(this.#backup()?.sounds() ?? []),
    ];
  }

  /**
   * Konkord: voices arriving directly, heard instead of the server's copy
   * (see directVoice.ts)
   */
  directVoices(): DirectVoiceTrack[] {
    return [
      ...(this.#directVoice()?.voices() ?? []),
      // Konkord (one call): people only on Stoat's app
      ...(this.#bridge()?.voices() ?? []),
    ];
  }

  /** Konkord: whether this person's voice is heard directly right now */
  hearsDirect(identity: string) {
    return this.#directVoice()?.hears(identity) ?? false;
  }

  /** Konkord: our way to the server is long: direct links are asked for */
  directVoiceAsking() {
    return this.#directVoice()?.asking() ?? false;
  }

  /** Konkord: the direct voice links, for the call quality details */
  directVoiceInfo() {
    return this.#directVoice()?.info() ?? [];
  }

  /**
   * Konkord: picture of a stream we watch when it comes straight from the
   * streamer (undefined while it comes through the server)
   */
  directStream(identity: string) {
    // Konkord: or its copy through Stoat when no direct link (stoatBackup.ts)
    return (
      this.#direct()?.stream(identity) ??
      this.#backup()?.streams().get(identity)
    );
  }

  /**
   * Konkord: why a stream we watch has no direct picture (full, failed...)
   */
  directStatus(identity: string) {
    // Konkord: through Stoat: said while it comes, nothing once on
    const backup = this.#backup()?.status().get(identity);
    if (backup === "on") return undefined;
    if (backup === "asking") return "stoat" as const;
    return this.#direct()?.status(identity);
  }

  /**
   * Konkord: our place in line for someone's full stream (1: next)
   */
  placeInLine(identity: string) {
    return this.#direct()?.placeInLine(identity);
  }

  /**
   * Konkord: how many may watch our stream directly changed: applied now
   */
  applyStreamLimit() {
    untrack(() => this.#direct())?.applyLimit();
    // (a place may have opened for the copy someone waits for)
    untrack(() => this.#backup())?.refresh();
  }

  /**
   * Konkord: someone's camera when it comes straight from them
   */
  directCamera(identity: string) {
    return (
      this.#directCam()?.stream(identity) ??
      // Konkord: someone only on Stoat's app, from Stoat's call
      this.#bridge()?.cameras().get(identity)
    );
  }

  /**
   * Konkord: the first-time microphone test is done or skipped: go on to
   * the call that was waiting for it
   */
  finishMicCheck(join: boolean) {
    const channel = untrack(() => this.askMicCheck());
    setMicChecked();
    this.#setAskMicCheck();
    if (join && channel) void this.connect(channel);
  }

  /**
   * Konkord: why someone's camera hasn't come directly yet
   */
  directCameraStatus(identity: string) {
    return this.#directCam()?.status(identity);
  }

  /**
   * Konkord: receiver of a direct stream, for the stats panel
   */
  directReceiver(identity: string) {
    return this.#direct()?.receiver(identity);
  }

  /**
   * Konkord: receiver of a stream's copy through Stoat, for the stats panel
   * (the panel stayed empty for it)
   */
  stoatReceiver(identity: string) {
    return this.#direct()?.receiver(identity)
      ? undefined
      : this.#backup()?.receiver(identity);
  }

  /** Konkord: what we asked a direct streamer for (stats panel) */
  directAsked(identity: string) {
    return this.#direct()?.asked(identity);
  }

  /**
   * Konkord: how our stream is going out directly, for the stats panel
   */
  directSending() {
    return this.#direct()?.sending();
  }

  /**
   * Konkord: how big an element shows a direct stream (0 once gone), the
   * streamer sends no more than that
   */
  reportDirectSize(
    identity: string,
    element: object,
    height: number,
    camera = false,
  ) {
    (camera ? this.#directCam() : this.#direct())?.reportSize(
      identity,
      element,
      height,
    );
  }

  /**
   * Konkord: identities whose screen share the given participant is watching
   */
  watchingBy(identity: string): string[] {
    this.#attributesVersion();
    const room = this.room();
    if (!room) return [];
    if (identity === room.localParticipant.identity) {
      return [...this.watching()];
    }

    const participant = room.remoteParticipants.get(identity);
    return participant ? watchingOf(participant) : [];
  }

  /**
   * Konkord: play a sound when someone starts or stops watching our stream
   */
  private onAttributesChanged() {
    this.#bumpAttributes();

    const room = this.room();
    if (!room) return;

    const viewers = new Set(
      untrack(() => this.viewersOf(room.localParticipant.identity)),
    );

    if (untrack(() => this.screenshare())) {
      for (const viewer of viewers) {
        if (!this.#myViewers.has(viewer))
          this.sound.playSound("streamViewerJoin");
      }
      for (const viewer of this.#myViewers) {
        if (!viewers.has(viewer)) this.sound.playSound("streamViewerLeave");
      }
    }

    this.#myViewers = viewers;
  }

  /** Konkord: when the call last joined ours again after losing it */
  #rejoinedAt = -Infinity;

  /**
   * Konkord: the link to our call ended mid-call (not by us, not by the
   * server taking us out). Our server answering: the call joins it again
   * (once in a while, see KONKORD_REJOIN_EVERY_MS); otherwise Stoat's
   */
  async #afterLostLink(channel: Channel, superseded: () => boolean) {
    const now = Date.now();
    if (
      now - this.#rejoinedAt >= KONKORD_REJOIN_EVERY_MS &&
      (await konkordVoice.answersNow())
    ) {
      if (superseded()) return;
      this.#rejoinedAt = Date.now();
      console.warn(
        "[konkord] call link lost, our server answers: joining again",
      );
      // (a check that failed while this computer's internet was out marked
      // it down: connect() would pick Stoat's)
      konkordVoice.confirmOnline();
      // (the same channel: the switch sound, not the leave and join ones)
      this.#switchedCall = true;
      return this.connect(channel, undefined, { moved: true }).catch(
        (err: unknown) => {
          console.error("[konkord] joining again failed", err);
          void this.fallbackToStoat(channel);
        },
      );
    }
    if (superseded()) return;
    console.warn("[konkord] voice server lost, falling back to Stoat");
    return this.fallbackToStoat(channel);
  }

  /**
   * Konkord: reconnect the channel through Stoat's voice after ours failed
   */
  private async fallbackToStoat(channel: Channel) {
    konkordVoice.reportFailure();

    // Our own network is down, nothing to fall back to
    if (!navigator.onLine) {
      this.#setState("DISCONNECTED");
      return;
    }

    try {
      await this.connect(channel, undefined, { forceStoat: true });
    } catch (err) {
      console.error("[konkord] fallback to Stoat failed", err);
      this.#setState("DISCONNECTED");
    }
  }

  /**
   * @param options.silent no leave sound (switching to another call)
   */
  disconnect(options?: { silent?: boolean }) {
    this.#connectGen++;
    this.device.releaseWakeLock();
    try {
      // Konkord: also cancels a mic test that is still starting
      this.stopMicTest(false);

      const room = this.room();
      if (!room) return;

      // Konkord: a device change still waiting belongs to the call that ends
      clearTimeout(this.#deviceChangeTimer);
      this.#defaultLabels = {};

      // Konkord: the gateway's room list lags a few seconds behind, don't keep
      // showing ourselves in the call we just left
      const left = this.channel();
      if (left) konkordVoice.markLeft(left.id, room.localParticipant.identity);

      this.#direct()?.close();
      this.#setDirect();
      this.#backup()?.close();
      this.#setBackup();
      this.#bridge()?.close();
      this.#setBridge();
      this.#directCam()?.close();
      this.#setDirectCam();
      this.#directVoice()?.close();
      this.#setDirectVoice();
      // Konkord: LiveKit only ends the processing once it has started: left
      // in its first moments, it ran until the app closed
      void this.voiceProcessor?.destroy();
      this.voiceProcessor = undefined;
      room.removeAllListeners();
      room.disconnect();

      batch(() => {
        this.#setState("READY");
        this.#setRoom();
        this.#setChannel();
        this.#setProvider();
        this.#setWatching(new Set<string>());
        this.#rewatch.clear();
        this.#setCallMessages([]);
        this.#setCallChatOpen(false);
        this.#setCallChatUnread(0);
        this.#setAudioBlocked(false);
        this.#setStreamFit();
        this.#setLayout();
        this.vidTracks = () => [];
        this.#everyVidTrack = () => [];
      });

      this.screenShareTracks = new Set();
      konkordVoice.refreshRooms();

      if (!options?.silent) this.sound.playSound("userLeaveVoice");
    } catch (e) {
      this.onErr(e);
    }
  }

  async toggleDeafen(fromMute?: boolean) {
    try {
      const room = this.room();
      if (!room) throw "invalid state";

      // Konkord: end the mic test first
      if (untrack(() => this.micTest())) this.stopMicTest(false);

      const { deafen, micOn } = this.#settings;
      this.#settings.deafen = !deafen;
      if (fromMute) this.#settings.micOn = true;
      this.sound.playSound(deafen ? "undeafen" : "deafen");
      this.publishDeafened();
      await this.#applyMic(room, () => {
        this.#settings.deafen = deafen;
        this.#settings.micOn = micOn;
        this.publishDeafened();
      });
    } catch (e) {
      this.onErr(e, "microphone");
    }
  }

  /**
   * Konkord: open or close the microphone as mute and deafen say now. Decided
   * from them, never from the published microphone: while the call connects
   * nothing is published yet, and a press meant to close it opened it
   * @param undo the microphone didn't open: the press is taken back
   */
  async #applyMic(room: Room, undo: () => void) {
    // (with push to talk / push to mute the key decides)
    if (this.#keyControlsMic()) return this.#syncPushToTalk();
    // (the call opens it, or not, once connected; after reconnecting it
    // doesn't, so that one is told now)
    if (untrack(() => this.state()) === "CONNECTING") return;
    const want = this.#wantMic() && this.speakingPermission;
    try {
      await room.localParticipant.setMicrophoneEnabled(want);
    } catch (e) {
      // (left or moved meanwhile: says nothing about the call we are in now)
      if (untrack(() => this.room()) !== room) return;
      // (closing one that was still opening fails with it: closed all the
      // same, and the press stands)
      if (!want && !room.localParticipant.isMicrophoneEnabled) return;
      undo();
      throw e;
    }
    // (it opened late: closed again if mute was pressed meanwhile)
    if (want) void this.#syncPushToTalk();
  }

  /**
   * Konkord: whether the microphone should be sending right now
   */
  #wantMic() {
    return (
      this.#settings.micOn &&
      !this.#settings.deafen &&
      (!this.#settings.pushToTalk || untrack(() => this.pushToTalkHeld())) &&
      !(this.#pushToMuteOn() && untrack(() => this.pushToMuteHeld()))
    );
  }

  /**
   * Konkord: push to mute only applies while push to talk is off
   */
  #pushToMuteOn() {
    return this.#settings.pushToMute && !this.#settings.pushToTalk;
  }

  /**
   * Konkord: a key opens (push to talk) or closes (push to mute) the mic
   */
  #keyControlsMic() {
    return this.#settings.pushToTalk || this.#pushToMuteOn();
  }

  /**
   * Konkord: push to talk key pressed / released (from the page or, in the
   * desktop app, anywhere on the system)
   */
  setPushToTalk(down: boolean) {
    clearTimeout(this.#pushToTalkRelease);
    if (down) {
      this.#setPushToTalkHeld(true);
    } else {
      // a short tail so the end of the last word isn't cut
      this.#pushToTalkRelease = setTimeout(
        () => this.#setPushToTalkHeld(false),
        PUSH_TO_TALK_RELEASE_MS,
      );
    }
  }

  /**
   * Konkord: push to mute key pressed / released (from the page or, in the
   * desktop app, anywhere on the system)
   */
  setPushToMute(down: boolean) {
    clearTimeout(this.#pushToMuteRelease);
    if (down) {
      this.#setPushToMuteHeld(true);
    } else {
      // a short tail so the end of what was said in the game isn't heard here
      this.#pushToMuteRelease = setTimeout(
        () => this.#setPushToMuteHeld(false),
        PUSH_TO_TALK_RELEASE_MS,
      );
    }
  }

  /**
   * Konkord: open / close the mic to match push to talk
   */
  async #syncPushToTalk() {
    const room = untrack(() => this.room());
    if (
      !room ||
      untrack(() => this.state()) !== "CONNECTED" ||
      untrack(() => this.micTest()) ||
      !this.speakingPermission
    )
      return;
    const want = this.#wantMic();
    if (room.localParticipant.isMicrophoneEnabled === want) return;
    await room.localParticipant
      .setMicrophoneEnabled(want)
      .catch((err) => console.error("[konkord] push to talk failed", err));
  }

  /**
   * Konkord: move the running call to another input / output device (device
   * pickers outside the call, like the settings page, only save the choice)
   */
  applyDevice(
    kind: "audioinput" | "audiooutput" | "videoinput",
    deviceId = "default",
  ) {
    if (kind === "videoinput") {
      // (after a camera that is starting again at another size)
      this.#cameraChange = this.#cameraChange.then(() =>
        this.#enqueueDevice(() => this.#switchCamera(deviceId)),
      );
      return this.#cameraChange;
    }
    return this.#enqueueDevice(() => this.#switchDevice(kind, deviceId));
  }

  /**
   * Konkord: another camera picked in the middle of a call: one that is on
   * starts again on it (still published: a moment frozen for the others), one
   * that is off uses it when turned on. Until 23/11 the choice was only read
   * when entering the call.
   */
  async #switchCamera(deviceId: string) {
    const room = untrack(() => this.room());
    if (!room) return;

    const cameras = (
      await navigator.mediaDevices
        .enumerateDevices()
        .catch(() => [] as MediaDeviceInfo[])
    )
      .filter((device) => device.kind === "videoinput" && device.deviceId)
      .map((device) => device.deviceId);
    // cameras have no "default" entry: the system's one is listed first. It
    // is also the one used when the camera picked is not plugged in (asked
    // for by name, a camera that is gone fails to turn on)
    const system = cameras[0];
    const id = cameras.includes(deviceId) ? deviceId : system;
    // (no camera, or none allowed yet: the next one turned on is the system's)
    if (!id || untrack(() => this.room()) !== room) return;

    // the camera capturing right now, if any (off, it is only muted)
    const published = room.localParticipant.getTrackPublication(
      Track.Source.Camera,
    )?.videoTrack;
    const capturing =
      published && !published.isMuted
        ? published.mediaStreamTrack.getSettings().deviceId
        : undefined;
    // already the one in use (the system's camera picked by name, a change
    // of devices that is not about this camera): nothing starts again
    if (
      capturing === id ||
      (!capturing && room.getActiveDevice("videoinput") === id)
    )
      return;

    // (asked for exactly: as a preference, Chrome may give another camera)
    const use = async (camera: string) => {
      await room.switchActiveDevice("videoinput", camera);
      // ...but the next camera turned on asks for it by name only: the
      // library then tries another camera when this one is gone, where
      // "exactly" (what the switch leaves) would fail to turn on
      if (room.options.videoCaptureDefaults)
        room.options.videoCaptureDefaults.deviceId = camera;
    };
    try {
      await use(id);
    } catch (err) {
      console.error(`[konkord] couldn't switch the camera to ${id}`, err);
      // taken by another program, or unplugged this very moment: the capture
      // that was running is already stopped, so back on the system's camera
      if (id !== system)
        await use(system).catch((err) =>
          console.error("[konkord] couldn't switch the camera back", err),
        );
      // nothing captures: off, rather than "on" with a black picture
      const camera = room.localParticipant.getTrackPublication(
        Track.Source.Camera,
      )?.videoTrack;
      if (
        camera &&
        room.localParticipant.isCameraEnabled &&
        camera.mediaStreamTrack.readyState === "ended"
      )
        await this.toggleCamera();
    }
  }

  /**
   * Konkord: run a device change after the previous ones; a stuck one (device
   * held exclusively by another app, permission prompt) can't block the rest
   */
  #enqueueDevice(task: () => Promise<unknown>) {
    const run = () =>
      Promise.race([task(), sleep(DEVICE_SWITCH_TIMEOUT_MS)])
        .then(() => {})
        .catch((err) => console.error("[konkord] device change failed", err));
    this.#deviceQueue = this.#deviceQueue.then(run);
    return this.#deviceQueue;
  }

  async #switchDevice(kind: "audioinput" | "audiooutput", deviceId: string) {
    const room = untrack(() => this.room());
    if (!room) return;

    // "default" is a device of its own only in Chromium. Firefox and Safari
    // list the real ones and refuse exactly "default" (measured in Firefox),
    // with the capture before already stopped: the microphone picked
    // unplugged, or "default" picked again, left the microphone silent for
    // the rest of the call. There the browser is asked for any microphone,
    // which is its default one
    const toSystem = async (again: boolean) => {
      if (kind === "audioinput" && !(await hasDefaultDevice(kind))) {
        // (nothing to compare with: left alone while the call already
        // captures whatever the browser gives, so entering a call or a
        // device coming and going doesn't start the microphone again)
        const asked = room.options.audioCaptureDefaults?.deviceId;
        const anyMicrophone = asked === undefined || asked === "default";
        const live =
          microphoneCapture(this.getMicrophoneTrack()?.audioTrack)
            ?.readyState === "live";
        if (anyMicrophone && live && !again) return;
        await room.switchActiveDevice(kind, "default", false);
      } else if (again || room.getActiveDevice(kind) !== "default") {
        await room.switchActiveDevice(kind, "default");
      }
    };

    let active: string | undefined = deviceId;
    try {
      if (deviceId === "default") await toSystem(false);
      else if (room.getActiveDevice(kind) !== deviceId)
        await room.switchActiveDevice(kind, deviceId);
    } catch (err) {
      console.error(`[konkord] couldn't switch ${kind} to ${deviceId}`, err);
      active = undefined;
      // the device is gone or busy: never leave the call without a device
      if (deviceId !== "default") {
        await toSystem(true)
          .then(() => (active = "default"))
          .catch((err) =>
            console.error(`[konkord] couldn't switch ${kind} back`, err),
          );
      }
    }

    if (kind === "audiooutput") {
      // only recreate the audio on a device that actually took over
      if (active) this.#setOutputDevice(active);
    } else {
      // a failed capture leaves an ended track behind, so nobody hears us
      const track = this.getMicrophoneTrack()?.audioTrack;
      if (track && microphoneCapture(track)?.readyState === "ended") {
        await track
          .restartTrack()
          .catch((err) =>
            console.error("[konkord] couldn't restart the microphone", err),
          );
      }
    }
  }

  /**
   * Konkord: follow device changes while in a call. Chromium keeps capturing
   * and playing on the old device when the system default changes, and a
   * preferred device that comes back (headset plugged in again) is used again.
   * Debounced: Bluetooth headsets fire several changes while switching profile
   */
  onDeviceChange() {
    clearTimeout(this.#deviceChangeTimer);
    this.#deviceChangeTimer = setTimeout(
      () => void this.#handleDeviceChange(),
      DEVICE_CHANGE_DEBOUNCE_MS,
    );
  }

  /**
   * Konkord: a call just started: remember the default devices' names, what
   * later changes are compared with (nothing is switched now)
   */
  noteDevices() {
    void this.#handleDeviceChange(true);
  }

  async #handleDeviceChange(noteOnly = false) {
    const gen = ++this.#deviceChangeGen;
    // out of a call there is nothing to follow (the next call reads them)
    if (!untrack(() => this.room())) {
      this.#defaultLabels = {};
      return;
    }
    const devices = await navigator.mediaDevices
      .enumerateDevices()
      .catch(() => [] as MediaDeviceInfo[]);
    // a newer change already read the devices
    if (gen !== this.#deviceChangeGen) return;
    const room = untrack(() => this.room());

    // the camera too: the one picked is used again when plugged back, and
    // the system's one takes over when it is gone (nothing starts again when
    // the change is not about the camera in use: see #switchCamera)
    if (room && !noteOnly)
      void this.applyDevice(
        "videoinput",
        this.#settings.preferredVideoDevice ?? "default",
      );

    for (const kind of ["audioinput", "audiooutput"] as const) {
      const label = devices.find(
        (d) => d.kind === kind && d.deviceId === "default",
      )?.label;
      const previous = this.#defaultLabels[kind];
      this.#defaultLabels[kind] = label;
      if (!room || noteOnly) continue;

      const preferred =
        (kind === "audioinput"
          ? this.#settings.preferredAudioInputDevice
          : this.#settings.preferredAudioOutputDevice) ?? "default";
      const available = devices.some(
        (d) => d.kind === kind && d.deviceId === preferred,
      );

      if (preferred !== "default") {
        // unplugged: fall back to the default one, plugged back: return to it
        void this.applyDevice(kind, available ? preferred : "default");
      } else if (previous && label && label !== previous) {
        if (kind === "audioinput") {
          const track = this.getMicrophoneTrack()?.audioTrack;
          if (track) void this.#enqueueDevice(() => track.restartTrack());
        } else {
          this.#setOutputEpoch((epoch) => epoch + 1);
        }
      }
    }
  }

  /**
   * Konkord: the call fell back to Stoat's voice server on a server that uses
   * ours (everyone still hears us: the others' apps bridge it)
   */
  onFallback() {
    const channel = this.channel();
    return (
      this.provider() === "stoat" &&
      !!channel &&
      konkordVoice.enabledFor(channel)
    );
  }

  /**
   * Konkord: move a fallen back call to our voice server again; throws when it
   * is still unavailable
   */
  async retryKonkord() {
    const channel = untrack(() => this.channel());
    if (!channel) return;
    await konkordVoice.retryNow();
    if (!konkordVoice.activeFor(channel)) {
      throw new Error("Konkord voice is still unavailable");
    }
    await this.connect(channel);
    if (untrack(() => this.provider()) !== "konkord") {
      throw new Error("Konkord voice is still unavailable");
    }
  }

  /**
   * Konkord: tell the others in the call whether we are deafened
   */
  private publishDeafened() {
    const local = this.room()?.localParticipant;
    if (!local) return;
    const value = this.#settings.deafen ? "1" : "";
    if ((local.attributes[DEAFENED_ATTRIBUTE] ?? "") === value) return;
    local
      .setAttributes({ [DEAFENED_ATTRIBUTE]: value })
      // Stoat's voice servers may not allow attributes
      .catch(() => {});
  }

  /**
   * Konkord: whether someone in the call is deafened
   */
  isDeafened(identity: string) {
    this.#attributesVersion();
    const room = this.room();
    if (!room) return false;
    if (identity === room.localParticipant.identity) return this.deafen();
    return (
      room.remoteParticipants.get(identity)?.attributes[DEAFENED_ATTRIBUTE] ===
      "1"
    );
  }

  /**
   * Konkord: hear your own microphone while muted in the call
   */
  async startMicTest() {
    const room = this.room();
    if (!room || untrack(() => this.micTest()) || this.#micTestPending) return;
    this.#micTestPending = true;
    const gen = ++this.#micTestGen;
    const stale = () => gen !== this.#micTestGen || this.room() !== room;

    try {
      const stream = await this.#processMicTest(
        await navigator.mediaDevices.getUserMedia({
          audio: this.micTestConstraints(),
        }),
      );
      if (stale()) {
        this.#releaseMicTest(stream);
        return;
      }

      // nobody in the call hears the test
      const restore = room.localParticipant.isMicrophoneEnabled;
      if (restore) await room.localParticipant.setMicrophoneEnabled(false);
      if (stale()) {
        // stopped (or left) while muting: undo what we just did
        this.#releaseMicTest(stream);
        if (restore && this.room() === room && !this.#settings.deafen) {
          // Konkord: not while push to mute is held / push to talk let go
          await room.localParticipant.setMicrophoneEnabled(this.#wantMic());
        }
        return;
      }

      this.#micTestRestoreMic = restore;
      this.#setMicTest(stream);
    } finally {
      this.#micTestPending = false;
    }
  }

  /**
   * Konkord: run the test through the same processing as the call (noise
   * suppression, input volume, limiter), so it sounds like what others hear
   */
  async #processMicTest(raw: MediaStream): Promise<MediaStream> {
    const track = raw.getAudioTracks()[0];
    if (!track) return raw;

    const processor = new VoiceProcessor(this.#settings, { reports: false });
    try {
      await processor.init({
        track,
        kind: Track.Kind.Audio,
      } as AudioProcessorOptions);
    } catch (err) {
      console.error("[konkord] mic test without processing", err);
      void processor.destroy();
      return raw;
    }
    if (!processor.processedTrack) {
      void processor.destroy();
      return raw;
    }

    const stream = new MediaStream([processor.processedTrack]);
    this.#micTestParts.set(stream, { raw, processor });
    return stream;
  }

  #releaseMicTest(stream: MediaStream) {
    stream.getTracks().forEach((track) => track.stop());
    const parts = this.#micTestParts.get(stream);
    if (!parts) return;
    this.#micTestParts.delete(stream);
    parts.raw.getTracks().forEach((track) => track.stop());
    void parts.processor.destroy();
  }

  /**
   * Konkord: same capture settings as the call (processing is added on top)
   */
  private micTestConstraints(): MediaTrackConstraints {
    return {
      deviceId: this.#settings.preferredAudioInputDevice,
      echoCancellation: this.#settings.echoCancellation,
      noiseSuppression: this.#settings.noiseSupression === "browser",
      autoGainControl: this.#settings.autoGainControl,
      voiceIsolation: this.#settings.noiseSupression === "browser",
    } as MediaTrackConstraints;
  }

  /**
   * Konkord: stop the microphone test (and unmute again if we were talking before)
   */
  stopMicTest(restore = true) {
    // also cancels a test that is still starting
    this.#micTestGen++;
    const stream = untrack(() => this.micTest());
    if (!stream) return;
    this.#releaseMicTest(stream);
    this.#setMicTest();

    const room = this.room();
    // Konkord: with push to talk / push to mute the key decides (it may have
    // been pressed or let go during the test)
    if (restore && room && this.#keyControlsMic()) {
      void this.#syncPushToTalk();
    } else if (
      restore &&
      room &&
      this.#micTestRestoreMic &&
      !this.#settings.deafen
    ) {
      void room.localParticipant.setMicrophoneEnabled(true);
    }
    this.#micTestRestoreMic = false;
  }

  /**
   * Konkord: microphone test with another input device (the old one keeps
   * playing until the new one is ready, and stays if the new one fails)
   */
  async restartMicTest() {
    const old = untrack(() => this.micTest());
    if (!old) return;
    const gen = this.#micTestGen;

    try {
      const stream = await this.#processMicTest(
        await navigator.mediaDevices.getUserMedia({
          audio: this.micTestConstraints(),
        }),
      );
      if (gen !== this.#micTestGen || untrack(() => this.micTest()) !== old) {
        this.#releaseMicTest(stream);
        return;
      }
      this.#releaseMicTest(old);
      this.#setMicTest(stream);
    } catch (err) {
      console.error("[konkord] mic test device switch failed", err);
    }
  }

  /**
   * Konkord: whether any noise suppression is active
   */
  noiseSuppression() {
    return (this.#settings.noiseSupression ?? "browser") !== "disabled";
  }

  /**
   * Konkord: quick toggle between disabled and the last used noise suppression mode
   */
  toggleNoiseSuppression() {
    const current = this.#settings.noiseSupression ?? "browser";
    if (current === "disabled") {
      this.#settings.noiseSupression = this.#lastNoiseSuppression;
    } else {
      this.#lastNoiseSuppression = current;
      this.#settings.noiseSupression = "disabled";
    }
  }

  async toggleMute() {
    // Konkord: the mute button also ends the microphone test
    if (untrack(() => this.micTest())) {
      this.stopMicTest();
      return;
    }
    if (this.#settings.deafen) {
      this.toggleDeafen(true);
      return;
    }
    try {
      const room = this.room();
      if (!room) throw "invalid state";
      // Konkord: with push to talk, muting means the key does nothing; with
      // push to mute, the mic stays off when the key is let go
      const { micOn } = this.#settings;
      this.#settings.micOn = !micOn;
      this.sound.playSound(micOn ? "mute" : "unmute");
      await this.#applyMic(room, () => (this.#settings.micOn = micOn));
    } catch (e) {
      this.onErr(e, "microphone");
    }
  }

  async toggleCamera() {
    try {
      const room = this.room();
      if (!room) throw "invalid state";
      const enable = !room.localParticipant.isCameraEnabled;
      // Konkord: the channel takes away "Vídeo": said before the camera opens
      if (enable && !mayPublish(room.localParticipant.permissions, "camera"))
        throw new Error(refused("camera"));
      // Konkord: the size the person chose (720p to 2K); Stoat's voice
      // servers take out of the call whoever sends a picture above their
      // limit, which is below Full HD
      const preset = enable
        ? cameraPreset(
            this.#settings.cameraHeight,
            this.provider() !== "konkord" ? this.stoatCameraLimit() : undefined,
          )
        : undefined;
      await room.localParticipant.setCameraEnabled(
        enable,
        preset && { resolution: preset.resolution },
        preset && { videoEncoding: preset.encoding },
      );

      this.#setVideo(room.localParticipant.isCameraEnabled);
    } catch (e) {
      this.onErr(e, "camera");
    }
  }

  /**
   * Konkord: the camera's largest picture changed: a camera that is on
   * starts again at the new size (a second off)
   */
  setCameraHeight(height: CameraHeight) {
    this.#settings.cameraHeight = height;
    // one change at a time: a second pick while the camera is starting again
    // waits for it, and then applies its own size
    this.#cameraChange = this.#cameraChange.then(() =>
      this.#applyCameraHeight(),
    );
    return this.#cameraChange;
  }

  #cameraChange: Promise<void> = Promise.resolve();

  async #applyCameraHeight() {
    const room = this.room();
    if (!room) return;
    // a camera turned off is only muted, and turned on again it would come
    // back with its old size: taken out (on or off), then published anew
    const camera = room.localParticipant.getTrackPublication(
      Track.Source.Camera,
    )?.track;
    if (!camera) return;
    const wasOn = room.localParticipant.isCameraEnabled;
    try {
      await room.localParticipant.unpublishTrack(camera, true);
    } catch (e) {
      // still published: toggling now would turn it off instead
      this.onErr(e, "camera");
      return;
    }
    if (wasOn) await this.toggleCamera();
  }

  /**
   * Konkord: the largest camera picture Stoat's voice server takes; when it
   * doesn't say (an older or other instance), 720p, below its usual limit
   */
  stoatCameraLimit(): readonly number[] {
    return this.limits().video_resolution ?? [1280, 720];
  }

  /**
   * Get the enabled screen share qualities. "low" will always be enabled.
   * Each screen share quality is checked against the limit if the limit is available on the client.
   *
   * TODO: Translate the fullNames here, I can't figure out how to do it.
   *
   * @param name The name of the screen share quality to get
   * @returns A partial record of ScreenShareQualityName to ScreenShareQuality. Will always contain "low" quality.
   */
  getEnabledScreenShareQualities(): Partial<
    Record<ScreenShareQualityName, ScreenShareQuality>
  > {
    // Always enable low
    const qualities: Partial<
      Record<ScreenShareQualityName, ScreenShareQuality>
    > = {
      low: {
        name: "low",
        resolution: ScreenSharePresets.h720fps30.resolution,
        fullName: `720p 30 FPS`,
        contentHint: "motion",
        encoding: ScreenSharePresets.h720fps30.encoding,
      },
    };

    const limit = this.limits().video_resolution;

    // TODO: Add more resolutions to stream from if they're enabled. May tie into premium users in the future?
    if (
      (limit[0] === 0 || limit[0] >= 1920) &&
      (limit[1] === 0 || limit[1] >= 1080)
    ) {
      qualities.high = {
        name: "high",
        resolution: ScreenSharePresets.h1080fps30.resolution,
        fullName: `1080p 30 FPS`,
        contentHint: "motion",
        encoding: ScreenSharePresets.h1080fps30.encoding,
      };
      const originalResolution = ScreenSharePresets.original.resolution;
      originalResolution.frameRate = 5;
      originalResolution.aspectRatio = 0;

      const limit = this.limits().video_resolution;
      originalResolution.width = limit[0];
      originalResolution.height = limit[1];
      // If both resolutions are limited, set aspect ratio
      if (originalResolution.height !== 0 && originalResolution.width !== 0) {
        originalResolution.aspectRatio =
          originalResolution.width / originalResolution.height;
      }

      qualities.text = {
        name: "text",
        resolution: originalResolution,
        fullName: `Texto e documentos (5 FPS, nítido)`,
        contentHint: "text",
        encoding: ScreenSharePresets.original.encoding,
      };
    }

    // Konkord: our voice server has no resolution limit: every resolution
    // at 30 and 60 FPS, also before the stream starts (1080p
    // 30, 1440p 30 and 720p 60 were only in the running stream's menu)
    if (this.provider() === "konkord") {
      const { low, text } = qualities;
      const option = (
        name: ScreenShareQualityName,
        height: StreamFormat["height"],
        fps: StreamFormat["fps"],
      ): ScreenShareQuality => ({
        name,
        resolution: {
          width: Math.round((height * 16) / 9),
          height,
          frameRate: fps,
        },
        fullName: `${height}p ${fps} FPS`,
        contentHint: "motion",
        encoding: {
          maxBitrate: STREAM_BITRATES[`${height}-${fps}`],
          maxFramerate: fps,
        },
      });
      // the Android app: 720p and 1080p at 30 FPS only (androidScreen.ts)
      if (hasAndroidScreenPlugin())
        return { low, high: option("high", 1080, 30) };
      return {
        low,
        high: option("high", 1080, 30),
        // (60 FPS and 1440p for everyone, no VIP)
        low60: option("low60", 720, HIGH_FPS),
        hd60: option("hd60", 1080, HIGH_FPS),
        ultra30: option("ultra30", 1440, 30),
        ultra: option("ultra", 1440, HIGH_FPS),
        // Konkord: the low frame rate text mode last, not picked by mistake
        ...(text ? { text } : {}),
      };
    }

    // Konkord: keep the low frame rate text mode last so it isn't picked by mistake
    const { text, ...rest } = qualities;
    return text ? { ...rest, text } : rest;
  }

  /**
   * @param resume Konkord: start with these choices instead of asking (desktop
   * app, after a reload); never stops a running stream
   */
  async toggleScreenshare(resume?: ShareChoice) {
    const room = this.room();
    if (!room) throw "invalid state";
    if (resume && this.screenshare()) return;

    if (this.screenshare()) {
      // Konkord: a stream ending in its first seconds is reported with why
      const why = this.#stopWhy ?? "button";
      this.#stopWhy = undefined;
      const ms = Date.now() - this.#shareStartedAt;
      if (ms < CAPTURE_ENDED_EARLY_MS) void this.#reportEarlyStop(why, ms);
      this.#streamEnded();
      await this.appAudio.stop();
      await room.localParticipant.setScreenShareEnabled(false);

      this.#setScreenshare(room.localParticipant.isScreenShareEnabled);

      this.sound.playSound("streamEnd");
    } else {
      // Konkord: the channel takes away "Vídeo": said before the screen
      // picker opens, not after a screen was picked
      if (!mayPublish(room.localParticipant.permissions, "screen")) {
        this.openModal({ type: "error2", error: new Error(refused("screen")) });
        return;
      }
      // Konkord: the upload is measured while the screen is picked, before
      // the stream sends anything (kept an hour, uploadSpeed.ts)
      if (this.provider() === "konkord")
        // (not measured: no limit, rather than an old one from elsewhere)
        void knownUpload(konkordVoice.url).then(
          (bps) => (this.#uploadBps = bps),
        );
      // Exit fullscreen before starting a screen share (screen picker cannot show in fullscreen)
      // Konkord: in the browser only. The desktop app's picker is a dialog
      // inside the element that is in full screen: the call stays as it is
      if (document.fullscreenElement && !window.native)
        document.exitFullscreen();
      const qualities = this.getEnabledScreenShareQualities();
      // Konkord: a stream at 60 FPS froze the app on this computer: this one
      // starts at 30 FPS (60 stays in the running stream's menu, and comes
      // back here once a stream at 60 holds; see streamCrash.ts)
      this.#checkStreamDeath(true);
      const heldTo30 = this.provider() === "konkord" && streamDied60();
      if (heldTo30) {
        for (const name of Object.keys(qualities) as ScreenShareQualityName[])
          if (QUALITY_FORMATS[name]?.fps === HIGH_FPS) delete qualities[name];
      }
      /** A quality at 60 FPS taken out above: the same size at 30 FPS */
      const at30 = (name: ScreenShareQualityName) =>
        heldTo30 && !qualities[name] && QUALITY_FORMATS[name]?.fps === HIGH_FPS
          ? ((Object.keys(qualities) as ScreenShareQualityName[]).find(
              (other) =>
                QUALITY_FORMATS[other]?.height ===
                  QUALITY_FORMATS[name]?.height &&
                QUALITY_FORMATS[other]?.fps === 30,
            ) ?? name)
          : name;
      this.#setStreamHeldTo30(false);
      let screenPickerQualityName: ScreenShareQualityName | undefined;
      let screenPickerAudio: boolean | undefined;
      let screenPickerSource: string | undefined;
      // Konkord desktop: each program's sound as its own track instead of everything mixed
      const appAudio =
        this.provider() === "konkord" && (await appAudioSupported());

      // Register the modal on screen picker handler if it exists
      this.#registerScreenPicker(
        qualities,
        (qualityName, audio, sourceId) => {
          screenPickerQualityName = qualityName;
          screenPickerAudio = audio;
          screenPickerSource = sourceId;
        },
        appAudio,
        resume,
      );

      try {
        // Konkord: on our voice server the 5 FPS text mode is never the default
        // (it was easy to save by mistake), 1080p is. Every new stream starts
        // at 30 FPS: 60 is picked for the stream
        const saved = startsAt30(this.#settings.screenShareQuality || "low");
        const preferred: ScreenShareQualityName =
          this.provider() === "konkord" &&
          (saved === "text" || !qualities[saved])
            ? "high"
            : saved;
        // Konkord: in a browser the quality is asked before the browser's own
        // screen picker. Asked after it (Stoat's order), the stream was
        // already up, on hold behind the question: the call showed it as
        // started. The desktop app asks in its own picker.
        if (
          !resume &&
          !window.native?.onceScreenPicker &&
          this.#settings.screenShareQualityAsk &&
          Object.keys(qualities).length > 1
        ) {
          const choice = await new Promise<
            { quality: ScreenShareQualityName; audio: boolean } | undefined
          >((resolve) =>
            this.openModal({
              type: "screen_share_settings",
              qualities: pickerQualities(qualities),
              defaultQuality: (
                qualities[preferred] ??
                qualities.high ??
                qualities.low
              )?.name,
              // whether there is sound is only known once the browser shares it
              audio: true,
              callback: (quality, audio) => resolve({ quality, audio }),
              onCancel: () => resolve(undefined),
            }),
          );
          // cancelled, or the call ended (or a stream started) meanwhile
          if (!choice || this.room() !== room || this.screenshare()) return;
          screenPickerQualityName = choice.quality;
          screenPickerAudio = choice.audio;
        }
        const chosenQuality =
          qualities[at30(screenPickerQualityName ?? preferred)] ??
          qualities.high ??
          qualities.low;
        // Konkord: the Android app's capture takes its size from here
        setAndroidScreenHeight(chosenQuality?.resolution.height ?? 720);
        const localTrack = await room.localParticipant.setScreenShareEnabled(
          true,
          {
            resolution: chosenQuality?.resolution,
            audio: {
              autoGainControl: false,
              echoCancellation: false,
              noiseSuppression: false,
              voiceIsolation: false,
              restrictOwnAudio: true,
            },
          },
          {
            screenShareEncoding: chosenQuality?.encoding,
            // Konkord: stereo, high bitrate stream audio for games and music, and H.264
            // so browsers can use the GPU encoder instead of encoding VP8 on the CPU
            ...(this.provider() === "konkord"
              ? {
                  // (VP8 in Firefox, see prefersH264Encoding)
                  videoCodec: prefersH264Encoding()
                    ? ("h264" as const)
                    : ("vp8" as const),
                  // Small groups: everyone gets the full stream, no low quality layer
                  simulcast: false,
                  ...KONKORD_STREAM_AUDIO_OPTIONS,
                }
              : {}),
          },
        );

        const screenAudioTrack = room.localParticipant.getTrackPublication(
          Track.Source.ScreenShareAudio,
        );

        this.#setScreenshare(room.localParticipant.isScreenShareEnabled);

        if (localTrack) {
          // This event is only fired if the screen share is ended by closing the window being streamed.
          // This catches the ending and disables screen sharing on our side. If this weren't here,
          // livekit would still share stream audio after closing the window being streamed.
          this.#shareStartedAt = Date.now();
          this.#setLastShare(this.#picked);
          this.#shareSurface = screenPickerSource?.split(":")[0];
          this.#streamStarted(heldTo30);
          localTrack.on("ended", () => {
            // Konkord: a capture ending by itself is reported (see
            // #reportEarlyStop); and it only stops a stream still running: on
            // a stream already stopped this toggle started a new one
            if (!this.screenshare()) return;
            this.#stopWhy = "capture ended";
            this.toggleScreenshare();
            const oldAudioTrack = room.localParticipant.getTrackPublication(
              Track.Source.ScreenShareAudio,
            );
            if (oldAudioTrack && oldAudioTrack.track) {
              room.localParticipant.unpublishTrack(oldAudioTrack.track);
            }
          });

          const callback = async (
            qualityName: ScreenShareQualityName,
            audio: boolean,
          ) => {
            // Konkord: a choice at 60 FPS from before (stream started again)
            // while held to 30: the same size at 30 FPS
            const quality =
              qualities[at30(qualityName)] || qualities.high || qualities.low!;
            // only a choice at 60 FPS brought down to 30 goes back up by
            // itself: 30 chosen on purpose stays
            if (at30(qualityName) === qualityName)
              this.#setStreamHeldTo30(false);
            this.#streamQuality = quality.name;
            this.#setStreamQuality(quality.name);
            this.#setStreamFormat(
              quality.name === "text" ? "text" : QUALITY_FORMATS[quality.name],
            );
            this.#streamFormatChosen = true;
            this.#markStreamAlive();

            if (localTrack.videoTrack) {
              await localTrack.videoTrack.applyScreenShareConstraints(
                {
                  resolution: {
                    frameRate: quality.resolution.frameRate,
                    width: quality.resolution.width,
                    height: quality.resolution.height,
                  },
                  contentHint: quality.contentHint,
                },
                quality.encoding,
              );
              await setSenderEncoding(
                localTrack.videoTrack.sender,
                quality.encoding,
              );
              this.#setStreamReshaped((n) => n + 1);
              // Konkord: games and video keep their frame rate (lower resolution under
              // load), text keeps its sharpness (lower frame rate)
              await localTrack.videoTrack
                .setDegradationPreference(
                  quality.contentHint === "text"
                    ? "maintain-resolution"
                    : "maintain-framerate",
                )
                .catch(() => {});
              if (!audio && screenAudioTrack?.track) {
                room.localParticipant.unpublishTrack(screenAudioTrack.track);
              }
              this.sound.playSound("streamStart");
              if (appAudio && audio && screenPickerSource) {
                void this.appAudio.start(
                  room,
                  screenPickerSource,
                  KONKORD_STREAM_AUDIO_OPTIONS,
                );
              }
            }
          };

          if (screenPickerQualityName) {
            callback(
              screenPickerQualityName || "low",
              screenPickerAudio || false,
            );
          } else if (this.#settings.screenShareQualityAsk) {
            if (Object.keys(qualities).length > 1) {
              localTrack.pauseUpstream();
              screenAudioTrack?.pauseUpstream();
              this.openModal({
                onCancel: async () => {
                  void this.#reportEarlyStop(
                    "quality window cancelled",
                    Date.now() - this.#shareStartedAt,
                  );
                  await room.localParticipant.setScreenShareEnabled(false);
                  this.#setScreenshare(
                    room.localParticipant.isScreenShareEnabled,
                  );
                },
                type: "screen_share_settings",
                trackReference: {
                  participant: room.localParticipant,
                  publication: localTrack,
                  source: Track.Source.ScreenShare,
                },
                qualities: pickerQualities(qualities),
                defaultQuality: chosenQuality?.name,
                audio: !!screenAudioTrack,
                callback: async (qualityName, audio) => {
                  callback(qualityName, audio);
                  localTrack.resumeUpstream();
                  // Konkord: on our voice server the sound only goes directly
                  if (audio && this.provider() !== "konkord") {
                    screenAudioTrack?.resumeUpstream();
                  }
                },
              });
            } else {
              callback(preferred, true);
            }
          } else {
            // Konkord: without the prompt the saved quality was never applied.
            // Audio follows what was picked in the browser's share dialog (a saved
            // "no audio" would silently drop the system audio the user just shared)
            callback(preferred, true);
          }
        }
      } catch (e) {
        // Konkord: closing the screen picker (clicking outside, Esc, cancel) is
        // not an error, the browser / desktop app just reject the request.
        // With a screen already picked it is one: nothing happened and nobody
        // was told why
        if (isCancelledCapture(e) && !screenPickerSource) {
          this.#setScreenshare(room.localParticipant.isScreenShareEnabled);
          return;
        }
        this.#setScreenshare(room.localParticipant.isScreenShareEnabled);
        this.#reportCapture(
          e,
          screenPickerSource,
          !!screenPickerAudio,
          appAudio,
        );
        this.openModal({ type: "error2", error: mediaError(e, "screen") });
      }
    }
  }

  resetLayout() {
    this.#setLayout();
  }

  toggleLayout(type: VoiceLayout) {
    this.#setLayout((l) => (l === type ? undefined : type));
  }

  trackId(t: TrackReferenceOrPlaceholder) {
    return `${t.source}_${t.participant.sid}`;
  }

  toggleFocus(t?: TrackReferenceOrPlaceholder) {
    const id = t ? this.trackId(t) : undefined;
    this.#setFocus(
      this.focusId() === id || this.vidTracks().length < 2 ? undefined : id,
    );
  }

  isFocus(t: TrackReferenceOrPlaceholder) {
    return this.trackId(t) === this.focusId();
  }

  focusTrack() {
    const id = this.focusId();
    return id
      ? this.vidTracks().find((t) => this.trackId(t) === id)
      : undefined;
  }

  toggleShowBar() {
    this.#setShowBar((s) => !s);
  }

  getConnectedUser(userId: string) {
    return this.room()?.getParticipantByIdentity(userId);
  }

  showCard(channel: Channel) {
    return (
      channel.isVoice &&
      (this.channel()?.id === channel.id ||
        channel.type === "TextChannel" ||
        !!channel.voiceParticipants.size ||
        // Konkord: calls on our voice server
        !!konkordVoice.room(channel.id)?.participants.length)
    );
  }

  getMicrophoneTrack(): LocalTrackPublication | undefined {
    const track = this.room()?.localParticipant.getTrackPublication(
      Track.Source.Microphone,
    );
    return track;
  }

  get listenPermission() {
    return !!this.channel()?.havePermission("Listen");
  }

  get speakingPermission() {
    return !!this.channel()?.havePermission("Speak");
  }

  /** Konkord: why a screen share didn't start, see konkordVoice.reportCapture */
  /** Konkord: when our stream started, its kind of source, and why it stops */
  #shareStartedAt = 0;
  #shareSurface?: string;
  #stopWhy?: string;

  /** Konkord: the mark our running stream leaves, see streamCrash.ts */
  #streamAliveTimer?: ReturnType<typeof setInterval>;
  #streamAliveFormat = "";
  #streamAliveSince = 0;
  #streamDeathChecked = false;
  #streamDeathRetries = 0;
  /** This stream's own format is known (before that it's the last one's) */
  #streamFormatChosen = false;

  /**
   * Konkord: once per start of the app: a stream that took the last run down
   * is reported now (the page that froze couldn't)
   * @param starting Our own stream is about to start: any mark is an old one
   */
  #checkStreamDeath(starting = false) {
    if (this.#streamDeathChecked) return;
    // a mark this fresh is another window streaming, or the app back within
    // seconds of a crash (it starts again by itself): look again later
    if (!starting && streamMarkFresh()) {
      if (this.#streamDeathRetries++ < 3)
        setTimeout(() => this.#checkStreamDeath(), STILL_RUNNING_MS + 2000);
      return;
    }
    this.#streamDeathChecked = true;
    const death = takeStreamDeath(Date.now(), starting);
    if (!death) return;
    const base = deathMessage(death, gpuName());
    // Konkord: in the desktop app, what its log says ended it
    const tail = (
      window as { native?: { log?: { tail?: () => Promise<string> } } }
    ).native?.log?.tail;
    void (tail?.() ?? Promise.resolve(""))
      .catch(() => "")
      .then((log: string) => {
        const cause = deathCause(String(log ?? ""), death);
        const message = cause ? `${base}, ${cause}` : base;
        console.warn(
          "[konkord] a stream took the app down last time:",
          message,
        );
        if (errorReportsOn())
          konkordVoice.reportError({
            kind: "error",
            name: "StreamKilledApp",
            message: cleanMessage(message),
          });
      });
  }

  #streamStarted(heldTo30: boolean) {
    this.#setStreamHeldTo30(heldTo30);
    // Konkord: a new stream may ease once (streamEase.ts)
    this.#ease = new StreamEase();
    this.#ease.restart(Date.now());
    this.#setStreamEased();
    this.#streamAliveFormat = "";
    this.#streamFormatChosen = false;
    clearInterval(this.#streamAliveTimer);
    this.#streamAliveTimer = setInterval(
      () => this.#markStreamAlive(),
      ALIVE_EVERY_MS,
    );
    this.#markStreamAlive();
  }

  #streamEnded() {
    clearInterval(this.#streamAliveTimer);
    this.#streamAliveTimer = undefined;
    this.#setStreamHeldTo30(false);
    clearStreamAlive();
  }

  /** Renews the mark, counted from when the stream took its current format */
  #markStreamAlive() {
    if (!this.#streamAliveTimer) return;
    if (!untrack(() => this.screenshare()) || !untrack(() => this.room())) {
      this.#streamEnded();
      return;
    }
    const now = Date.now();
    const format = this.#streamFormatChosen
      ? untrack(() => this.streamFormat())
      : undefined;
    const { height, fps } =
      format && format !== "text" ? format : ({} as Partial<StreamFormat>);
    const key = `${height}-${fps}`;
    if (key !== this.#streamAliveFormat) {
      this.#streamAliveFormat = key;
      this.#streamAliveSince = now;
    }
    markStreamAlive(
      {
        started: this.#streamAliveSince,
        height,
        fps,
        surface: this.#shareSurface,
        encoder: untrack(() => this.#direct())?.sharedDescribe(),
      },
      now,
    );
    // 60 FPS held: streams start at 60 again on this computer
    if (fps === HIGH_FPS && now - this.#streamAliveSince > trust60After())
      clearStreamDied60();
    // Konkord: held at 30 FPS after a freeze and 30 held: back to 60 by
    // itself (a second freeze at 60 and it stays at 30, see streamCrash.ts)
    if (
      height &&
      fps === 30 &&
      untrack(() => this.streamHeldTo30()) &&
      now - this.#streamAliveSince > RAISE_AFTER_MS
    ) {
      this.#setStreamHeldTo30(false);
      if (streamRaisesBack())
        void this.setStreamFormat({ height, fps: HIGH_FPS }).catch(() => {});
    }
  }

  /**
   * Konkord: our stream stopped in its first seconds: why, how soon, and what
   * the capture looked like (nothing about the person, see errorReports.ts)
   */
  async #reportEarlyStop(why: string, ms: number) {
    const video = this.room()?.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    )?.track?.mediaStreamTrack;
    const settings = video?.getSettings();
    const seconds = Math.round(ms / 100) / 10;
    const surface = this.#shareSurface;
    // Konkord: a whole screen can't be closed by the person: its capture
    // ending by itself right away is the computer failing to capture. The
    // desktop app turns its capture on the graphics card off and starts
    // again
    let gpuCapture: string | undefined;
    if (
      why === "capture ended" &&
      surface === "screen" &&
      ms < SCREEN_CAPTURE_FAILED_MS
    ) {
      const native = (
        window as {
          native?: { capture?: { endedEarly?: () => Promise<string> } };
        }
      ).native;
      gpuCapture = await native?.capture?.endedEarly?.().catch(() => "error");
      if (gpuCapture === "turned-off") {
        this.openModal({
          type: "error2",
          error: new Error(
            "A captura da tela falhou neste computador. O Konkordh vai reiniciar em alguns segundos para usar outro modo de captura; depois é só ligar a transmissão de novo.",
          ),
        });
      }
    }
    const detail = [
      `${why} after ${seconds} s`,
      `track ${video?.readyState ?? "none"}`,
      settings
        ? `${settings.width ?? "?"}x${settings.height ?? "?"} ${Math.round(settings.frameRate ?? 0)} fps`
        : "",
      gpuCapture ? `gpu capture ${gpuCapture}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    console.warn("[konkord] stream stopped early:", detail);
    konkordVoice.reportCapture({
      // closed by the capture itself: something failed; by the person: how
      // the app was used (only sent with full diagnostics)
      name:
        why === "capture ended" ? "StreamStoppedEarly" : "StreamClosedEarly",
      message: detail,
      surface: surface ?? "unknown",
      audio: false,
      appAudio: false,
    });
  }

  #reportCapture(
    e: unknown,
    source: string | undefined,
    audio: boolean,
    appAudio: boolean,
  ) {
    const { name, message } = (e ?? {}) as { name?: string; message?: string };
    console.error("[konkord] screen share failed", name, message, source);
    konkordVoice.reportCapture({
      name,
      message,
      surface: source?.split(":")[0] ?? "unknown",
      audio,
      appAudio,
    });
  }

  /** Konkord: kinds of microphone failure already told this session */
  #micToldFailed = new Set<string>();

  /**
   * Konkord: the microphone didn't open on joining. It was only turned off
   * without a word: someone on Opera GX sat in a call for minutes not knowing
   * why nobody heard them. Said once per session and kind, and
   * counted (anonymously, see errorReports.ts)
   */
  #micFailed(err: unknown) {
    const name = (err as Error | undefined)?.name ?? "Error";
    konkordVoice.reportCapture({
      name,
      message: (err as Error | undefined)?.message,
      surface: "microphone",
      audio: true,
      appAudio: false,
    });
    if (this.#micToldFailed.has(name)) return;
    this.#micToldFailed.add(name);
    this.openModal({
      type: "error2",
      error: mediaError(err, "microphone", { joining: true }),
    });
  }

  private onErr(e: unknown, device?: MediaKind) {
    if ((e as Error).name !== "NotAllowedError")
      this.openModal({ type: "error2", error: mediaError(e, device) });
  }
}

const voiceContext = createContext<Voice>(null as unknown as Voice);

/**
 * Mount global voice context and room audio manager
 */
export function VoiceContext(props: { children: JSX.Element }) {
  const state = useState();
  const modals = useModals();
  const sound = useSound();
  const device = useDevice();
  const client = useClient();
  const voice = new Voice(
    state.voice,
    modals,
    sound,
    device,
    () => client().authenticationHeader,
  );

  // Konkord: taken out by the server, usually the same account joining a
  // call on another device
  const snackbar = useSnackbar();
  const { t } = useLingui();
  voice.isFriend = (id) => client()?.users.get(id)?.relationship === "Friend";
  voice.inStoatCallElsewhere = (channelId) => {
    // (Stoat's events down, waking up: who is in which call may be old)
    const me = client()?.ready() && client().user?.id;
    if (!me) return true;
    for (const channel of client().channels.values())
      if (channel.id !== channelId && channel.voiceParticipants.has(me))
        return true;
    return false;
  };
  voice.onRemoved = () =>
    snackbar.show({
      message: t`You left this call: your account joined a call on another device (or lost access to this one).`,
    });

  // Konkord: another account takes over this page with no reload (Stoat's
  // account switching, "add an account", signing out): the call belongs to
  // the account before. It stayed open, microphone and all, under the new
  // account's name on screen, and the next token was asked with the new
  // session. Leaving also clears what there was to come back to
  // (SessionRestore) and what our voice server said about the old account.
  createEffect(
    on(
      client,
      (current, before) => {
        if (!before || current === before) return;
        if (untrack(() => voice.channel()))
          console.info("[konkord] the account changed: leaving the call");
        untrack(() => voice.disconnect());
        konkordVoice.accountChanged();
        forgetFriendsActivity();
      },
      { defer: true },
    ),
  );

  // Konkord: kicked or banned from the group (or it was deleted, or we left
  // it): out of its call right away. Our voice server only noticed at the
  // next token, up to 2 min later, and everyone saw the kicked person still
  // in the call
  createEffect(() => {
    const current = client();
    if (!current) return;
    const gone = (server: { id: string }) => {
      if (untrack(() => voice.channel())?.serverId !== server.id) return;
      console.info("[konkord] no longer in the call's group: leaving the call");
      voice.disconnect();
    };
    current.on("serverDelete", gone);
    current.on("serverLeave", gone);
    onCleanup(() => {
      current.off("serverDelete", gone);
      current.off("serverLeave", gone);
    });
  });

  // Konkord: moved to another call by someone allowed to (memberMove.ts):
  // on our voice server an attribute the server sets on us in the call...
  const sayMoved = (channel: Channel | undefined) =>
    snackbar.show({
      message: t`Someone moved you to ${channel?.name ?? ""}.`,
      latest: "moved",
    });
  const moved = (channel: Channel | undefined) => {
    if (untrack(() => voice.movedTo(channel))) sayMoved(channel);
  };
  createEffect(() => {
    const room = voice.provider() === "konkord" ? voice.room() : undefined;
    if (!room) return;
    // (only the server writes someone else's attributes; a message in the
    // call could be faked by someone the app doesn't know yet)
    const onAttributes = (
      changed: Record<string, string>,
      participant: Participant,
    ) => {
      if (participant !== room.localParticipant || !(MOVE_ATTRIBUTE in changed))
        return;
      const to = readMove(changed[MOVE_ATTRIBUTE]);
      if (to) moved(client()?.channels.get(to));
    };
    room.on(RoomEvent.ParticipantAttributesChanged, onAttributes);
    onCleanup(() =>
      room.off(RoomEvent.ParticipantAttributesChanged, onAttributes),
    );
  });
  // ...on Stoat's, Stoat's event with the new call's entry; Stoat's library
  // also leaves the lists of who is in each call as they were after a move
  createEffect(() => {
    const current = client();
    if (!current) return;
    const onEvent = (event: { type?: string } & Record<string, unknown>) => {
      if (event.type === "VoiceChannelMove") {
        applyVoiceMove(
          current,
          event as unknown as Parameters<typeof applyVoiceMove>[1],
        );
      } else if (
        event.type === "UserMoveVoiceChannel" &&
        typeof event.token === "string" &&
        typeof event.node === "string"
      ) {
        const room = roomOfToken(event.token);
        const channel = room ? current.channels.get(room) : undefined;
        const switching = untrack(() =>
          voice.movedTo(channel, {
            node: event.node as string,
            token: event.token as string,
          }),
        );
        console.info(
          `[konkord] Stoat moved us to another call: ${switching ? "switching" : `ignored (call ${channel ? "not ours here" : "unknown"})`}`,
        );
        if (switching) sayMoved(channel);
      }
    };
    current.events.on("event", onEvent as never);
    onCleanup(() => current.events.off("event", onEvent as never));
  });

  // Konkord: games in the call follow the room (only on our voice server,
  // like the call chat)
  createEffect(() => {
    const room = voice.provider() === "konkord" ? voice.room() : undefined;
    const channel = voice.channel()?.id;
    untrack(() => callGames.bind(room, channel, client));
  });

  // Konkord: the soundboard too (our voice server only)
  createEffect(() => {
    const room = voice.provider() === "konkord" ? voice.room() : undefined;
    const me = client()?.user?.id;
    untrack(() =>
      // (deafened, nothing of the call is heard; and not from someone we
      // silenced: both were played anyway until)
      soundboard.bind(
        room,
        me,
        sound,
        (from) =>
          state.sounds.enabled("soundboard") &&
          !state.voice.deafen &&
          !(
            from &&
            (state.voice.getUserMuted(from) ||
              state.voice.getUserEffectsMuted(from))
          ),
      ),
    );
  });

  // Konkord: who starts a call in a DM or group conversation
  // hears "chamando" for a few seconds, until someone else is in it
  // (ringing.ts); once per call joined: never again when the app connects
  // anew by itself (a lost link, a move to or from Stoat's server, a reload:
  // each clears the call for a moment), only when the person
  // comes back BACK_MS after leaving
  let rang: { id: string; leftAt?: number } | undefined;
  createEffect(() => {
    const channel = voice.channel();
    if (!channel) {
      if (rang && rang.leftAt === undefined) rang.leftAt = Date.now();
      return;
    }
    if (voice.state() !== "CONNECTED") return;
    if (
      rang?.id === channel.id &&
      (rang.leftAt === undefined || Date.now() - rang.leftAt < BACK_MS)
    ) {
      rang.leftAt = undefined;
      return;
    }
    rang = { id: channel.id };
    if (!rings(channel)) return;
    const me = untrack(() => client()?.user?.id);
    const others = () =>
      othersIn(
        [
          ...(voice.room()?.remoteParticipants.keys() ?? []),
          ...channel.voiceParticipants.keys(),
          ...(konkordVoice.room(channel.id)?.participants ?? []).map(
            (p) => p.id,
          ),
        ],
        me,
        isPerson,
      );
    // (joining a call someone is already in: nobody to call)
    if (untrack(others) > 0) return;
    const calling = untrack(() =>
      ring({
        play: () => sound.playRing("out"),
        stopWhen: () =>
          voice.channel()?.id !== channel.id ||
          voice.state() !== "CONNECTED" ||
          others() > 0,
      }),
    );
    onCleanup(calling.stop);
  });

  // Konkord: a phone keeps the call going behind other apps (backgroundKeeper)
  createEffect(() => {
    if (!voice.room()) return;
    const keeper = untrack(() =>
      keepCallAlive({
        title: voice.channel()?.name
          ? `Chamada: ${voice.channel()!.name}`
          : "Chamada",
        muted: () => !voice.microphone(),
        onMute: () => void voice.toggleMute(),
        onHangUp: () => voice.disconnect(),
      }),
    );
    createEffect(() => {
      voice.microphone();
      keeper.update();
    });
    onCleanup(() => keeper.stop());
  });

  // Konkord: device changes made anywhere (settings, mic test) reach the call
  createEffect(() => {
    const output = state.voice.preferredAudioOutputDevice ?? "default";
    if (voice.room())
      untrack(() => void voice.applyDevice("audiooutput", output));
  });
  createEffect(() => {
    const input = state.voice.preferredAudioInputDevice ?? "default";
    if (voice.room())
      untrack(() => void voice.applyDevice("audioinput", input));
  });
  createEffect(() => {
    const camera = state.voice.preferredVideoDevice ?? "default";
    if (voice.room())
      untrack(() => void voice.applyDevice("videoinput", camera));
  });

  // Konkord: push to talk from the keyboard / mouse side buttons while the
  // app has focus, and system wide through the desktop app
  const pushToTalkKey = (e: KeyboardEvent | MouseEvent) =>
    e instanceof KeyboardEvent
      ? e.code
      : e.button === 3
        ? "Mouse4"
        : e.button === 4
          ? "Mouse5"
          : e.button === 1
            ? "Mouse3"
            : undefined;
  // Konkord: push to mute takes the key when push to talk is off
  const keyMode = () =>
    state.voice.pushToTalk
      ? "talk"
      : state.voice.pushToMute
        ? "mute"
        : undefined;
  const modeKey = () =>
    keyMode() === "talk"
      ? state.voice.pushToTalkKey
      : keyMode() === "mute"
        ? state.voice.pushToMuteKey
        : undefined;
  const pressKey = (down: boolean) => {
    if (keyMode() === "talk") voice.setPushToTalk(down);
    else if (keyMode() === "mute") voice.setPushToMute(down);
  };
  // switching modes lets go of the key the other mode held
  createEffect(
    on(
      keyMode,
      () => {
        voice.setPushToTalk(false);
        voice.setPushToMute(false);
      },
      { defer: true },
    ),
  );
  const onPushToTalk = (down: boolean) => (e: KeyboardEvent | MouseEvent) => {
    if (
      !keyMode() ||
      recordingPushToTalkKey() ||
      (e instanceof KeyboardEvent && e.repeat) ||
      pushToTalkKey(e) !== modeKey()
    )
      return;
    // side mouse buttons would navigate back / forward
    if (e instanceof MouseEvent) e.preventDefault();
    pressKey(down);
  };
  const pushToTalkDown = onPushToTalk(true);
  const pushToTalkUp = onPushToTalk(false);
  const pushToTalkBlur = () => {
    // the desktop app keeps hearing the key when another window has focus;
    // not when it says it can't, or can't be sure (a Mac that hasn't allowed
    // it, a hook that didn't start, Wayland): the key up would never arrive,
    // and the microphone stayed open
    if (
      !window.native?.setPushToTalkKey ||
      pushToTalkDropsOnBlur(pushToTalkReach())
    ) {
      voice.setPushToTalk(false);
      voice.setPushToMute(false);
    }
  };
  window.addEventListener("keydown", pushToTalkDown);
  window.addEventListener("keyup", pushToTalkUp);
  window.addEventListener("mousedown", pushToTalkDown);
  window.addEventListener("mouseup", pushToTalkUp);
  window.addEventListener("blur", pushToTalkBlur);
  // Konkord: the page closing normally isn't a stream taking the app down
  window.addEventListener("pagehide", () => clearStreamAlive());
  onCleanup(() => {
    window.removeEventListener("keydown", pushToTalkDown);
    window.removeEventListener("keyup", pushToTalkUp);
    window.removeEventListener("mousedown", pushToTalkDown);
    window.removeEventListener("mouseup", pushToTalkUp);
    window.removeEventListener("blur", pushToTalkBlur);
  });
  window.native?.onPushToTalk?.((down) => {
    if (!recordingPushToTalkKey()) pressKey(down);
  });
  window.native?.onPushToTalkReach?.((reach) =>
    setPushToTalkReach(toPushToTalkReach(reach)),
  );
  // Konkord: the desktop app's system wide key hook only runs during a call
  // (it reports the key of whichever mode is on)
  createEffect(() =>
    window.native?.setPushToTalkKey?.(
      keyMode() && voice.room() ? (modeKey() ?? null) : null,
    ),
  );

  // Konkord: the deafen key, one press each way: in the app's window, and
  // with a game in front through the desktop app (0.3.23+). With the window
  // in front both hear the same press: it counts once (deafenKey.ts)
  const deafenKey = () => activeDeafenKey(state.voice);
  const pressDeafen = deafenPresses(() => {
    if (voice.room()) void voice.toggleDeafen();
  });
  // typing in the app (a message, a search) with a letter as the key isn't a
  // press; with a game in front the app's window has no focus
  const typingHere = () => {
    if (!document.hasFocus()) return false;
    const el = document.activeElement as HTMLElement | null;
    return (
      !!el &&
      (el.isContentEditable ||
        el.tagName === "TEXTAREA" ||
        (el.tagName === "INPUT" &&
          !/^(checkbox|radio|button|range|submit|reset)$/i.test(
            (el as HTMLInputElement).type,
          )))
    );
  };
  const onDeafenKey = (e: KeyboardEvent | MouseEvent) => {
    if (
      !deafenKey() ||
      !voice.room() ||
      recordingPushToTalkKey() ||
      (e instanceof KeyboardEvent && (e.repeat || typingHere())) ||
      pushToTalkKey(e) !== deafenKey()
    )
      return;
    if (e instanceof MouseEvent) e.preventDefault();
    pressDeafen();
  };
  window.addEventListener("keydown", onDeafenKey);
  window.addEventListener("mousedown", onDeafenKey);
  // Konkord: in a call, the key that talks, mutes or deafens doesn't also
  // start a message (keybinds/callKeys.ts)
  setCallKeys(
    (code) =>
      !!voice.room() &&
      !recordingPushToTalkKey() &&
      (code === modeKey() || code === deafenKey()),
  );
  onCleanup(() => {
    window.removeEventListener("keydown", onDeafenKey);
    window.removeEventListener("mousedown", onDeafenKey);
    setCallKeys(() => false);
  });
  window.native?.onDeafenKey?.(() => {
    // a mouse button is never typing; a key typed in the app's window is
    const key = deafenKey();
    if (
      key &&
      !recordingPushToTalkKey() &&
      (key.startsWith("Mouse") || !typingHere())
    )
      pressDeafen();
  });
  createEffect(() =>
    window.native?.setDeafenKey?.(voice.room() ? (deafenKey() ?? null) : null),
  );

  // Konkord: leaving a person's video out (or letting it back in), or
  // accepting a camera, applies at once, wherever the choice was made
  createEffect(
    on(
      () =>
        `${state.voice.usersVideoHidden.join(",")}|${state.voice.camerasBlockedKey}`,
      () => voice.applyHiddenVideo(),
      { defer: true },
    ),
  );

  // Konkord: the streamer's direct viewer limit applies as soon as it changes
  createEffect(
    on(
      // (economy mode holds fewer: turning it on or off counts too)
      () => {
        const format = voice.streamFormat();
        const economy =
          state.voice.streamEconomy &&
          isEconomyStream(format && format !== "text" ? format : undefined);
        return `${state.voice.streamViewers}|${economy}`;
      },
      () => voice.applyStreamLimit(),
      { defer: true },
    ),
  );

  // Konkord: the call's own list kept up to date while in it on our voice
  // server
  createEffect(() => {
    const channel = voice.channel();
    if (!voice.room() || voice.provider() !== "konkord" || !channel) return;
    onCleanup(konkordVoice.watchRoom(channel.id));
  });

  // Konkord: headsets plugged in / out and the system default changing
  const onDeviceChange = () => void voice.onDeviceChange();
  // Konkord: the devices are only read and watched during a call. Reading
  // them (or listening for changes) when the app opened started Chromium's
  // camera and sound services, which then stayed for good
  createEffect(
    on(
      () => !!voice.room(),
      (inCall) => {
        if (!inCall) return;
        voice.noteDevices();
        navigator.mediaDevices?.addEventListener(
          "devicechange",
          onDeviceChange,
        );
        onCleanup(() =>
          navigator.mediaDevices?.removeEventListener(
            "devicechange",
            onDeviceChange,
          ),
        );
      },
    ),
  );

  return (
    <voiceContext.Provider value={voice}>
      <RoomContext.Provider value={voice.room}>
        <VoiceCallCardContext>{props.children}</VoiceCallCardContext>
        {/* Konkord: in #floating, or the call card covered them (and in full
            screen nothing else is shown) */}
        <Portal mount={document.getElementById("floating")!}>
          <BannerStack>
            <SessionRestore />
            <AfkMove />
            <StreamFitNotice />
            <StreamWaitNotice />
            <StreamEaseNotice />
            <StreamCrashNotice />
          </BannerStack>
        </Portal>
        <ForceUpdate />
        <InRoom>
          <RoomAudioManager />
        </InRoom>
      </RoomContext.Provider>
    </voiceContext.Provider>
  );
}

export const useVoice = () => useContext(voiceContext);

/** Konkord: the call itself, for the stream test page */
export { Voice as VoiceForTests };
