import { State } from "..";

import { AbstractStore } from ".";
import { cameraBlocked, withCameraSeen } from "./camerasSeen";

/**
 * Possible noise suppresion states. Browser is browser noise suppresion, enhanced is machine learning suppression via RNNoise
 * and dpdfnet (Konkord) is machine learning suppression via DPDFNet2 (max quality).
 * deepfilter (DeepFilterNet3) is only read from older settings, it becomes dpdfnet.
 */
export type NoiseSuppresionState =
  | "disabled"
  | "browser"
  | "enhanced"
  | "dpdfnet"
  | "deepfilter";

const NoiseSuppresionStates: NoiseSuppresionState[] = [
  "disabled",
  "browser",
  "enhanced",
  "dpdfnet",
  "deepfilter",
];

/**
 * Possible screen share qualities. Low is 720p@30fps, high 1080p@30fps, text is source@5fps
 * and ultra (Konkord voice only) is 1440p@60fps.
 */
/**
 * Konkord: the camera's largest picture, by height (1440 = "2K"); the
 * camera itself may give less
 */
export type CameraHeight = 720 | 1080 | 1440;
export const CAMERA_HEIGHTS: readonly CameraHeight[] = [720, 1080, 1440];

export type ScreenShareQualityName =
  | "low"
  | "high"
  | "text"
  | "hd60"
  | "ultra"
  // Konkord: 720p 60 and 1440p 30, so every resolution has both frame rates
  | "low60"
  | "ultra30";

/**
 * Array of available screen share quality names.
 */
export const ScreenShareQualityNames: ScreenShareQualityName[] = [
  "low",
  "high",
  "text",
  "hd60",
  "ultra",
  "low60",
  "ultra30",
];

/**
 * Konkord: DeepFilterNet3 attenuation limit used until the user picks one
 */
const DEFAULT_NOISE_SUPPRESSION_STRENGTH = 30;

export interface TypeVoice {
  preferredAudioInputDevice?: string;
  preferredAudioOutputDevice?: string;
  preferredVideoDevice?: string;

  echoCancellation: boolean;
  noiseSupression: NoiseSuppresionState;
  /** Konkord: DeepFilterNet3 attenuation limit in dB (0 = no reduction, 100 = full) */
  noiseSuppressionStrength: number;
  /** Konkord: the strength was picked by the user (not the old 100 dB default) */
  noiseSuppressionTuned?: boolean;
  /** Konkord: close the mic between words (after noise suppression) */
  noiseGate: boolean;
  /** Konkord: only send the microphone while the push to talk key is held */
  pushToTalk: boolean;
  /** Konkord: KeyboardEvent.code of the push to talk key, or "Mouse4" / "Mouse5" */
  pushToTalkKey?: string;
  /**
   * Konkord: hold a key to mute the microphone (talk in a game's own voice
   * chat without being heard here); only while push to talk is off
   */
  pushToMute: boolean;
  /** Konkord: KeyboardEvent.code of the push to mute key, or "Mouse3/4/5" */
  pushToMuteKey?: string;
  /**
   * Konkord: KeyboardEvent.code of the key that deafens / undeafens (one
   * press each way, not held), or "Mouse3/4/5"; none: no key
   */
  deafenKey?: string;
  autoGainControl: boolean;

  screenShareQuality: ScreenShareQualityName;
  screenShareQualityAsk: boolean;
  screenShareAudio: boolean;
  /** Konkord: streams go straight between computers when possible (peer to peer) */
  directStream: boolean;
  /**
   * Konkord: most people who watch our stream directly (1 to 8; no more
   * than 5 count in economy mode), changed live
   */
  streamViewers: number;
  /** Konkord: the most there was when streamViewers was saved (see storedStreamViewers) */
  streamViewersOf?: number;
  /** Konkord: economy mode was turned on by its button (see streamViewerLimit) */
  streamEconomy: boolean;

  /** Konkord: the camera's largest picture (up to 2K) */
  cameraHeight: CameraHeight;

  inputVolume: number;
  outputVolume: number;
  /** Konkord: volume of the app's sounds (someone joined, stream started…), 0 to 1 */
  soundVolume: number;
  deafen: boolean;
  micOn: boolean;

  userVolumes: Record<string, number>;
  userMutes: Record<string, boolean>;

  screenShareVolumes: Record<string, number>;
  screenShareMutes: Record<string, boolean>;

  /**
   * Konkord: people whose camera and screen share this person chose not to
   * see (by user id); nothing of theirs is received, whenever they turn it on
   */
  userVideoHidden: Record<string, boolean>;

  /**
   * Konkord: people whose sound effects (soundboard) this person chose not to
   * hear in calls (by user id); their voice still is
   */
  userEffectsMuted: Record<string, boolean>;

  /** Konkord desktop: programs whose sound stays out of our streams (by name) */
  streamAppsOff: string[];
  /** Konkord: volume of single programs in others' streams, by "<user id>/<program>" */
  streamAppVolumes: Record<string, number>;
  /** Konkord: programs muted in others' streams, by "<user id>/<program>" */
  streamAppMutes: Record<string, boolean>;

  joinOnDoubleClick: boolean;
}

/**
 * Konkord: stream sound volumes go up to 300%
 */
const clampVolume = (volume: number) => Math.max(0, Math.min(3, volume));

/**
 * Konkord: most people watching a stream at once (8; 5 before),
 * and in economy mode (720p 30, the lightest stream, for weaker computers).
 * The others wait in line
 */
export const STREAM_VIEWERS_MAX = 8;
export const STREAM_VIEWERS_ECONOMY = 5;

/** Konkord: a stream keeps 1 to 8 direct viewers (the streamer picks) */
export const clampStreamViewers = (n: number) =>
  Math.max(1, Math.min(STREAM_VIEWERS_MAX, Math.round(n)));

/** Konkord: economy mode, the one-press lightest stream */
export const isEconomyStream = (format?: { height: number; fps: number }) =>
  format?.height === 720 && format?.fps === 30;

/**
 * Konkord: how many watch this stream directly: what the streamer picked,
 * and no more than 5 in economy mode. Economy mode is the streamer's own
 * press of its button (the setting streamEconomy) while the stream is the
 * lightest one: 720p 30 alone doesn't say it (it is what everyone starts
 * with, and what a struggling stream is eased to by itself)
 */
export const streamViewerLimit = (
  picked: number,
  economy: boolean,
  format?: { height: number; fps: number },
) =>
  Math.min(
    clampStreamViewers(picked),
    economy && isEconomyStream(format)
      ? STREAM_VIEWERS_ECONOMY
      : STREAM_VIEWERS_MAX,
  );

/**
 * Konkord: the number kept on this computer. One saved when the most was 5
 * and saying 5 meant "as many as possible" (it was also what everyone had
 * without choosing): it becomes 8. A smaller one was a choice and stays
 */
export const storedStreamViewers = (saved: number, savedOf?: number) =>
  savedOf !== STREAM_VIEWERS_MAX && Math.round(saved) === 5
    ? STREAM_VIEWERS_MAX
    : clampStreamViewers(saved);

/**
 * Handles enabling and disabling client experiments.
 */
/**
 * Konkord: a computer too weak for the AI noise suppressor out of the box
 * (4 threads or fewer, or 4 GB of memory or less, when the browser says)
 */
export function weakComputer() {
  const threads = globalThis.navigator?.hardwareConcurrency ?? 8;
  const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)
    ?.deviceMemory;
  return threads <= 4 || (memory !== undefined && memory <= 4);
}

/**
 * Konkord: the noise suppressor a new user starts with: the light one
 * (RNNoise) everywhere (it handles a normal room, and the AI
 * one costs up to a third of a core while talking). The AI one (DPDFNet2)
 * can still be picked for noisy places, and a choice once saved is kept.
 * On WebKit the AI one is also untested (onnxruntime-web reports: out of
 * memory on iOS 18, a busy processor on Safari 26.2+)
 */
export function defaultNoiseSuppression(): NoiseSuppresionState {
  return "enhanced";
}

export class Voice extends AbstractStore<"voice", TypeVoice> {
  /**
   * Construct store
   * @param state State
   */
  constructor(state: State) {
    super(state, "voice");
  }

  /**
   * Hydrate external context
   */
  hydrate(): void {
    /** nothing needs to be done */
  }

  /**
   * Generate default values
   */
  default(): TypeVoice {
    return {
      echoCancellation: true,
      // Konkord: the AI suppressor needs about a core; a weak computer (and
      // Safari, untested) starts with the light one (RNNoise), and can still
      // pick the AI one
      noiseSupression: defaultNoiseSuppression(),
      // Konkord: 100 dB (no limit) gated the voice too, cutting word endings
      // and sounding underwater; 30 dB still removes the noise
      noiseSuppressionStrength: DEFAULT_NOISE_SUPPRESSION_STRENGTH,
      autoGainControl: true,
      pushToTalk: false,
      pushToMute: false,
      noiseGate: true,
      screenShareQuality: "low",
      screenShareQualityAsk: true,
      screenShareAudio: true,
      directStream: true,
      streamViewers: STREAM_VIEWERS_MAX,
      streamViewersOf: STREAM_VIEWERS_MAX,
      streamEconomy: false,
      cameraHeight: 1080,
      inputVolume: 1.0,
      outputVolume: 1.0,
      // Konkord: the sounds were found too loud at full volume
      soundVolume: 0.5,
      deafen: false,
      micOn: true,
      userVolumes: {},
      userMutes: {},
      screenShareVolumes: {},
      screenShareMutes: {},
      userVideoHidden: {},
      userEffectsMuted: {},
      streamAppsOff: [],
      streamAppVolumes: {},
      streamAppMutes: {},
      joinOnDoubleClick: true,
    };
  }

  /**
   * Validate the given data to see if it is compliant and return a compliant object
   */
  clean(input: Partial<TypeVoice>): TypeVoice {
    const data = this.default();

    if (typeof input.preferredAudioInputDevice === "string") {
      data.preferredAudioInputDevice = input.preferredAudioInputDevice;
    }

    if (typeof input.preferredAudioOutputDevice === "string") {
      data.preferredAudioOutputDevice = input.preferredAudioOutputDevice;
    }

    if (typeof input.preferredVideoDevice === "string") {
      data.preferredVideoDevice = input.preferredVideoDevice;
    }

    if (typeof input.echoCancellation === "boolean") {
      data.echoCancellation = input.echoCancellation;
    }

    // migrate legacy noise suppression to new suppression state
    if ((input.noiseSupression as unknown) === "true") {
      data.noiseSupression = "enhanced";
    } else if ((input.noiseSupression as unknown) === "false") {
      data.noiseSupression = "disabled";
    } else if (
      input.noiseSupression &&
      NoiseSuppresionStates.includes(input.noiseSupression)
    ) {
      // Konkord: DeepFilterNet3 was replaced by DPDFNet2
      data.noiseSupression =
        input.noiseSupression === "deepfilter"
          ? "dpdfnet"
          : input.noiseSupression;
    }

    if (
      typeof input.noiseSuppressionStrength === "number" &&
      Number.isFinite(input.noiseSuppressionStrength)
    ) {
      data.noiseSuppressionStrength = Math.max(
        0,
        Math.min(100, Math.round(input.noiseSuppressionStrength)),
      );
    }

    // Konkord: everyone still on the old default moves to the new one once
    if (input.noiseSuppressionTuned === true) {
      data.noiseSuppressionTuned = true;
    } else if (data.noiseSuppressionStrength === 100) {
      data.noiseSuppressionStrength = DEFAULT_NOISE_SUPPRESSION_STRENGTH;
    }

    if (typeof input.autoGainControl === "boolean") {
      data.autoGainControl = input.autoGainControl;
    }

    if (typeof input.noiseGate === "boolean") {
      data.noiseGate = input.noiseGate;
    }

    if (typeof input.pushToTalk === "boolean") {
      data.pushToTalk = input.pushToTalk;
    }

    if (
      typeof input.pushToTalkKey === "string" &&
      /^[A-Za-z0-9]{1,32}$/.test(input.pushToTalkKey)
    ) {
      data.pushToTalkKey = input.pushToTalkKey;
    }

    if (typeof input.pushToMute === "boolean") {
      data.pushToMute = input.pushToMute;
    }

    if (
      typeof input.pushToMuteKey === "string" &&
      /^[A-Za-z0-9]{1,32}$/.test(input.pushToMuteKey)
    ) {
      data.pushToMuteKey = input.pushToMuteKey;
    }

    if (
      typeof input.deafenKey === "string" &&
      /^[A-Za-z0-9]{1,32}$/.test(input.deafenKey)
    ) {
      data.deafenKey = input.deafenKey;
    }

    if (
      input.screenShareQuality &&
      ScreenShareQualityNames.includes(input.screenShareQuality)
    ) {
      data.screenShareQuality = input.screenShareQuality;
    }

    if (typeof input.screenShareQualityAsk === "boolean") {
      data.screenShareQualityAsk = input.screenShareQualityAsk;
    }

    if (typeof input.screenShareAudio === "boolean") {
      data.screenShareAudio = input.screenShareAudio;
    }

    if (typeof input.directStream === "boolean") {
      data.directStream = input.directStream;
    }

    if (
      typeof input.streamViewers === "number" &&
      Number.isFinite(input.streamViewers)
    ) {
      data.streamViewers = storedStreamViewers(
        input.streamViewers,
        input.streamViewersOf,
      );
    }

    if (typeof input.streamEconomy === "boolean") {
      data.streamEconomy = input.streamEconomy;
    }

    if (CAMERA_HEIGHTS.includes(input.cameraHeight as CameraHeight)) {
      data.cameraHeight = input.cameraHeight as CameraHeight;
    }

    if (typeof input.inputVolume === "number") {
      data.inputVolume = input.inputVolume;
    }

    if (typeof input.outputVolume === "number") {
      data.outputVolume = input.outputVolume;
    }

    if (
      typeof input.soundVolume === "number" &&
      Number.isFinite(input.soundVolume)
    ) {
      data.soundVolume = Math.max(0, Math.min(1, input.soundVolume));
    }

    if (typeof input.deafen === "boolean") {
      data.deafen = input.deafen;
    }

    if (typeof input.micOn === "boolean") {
      data.micOn = input.micOn;
    }

    if (typeof input.userVolumes === "object") {
      Object.entries(input.userVolumes)
        .filter(
          ([userId, volume]) =>
            typeof userId === "string" && typeof volume === "number",
        )
        .forEach(([k, v]) => (data.userVolumes[k] = v));
    }

    if (typeof input.userMutes === "object") {
      Object.entries(input.userMutes)
        .filter(
          ([userId, muted]) => typeof userId === "string" && muted === true,
        )
        .forEach(([k, v]) => (data.userMutes[k] = v));
    }

    if (typeof input.screenShareVolumes === "object") {
      Object.entries(input.screenShareVolumes)
        .filter(
          ([userId, volume]) =>
            typeof userId === "string" && typeof volume === "number",
        )
        .forEach(([k, v]) => (data.screenShareVolumes[k] = v));
    }

    if (typeof input.screenShareMutes === "object") {
      Object.entries(input.screenShareMutes)
        .filter(
          ([userId, muted]) => typeof userId === "string" && muted === true,
        )
        .forEach(([k, v]) => (data.screenShareMutes[k] = v));
    }

    if (typeof input.userVideoHidden === "object") {
      Object.entries(input.userVideoHidden)
        .filter(
          ([userId, hidden]) => typeof userId === "string" && hidden === true,
        )
        .forEach(([k, v]) => (data.userVideoHidden[k] = v));
    }

    if (typeof input.userEffectsMuted === "object") {
      Object.entries(input.userEffectsMuted)
        .filter(
          ([userId, muted]) => typeof userId === "string" && muted === true,
        )
        .forEach(([k, v]) => (data.userEffectsMuted[k] = v));
    }

    if (Array.isArray(input.streamAppsOff)) {
      data.streamAppsOff = input.streamAppsOff
        .filter((key) => typeof key === "string" && key.length <= 64)
        .slice(-100);
    }

    if (typeof input.streamAppVolumes === "object") {
      Object.entries(input.streamAppVolumes ?? {})
        .filter(
          ([key, volume]) =>
            key.length <= 128 &&
            typeof volume === "number" &&
            Number.isFinite(volume),
        )
        .forEach(([k, v]) => (data.streamAppVolumes[k] = clampVolume(v)));
    }

    if (typeof input.streamAppMutes === "object") {
      Object.entries(input.streamAppMutes ?? {})
        .filter(([key, muted]) => key.length <= 128 && muted === true)
        .forEach(([k, v]) => (data.streamAppMutes[k] = v));
    }

    if (typeof input.joinOnDoubleClick === "boolean") {
      data.joinOnDoubleClick = input.joinOnDoubleClick;
    }

    return data;
  }

  /**
   * Set a user's volume
   * @param userId User ID
   * @param volume Volume
   */
  setUserVolume(userId: string, volume: number) {
    this.set("userVolumes", userId, volume);
  }

  /**
   * Get a user's volume
   * @param userId User ID
   * @returns Volume or default
   */
  getUserVolume(userId: string): number {
    // Konkord: ?? keeps a volume of 0 (|| turned it into 100%)
    return this.get().userVolumes[userId] ?? 1.0;
  }

  /**
   * Set whether a user is muted
   * @param userId User ID
   * @param muted Whether they should be muted
   */
  setUserMuted(userId: string, muted: boolean) {
    this.set("userMutes", userId, muted);
  }

  /**
   * Get whether a user is muted
   * @param userId User ID
   * @returns Whether muted
   */
  getUserMuted(userId: string): boolean {
    return this.get().userMutes[userId] || false;
  }

  /**
   * Konkord: choose not to see a person's camera and screen share (or to
   * see them again). The call applies it at once (rtc/state.tsx)
   * @param userId User ID
   * @param hidden Whether their video stays out
   */
  setUserVideoHidden(userId: string, hidden: boolean) {
    this.set("userVideoHidden", userId, hidden);
  }

  /**
   * Konkord: whether this person's camera and screen share stay out
   * @param userId User ID
   * @returns Whether hidden
   */
  getUserVideoHidden(userId: string): boolean {
    return this.get().userVideoHidden?.[userId] || false;
  }

  /**
   * Konkord: not hear a person's sound effects (soundboard) in calls
   * @param userId User ID
   * @param muted Whether their effects stay silent
   */
  setUserEffectsMuted(userId: string, muted: boolean) {
    this.set("userEffectsMuted", userId, muted);
  }

  /**
   * Konkord: whether a person's sound effects stay silent here
   * @param userId User ID
   */
  getUserEffectsMuted(userId: string): boolean {
    return this.get().userEffectsMuted?.[userId] || false;
  }

  /**
   * Konkord: whether the viewer accepted this person's camera (follows the
   * account: settings "konkord:cameras_seen")
   * @param userId User ID
   */
  getCameraSeen(userId: string): boolean {
    return !!this.state.settings.getValue("konkord:cameras_seen")?.[userId];
  }

  /**
   * Konkord: accept this person's camera (it comes by itself from now on) or
   * take it back
   * @param userId User ID
   * @param seen Accepted
   */
  setCameraSeen(userId: string, seen: boolean) {
    this.state.settings.setValue(
      "konkord:cameras_seen",
      withCameraSeen(
        this.state.settings.getValue("konkord:cameras_seen"),
        userId,
        seen,
      ),
    );
  }

  /**
   * Konkord: whether this person's camera stays out for now: their video was
   * left out, or "ask before showing" is on and it was never accepted
   * (rtc/hiddenVideo.ts cameraBlocked)
   * @param userId User ID
   */
  getCameraBlocked(userId: string): boolean {
    return cameraBlocked({
      hidden: this.getUserVideoHidden(userId),
      ask: this.state.settings.getValue("konkord:camera_ask") !== false,
      seen: this.getCameraSeen(userId),
    });
  }

  /**
   * Konkord: a text that changes whenever any camera's "blocked" may change
   * (the call re-applies who it receives)
   */
  get camerasBlockedKey(): string {
    const seen = this.state.settings.getValue("konkord:cameras_seen") ?? {};
    return `${this.state.settings.getValue("konkord:camera_ask") !== false}|${Object.keys(seen).join(",")}`;
  }

  /**
   * Konkord: everyone whose video stays out (the call watches this list)
   * @returns User IDs
   */
  get usersVideoHidden(): string[] {
    return Object.entries(this.get().userVideoHidden ?? {})
      .filter(([, hidden]) => hidden)
      .map(([userId]) => userId);
  }

  /**
   * Set a user's screen share volume
   * @param userId User ID
   * @param volume Volume
   */
  setScreenShareVolume(userId: string, volume: number) {
    this.set("screenShareVolumes", userId, volume);
  }

  /**
   * Get a user's screen share volume
   * @param userId User ID
   * @returns Volume or default
   */
  getScreenShareVolume(userId: string): number {
    // Konkord: ?? keeps a volume of 0 (|| turned it into 100%)
    return this.get().screenShareVolumes[userId] ?? 1.0;
  }

  /**
   * Set whether a user's screen share is muted
   * @param userId User ID
   * @param muted Whether they should be muted
   */
  setScreenShareMuted(userId: string, muted: boolean) {
    this.set("screenShareMutes", userId, muted);
  }

  /**
   * Get whether a user's screen share is muted
   * @param userId User ID
   * @returns Whether muted
   */
  getScreenShareMuted(userId: string): boolean {
    // Konkord: streams are only received after clicking "watch", so their
    // sound plays unless muted (it started muted, every time the app opened)
    return this.get().screenShareMutes[userId] ?? false;
  }

  /**
   * Konkord desktop: whether a program's sound stays out of our streams
   */
  isStreamAppOff(key: string): boolean {
    return this.get().streamAppsOff.includes(key);
  }

  /**
   * Konkord desktop: leave a program's sound out of our streams (or not)
   */
  setStreamAppOff(key: string, off: boolean) {
    const list = this.get().streamAppsOff.filter((k) => k !== key);
    if (off) list.push(key);
    this.set("streamAppsOff", list.slice(-100));
  }

  /**
   * Konkord: volume of a program in someone's stream
   */
  getStreamAppVolume(userId: string, app: string): number {
    return this.get().streamAppVolumes[`${userId}/${app}`] ?? 1.0;
  }

  setStreamAppVolume(userId: string, app: string, volume: number) {
    this.set("streamAppVolumes", `${userId}/${app}`, clampVolume(volume));
  }

  /**
   * Konkord: whether a program in someone's stream is muted
   */
  getStreamAppMuted(userId: string, app: string): boolean {
    return this.get().streamAppMutes[`${userId}/${app}`] ?? false;
  }

  setStreamAppMuted(userId: string, app: string, muted: boolean) {
    this.set("streamAppMutes", `${userId}/${app}`, muted);
  }

  /**
   * Set the preferred audio input device
   */
  set preferredAudioInputDevice(value: string | undefined) {
    this.set("preferredAudioInputDevice", value);
  }

  /**
   * Set the preferred audio output device
   */
  set preferredAudioOutputDevice(value: string | undefined) {
    this.set("preferredAudioOutputDevice", value);
  }

  /**
   * Set the preferred video input device
   */
  set preferredVideoDevice(value: string | undefined) {
    this.set("preferredVideoDevice", value);
  }

  /**
   * Set echo cancellation
   */
  set echoCancellation(value: boolean) {
    this.set("echoCancellation", value);
  }

  /**
   * Set noise cancellation
   */
  set noiseSupression(value: NoiseSuppresionState) {
    this.set("noiseSupression", value);
  }

  /**
   * Set noise suppression strength (DeepFilterNet3 only)
   */
  set noiseSuppressionStrength(value: number) {
    this.set("noiseSuppressionTuned", true);
    this.set("noiseSuppressionStrength", value);
  }

  /**
   * Set auto gain control
   */
  set autoGainControl(value: boolean) {
    this.set("autoGainControl", value);
  }

  set noiseGate(value: boolean) {
    this.set("noiseGate", value);
  }

  set pushToTalk(value: boolean) {
    this.set("pushToTalk", value);
  }

  set pushToTalkKey(value: string | undefined) {
    this.set("pushToTalkKey", value);
  }

  set pushToMute(value: boolean) {
    this.set("pushToMute", value);
  }

  set pushToMuteKey(value: string | undefined) {
    this.set("pushToMuteKey", value);
  }

  set deafenKey(value: string | undefined) {
    this.set("deafenKey", value);
  }

  /**
   * Set screen share quality
   */
  set screenShareQuality(value: ScreenShareQualityName) {
    this.set("screenShareQuality", value);
  }

  /**
   * Set screen share quality always ask
   */
  set screenShareQualityAsk(value: boolean) {
    this.set("screenShareQualityAsk", value);
  }

  /**
   * Set screen share audio
   */
  set screenShareAudio(value: boolean) {
    this.set("screenShareAudio", value);
  }

  set directStream(value: boolean) {
    this.set("directStream", value);
  }

  set streamEconomy(value: boolean) {
    this.set("streamEconomy", value);
  }

  get streamEconomy(): boolean {
    return this.get().streamEconomy === true;
  }

  set streamViewers(value: number) {
    // (a 5 picked now is a choice: see storedStreamViewers)
    this.set("streamViewersOf", STREAM_VIEWERS_MAX);
    this.set("streamViewers", clampStreamViewers(value));
  }

  /**
   * Konkord: set the camera's largest picture
   */
  set cameraHeight(value: CameraHeight) {
    if (CAMERA_HEIGHTS.includes(value)) this.set("cameraHeight", value);
  }

  /**
   * Set input volume
   */
  set inputVolume(value: number) {
    this.set("inputVolume", value);
  }

  /**
   * Set output volume
   */
  set outputVolume(value: number) {
    this.set("outputVolume", value);
  }

  /**
   * Konkord: volume of the app's sounds (0 to 1)
   */
  set soundVolume(value: number) {
    this.set("soundVolume", Math.max(0, Math.min(1, value)));
  }

  get soundVolume(): number {
    return this.get().soundVolume ?? 0.5;
  }

  /**
   * Set mic status
   */
  set micOn(value: boolean) {
    this.set("micOn", value);
  }

  /**
   * Set deafen status
   */
  set deafen(value: boolean) {
    this.set("deafen", value);
  }

  /**
   * Get the preferred audio input device
   */
  get preferredAudioInputDevice(): string | undefined {
    return this.get().preferredAudioInputDevice;
  }

  /**
   * Get the preferred audio output device
   */
  get preferredAudioOutputDevice(): string | undefined {
    return this.get().preferredAudioOutputDevice;
  }

  /**
   * Get the preferred video input device
   */
  get preferredVideoDevice(): string | undefined {
    return this.get().preferredVideoDevice;
  }

  /**
   * Get echo cancellation
   */
  get echoCancellation(): boolean | undefined {
    return this.get().echoCancellation;
  }

  /**
   * Get noise supression
   */
  get noiseSupression(): NoiseSuppresionState | undefined {
    return this.get().noiseSupression;
  }

  /**
   * Get noise suppression strength (DeepFilterNet3 only)
   */
  get noiseSuppressionStrength(): number {
    return this.get().noiseSuppressionStrength;
  }

  /**
   * Get auto gain control
   */
  get autoGainControl(): boolean | undefined {
    return this.get().autoGainControl;
  }

  get noiseGate(): boolean {
    return this.get().noiseGate;
  }

  get pushToTalk(): boolean {
    return this.get().pushToTalk;
  }

  get pushToTalkKey(): string | undefined {
    return this.get().pushToTalkKey;
  }

  get pushToMute(): boolean {
    return this.get().pushToMute;
  }

  get pushToMuteKey(): string | undefined {
    return this.get().pushToMuteKey;
  }

  get deafenKey(): string | undefined {
    return this.get().deafenKey;
  }

  /**
   * Get screen share quality
   */
  get screenShareQuality(): ScreenShareQualityName | undefined {
    return this.get().screenShareQuality;
  }

  /**
   * Get screen share quality always ask
   */
  get screenShareQualityAsk(): boolean {
    return this.get().screenShareQualityAsk;
  }

  /**
   * Get screen share audio
   */
  get screenShareAudio(): boolean {
    return this.get().screenShareAudio;
  }

  get directStream(): boolean {
    return this.get().directStream ?? true;
  }

  get streamViewers(): number {
    return clampStreamViewers(this.get().streamViewers ?? STREAM_VIEWERS_MAX);
  }

  /**
   * Konkord: the camera's largest picture (1080 when never chosen)
   */
  get cameraHeight(): CameraHeight {
    const height = this.get().cameraHeight;
    return CAMERA_HEIGHTS.includes(height) ? height : 1080;
  }

  /**
   * Get input volume
   */
  get inputVolume(): number {
    return this.get().inputVolume;
  }

  /**
   * Get output volume
   */
  get outputVolume(): number {
    return this.get().outputVolume;
  }

  /**
   * Get deafen status
   */
  get deafen(): boolean {
    return this.get().deafen;
  }

  /**
   * Get mic status
   */
  get micOn(): boolean {
    return this.get().micOn;
  }

  /**
   * Set whether double-clicking a voice channel joins it
   */
  set joinOnDoubleClick(value: boolean) {
    this.set("joinOnDoubleClick", value);
  }

  /**
   * Get whether double-clicking a voice channel joins it
   */
  get joinOnDoubleClick(): boolean {
    return this.get().joinOnDoubleClick;
  }
}
