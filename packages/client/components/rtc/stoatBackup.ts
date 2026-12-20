/**
 * Konkord (no relay server of ours): a stream a viewer can't get directly
 * goes through Stoat's own voice server, for that viewer only.
 *
 * The viewer asks the streamer ("need", on our call's data channel); the
 * streamer joins the channel's call on Stoat's voice server (as any Stoat app
 * does: the person started the stream, the viewer clicked to watch) and
 * publishes one smaller copy of the screen there (720p 30 at most, Stoat's
 * limits); the viewer joins the same call, listening only, and watches it.
 * When the last viewer that needs it stops ("done", or leaves our call), the
 * copy stops and the streamer leaves Stoat's call. One connection to Stoat
 * per app, shared by both sides (someone can stream and watch at once).
 *
 * Everything that is needed (connected or not, the copy up or not, which
 * screens we receive) is brought in line in one place, #sync, after every
 * change and every step that waited: nothing is left up for nobody.
 *
 * Konkord: also while someone on Stoat's own app is in that
 * call (setAudience), the copy is up there for them. It starts paused and
 * only goes out once one of them looks at it (Stoat's app takes a stream
 * when its tile is on screen); Stoat's server stops it again while nobody
 * there looks (dynacast). Nothing of it goes through our server.
 *
 * Stoat's app keeps a stream it took until it leaves the call, even when its
 * person went to another channel (the tile gone, never let go): so while only
 * Stoat's app takes the copy, every few minutes we look again (#lookAgain).
 *
 * The call list doesn't show twice who is in both (VoiceChannelPreview).
 */
import { Accessor, createSignal } from "solid-js";

import {
  type DisconnectReason,
  type LocalTrackPublication,
  type LocalVideoTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  BackupCodecPolicy,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";

import type { DirectSound } from "./directStream";
import { prefersH264Encoding } from "./h264Hardware";
import { keepParameterSets } from "./keepParameterSets";
import {
  type HealthSample,
  HEALTH_EVERY_MS,
  HEALTH_FIRST_MS,
  healthSample,
  healthSummary,
} from "./streamHealth";

/** Where a stream through Stoat that never came stopped (see #stuckAt) */
export type StuckAt = "join" | "streamer" | "copy" | "media";

/** Our call's data channel topic for these messages */
export const BACKUP_TOPIC = "konkord-backup";

/** The copy through Stoat: at most this tall and this many frames */
export const BACKUP_HEIGHT = 720;
export const BACKUP_FPS = 30;
export const BACKUP_BITRATE = 2_500_000;
/** what livekit leaves on a picture it holds in Firefox (LocalVideoTrack.ts) */
const LIVEKIT_HELD_BITRATE = 10;

/**
 * Stoat takes out of its call whoever publishes video over its limits
 * (voice-ingress; api.stoat.chat features.limits, An area of
 * 1280x1280, 0.3 to 2.5 times as wide as tall): our camera at 1080p was
 * taken out over and over. Every copy for Stoat is made to fit (stoatCopy)
 */
const STOAT_VIDEO_AREA = 1280 * 1280;
const STOAT_ASPECT_MIN = 0.3;
const STOAT_ASPECT_MAX = 2.5;

/** A copy's height for Stoat: at most `max`, its area within the limit */
export function stoatHeight(width: number, height: number, max: number) {
  const aspect = width && height ? width / height : 16 / 9;
  return Math.min(max, Math.floor(Math.sqrt(STOAT_VIDEO_AREA / aspect)));
}

/** Whether a picture this size may go to Stoat's call (unknown: yes) */
export function fitsStoat(width = 0, height = 0) {
  if (!width || !height) return true;
  const aspect = width / height;
  return (
    width * height <= STOAT_VIDEO_AREA &&
    aspect >= STOAT_ASPECT_MIN &&
    aspect <= STOAT_ASPECT_MAX
  );
}

/** A clone of a picture made to fit Stoat's limits; undefined if it can't */
export async function stoatCopy(
  track: MediaStreamTrack,
  max: number,
  fps: number,
) {
  const copy = track.clone();
  const { width = 0, height = 0 } = copy.getSettings?.() ?? {};
  await copy
    .applyConstraints({
      height: { max: stoatHeight(width, height, max) },
      frameRate: { max: fps },
      // (without it a camera only takes its own sizes, never smaller)
      resizeMode: "crop-and-scale",
    } as MediaTrackConstraints)
    .catch((err) =>
      console.warn("[konkord] couldn't make a picture smaller for Stoat", err),
    );
  let now = copy.getSettings?.() ?? {};
  // (the new size may only show with the next picture)
  if (!fitsStoat(now.width, now.height)) {
    await new Promise((done) => setTimeout(done, 500));
    now = copy.getSettings?.() ?? {};
  }
  if (fitsStoat(now.width, now.height)) return copy;
  copy.stop();
  // (the desktop app's screen is drawn by the app itself: asking it for a
  // smaller size changes nothing, 04/12. Each frame drawn smaller instead)
  // (a screen far wider than 16:9 stays over the limit at any size)
  const smaller =
    width && height && stoatSize(width, height, max)
      ? drawnSmaller(track, max, fps)
      : undefined;
  if (smaller) return smaller;
  console.warn(
    `[konkord] a picture of ${now.width}x${now.height} can't go to Stoat's call (over its limits)`,
  );
}

const even = (size: number) => Math.max(2, 2 * Math.floor(size / 2));

/** The size a picture is drawn at for Stoat; undefined if none fits */
function stoatSize(width: number, height: number, max: number) {
  const tall = even(stoatHeight(width, height, max));
  const wide = even((width * tall) / height);
  return fitsStoat(wide, tall) ? { width: wide, height: tall } : undefined;
}

/** A drawn copy broke: none made for a while (it would only break again) */
const DRAW_BROKE_WAIT_MS = 60_000;
let drawBrokeAt = -Infinity;

/** Chromium's own, typed for the page */
type FrameTools = {
  MediaStreamTrackGenerator?: new (init: {
    kind: "video";
  }) => MediaStreamTrack & {
    writable: WritableStream<VideoFrame>;
  };
  MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack }) => {
    readable: ReadableStream<VideoFrame>;
  };
};

/**
 * A copy of this picture at most `max` tall and within Stoat's limits, each
 * frame drawn smaller (at most `fps` a second; a picture changing shape is
 * followed); undefined where the browser can't (only Chromium can: the
 * desktop app, Chrome, Edge). Stopping it stops the reading; breaking ends
 * it ("ended", livekit takes it down)
 */
export function drawnSmaller(
  track: MediaStreamTrack,
  max: number,
  fps: number,
): MediaStreamTrack | undefined {
  const { MediaStreamTrackGenerator, MediaStreamTrackProcessor } =
    globalThis as unknown as FrameTools;
  if (
    !MediaStreamTrackGenerator ||
    !MediaStreamTrackProcessor ||
    typeof OffscreenCanvas === "undefined" ||
    Date.now() - drawBrokeAt < DRAW_BROKE_WAIT_MS
  )
    return;
  const { width = 0, height = 0 } = track.getSettings?.() ?? {};
  const first = width && height ? stoatSize(width, height, max) : undefined;
  if (!first) return;
  const source = track.clone();
  let out: InstanceType<NonNullable<FrameTools["MediaStreamTrackGenerator"]>>;
  let reader: ReadableStreamDefaultReader<VideoFrame>;
  let draw: OffscreenCanvasRenderingContext2D | null;
  const canvas = new OffscreenCanvas(first.width, first.height);
  try {
    out = new MediaStreamTrackGenerator({ kind: "video" });
    reader = new MediaStreamTrackProcessor({
      track: source,
    }).readable.getReader();
    draw = canvas.getContext("2d");
  } catch {
    source.stop();
    return;
  }
  if (!draw) {
    source.stop();
    return;
  }
  const writer = out.writable.getWriter();
  const stopOut = out.stop.bind(out);
  let over = false;
  out.stop = () => {
    if (over) return;
    over = true;
    source.stop();
    void reader.cancel().catch(() => {});
    void writer.close().catch(() => {});
    stopOut();
  };
  const gap = 1_000_000 / fps;
  let last = -Infinity;
  void (async () => {
    let broke = false;
    try {
      while (!over) {
        const { value: frame, done } = await reader.read();
        if (done || !frame) break;
        let drawn: VideoFrame | undefined;
        try {
          if (over) break;
          // (the clock went back: the sender started over)
          if (frame.timestamp < last) last = -Infinity;
          // (a frame too soon after the last one: skipped, at most fps)
          if (frame.timestamp - last < gap * 0.9) continue;
          last = frame.timestamp;
          // (a window resized, a phone turned: the copy takes the new shape)
          const size = stoatSize(frame.displayWidth, frame.displayHeight, max);
          if (
            size &&
            (size.width !== canvas.width || size.height !== canvas.height)
          ) {
            canvas.width = size.width;
            canvas.height = size.height;
          }
          draw.drawImage(frame, 0, 0, canvas.width, canvas.height);
          drawn = new VideoFrame(canvas, { timestamp: frame.timestamp });
        } finally {
          frame.close();
        }
        if (over) {
          drawn.close();
          break;
        }
        await writer.write(drawn).catch((err) => {
          drawn?.close();
          throw err;
        });
      }
    } catch (err) {
      if (!over) {
        broke = true;
        drawBrokeAt = Date.now();
        console.warn("[konkord] drawing a smaller copy stopped", err);
      }
    } finally {
      out.stop();
      // (nobody stopped it: livekit sees it end and takes it down, not a
      // still picture left on Stoat's call)
      if (broke) out.dispatchEvent(new Event("ended"));
    }
  })();
  return out;
}
/** Nobody on Stoat's app in its call this long: their copy goes */
const AUDIENCE_GONE_MS = 10_000;
/**
 * Only Stoat's app takes the copy: looked again after this, then twice as
 * long each time someone still looks (a look may show them a moment of it)
 */
const LOOK_FIRST_MS = 60_000;
const LOOK_MAX_MS = 5 * 60_000;
/** The stand-in camera: taken in this long where Stoat's call is on screen */
const STAND_IN_WAIT_MS = 4000;
/** A new copy: taken in this long where the stream is shown */
const RENEW_SETTLE_MS = 10_000;
/**
 * The new copy taken (the stream in Stoat's small window): looked again only
 * after this (each such look plays Stoat's "stream ended/started" sounds there)
 */
const LOOK_SHOWN_MS = 10 * 60_000;
/** Nobody needs Stoat's call this long: we leave it */
const IDLE_MS = 20_000;
/** A viewer asks again this often until the copy comes */
const ASK_AGAIN_MS = 5000;
/** No copy this long after asking: given up (said on the tile) */
const GIVE_UP_MS = 45_000;
/**
 * Konkord: the copy's track came and
 * no frame decoded; it was counted as through Stoat all the same. Counted when
 * a frame shows, a failure ("media") after this long without one.
 */
const PICTURE_MS = 20_000;
/** The direct picture back this long: the copy through Stoat is let go */
const DIRECT_SETTLE_MS = 5000;
/** Joining Stoat's call failed: tried again after this, then longer */
const RETRY_MS = 5000;
const RETRY_MAX_MS = 60_000;
/** Given up on a streamer: not asked again before this */
const AGAIN_AFTER_FAIL_MS = 2 * 60_000;
const MAX_MESSAGE_BYTES = 256;

type Message = { t: "need" } | { t: "done" } | { t: "on" } | { t: "off" };

export type BackupStatus = "asking" | "on" | "failed";

type Asked = {
  since: number;
  timer: ReturnType<typeof setInterval>;
  /** the direct picture came back: let go when it stays */
  settle?: ReturnType<typeof setTimeout>;
};

/** what Stoat's server says of who takes a track of ours (dynacast) */
type QualityUpdate = {
  trackSid?: string;
  subscribedQualities?: { enabled?: boolean }[];
  subscribedCodecs?: { codec?: string; qualities?: { enabled?: boolean }[] }[];
};
type QualityEvents = {
  on: (
    event: "subscribedQualityUpdate",
    fn: (update: QualityUpdate) => void,
  ) => void;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const isScreen = (pub: { source: Track.Source }) =>
  pub.source === Track.Source.ScreenShare ||
  pub.source === Track.Source.ScreenShareAudio;

export class StoatBackup {
  #room: Room;
  #join: () => Promise<{ url: string; token: string }>;
  #enabled: () => boolean;
  #onResult?: (ok: boolean, ms: number, step?: StuckAt) => void;
  #onHealth?: (summary: string) => void;
  #onProblem?: (name: string, message: string) => void;
  /** Konkord: the once-a-minute look at each stream watched through Stoat */
  #healthTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Konkord: copies whose first frame is awaited before they count */
  #pictureTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Receivers of the copies we watch, for the stats panel */
  #receivers = new Map<string, RTCRtpReceiver>();

  /** Stoat's call, while either side needs it */
  #stoat?: Room;
  #connecting = false;
  #failures = 0;
  #retryTimer?: ReturnType<typeof setTimeout>;
  #leaveTimer?: ReturnType<typeof setTimeout>;
  #closed = false;
  /**
   * Konkord (one call): in Stoat's call for the voice bridge
   * (stoatBridge.ts) while in ours, whatever the streams need
   */
  #present = false;
  #onStoat?: (room: Room | undefined, why?: DisconnectReason) => void;

  // streamer side
  /** viewers that asked for the copy */
  #needers = new Set<string>();
  /** viewers that asked with no stream of ours up (said once) */
  #noScreenTold = new Set<string>();
  /** people on Stoat's own app in Stoat's call of this channel */
  #audience = false;
  #copyPlace?: (needers: ReadonlySet<string>) => boolean;
  #onCopyGoing?: (going: boolean) => void;
  /** the copy goes out now (taken on Stoat's call, or a viewer of ours needs it) */
  #going = false;
  #audienceTimer?: ReturnType<typeof setTimeout>;
  /** copies someone on Stoat's call took (Stoat tells only the first time) */
  #taken = new Set<string>();
  /** Konkord: of those, the ones only taken in VP8 (see refuseH264): the
   * H.264 one stays off. Sent all the same, it took the VP8 one's share of
   * the link: 3 FPS on the only viewer's screen */
  #onlyVp8 = new Set<string>();
  #published: LocalTrackPublication[] = [];
  /** when Stoat's app is looked at again (only it takes the copy) */
  #lookTimer?: ReturnType<typeof setTimeout>;
  #lookEvery = LOOK_FIRST_MS;
  /** a look under way (the copy may still go meanwhile: #sync isn't held) */
  #looking = false;
  /** a new copy just went up for a look: who takes it is seen after this */
  #renewTimer?: ReturnType<typeof setTimeout>;
  #clones: MediaStreamTrack[] = [];
  /** the captures the copy was made from (others: a new copy) */
  #sourceId?: string;
  #publishing = false;
  /**
   * the capture whose copy couldn't be made small enough for Stoat: not
   * tried again
   */
  #tooBig?: string;
  /** the copy refused by Stoat: tried again only after a wait, longer each time */
  #publishFailures = 0;
  #publishAfter = 0;
  #publishTimer?: ReturnType<typeof setTimeout>;

  // viewer side
  #asked = new Map<string, Asked>();
  /**
   * Konkord (one call): people only on Stoat's app whose
   * stream we watch: straight from Stoat's call, nothing to ask (watchThere)
   */
  #there = new Set<string>();
  /** when we gave up on a streamer's copy */
  #failedAt = new Map<string, number>();
  status: Accessor<Map<string, BackupStatus>>;
  #setStatus: (status: Map<string, BackupStatus>) => void;
  streams: Accessor<Map<string, MediaStream>>;
  #setStreams: (streams: Map<string, MediaStream>) => void;
  sounds: Accessor<DirectSound[]>;
  #setSounds: (sounds: DirectSound[]) => void;

  constructor(
    room: Room,
    options: {
      /** a token for the channel's call on Stoat's voice server */
      join: () => Promise<{ url: string; token: string }>;
      /** only on our voice server (on Stoat's, streams go through it already) */
      enabled: () => boolean;
      /** counted (anonymously): the copy came, or didn't, and how fast */
      /** step: where a give up stopped (for the anonymous count) */
      onResult?: (ok: boolean, ms: number, step?: StuckAt) => void;
      /**
       * Konkord: once a minute, how a stream watched through Stoat
       * arrives, as the direct links say it (streamHealth.ts) + "via stoat":
       * a stream watched there in poor quality left nothing to read after
       */
      onHealth?: (summary: string) => void;
      /**
       * Konkord: why this side didn't do its part
       */
      onProblem?: (name: string, message: string) => void;
      /** Stoat's call joined (the room) or left (undefined): the voice bridge */
      onStoat?: (room: Room | undefined, why?: DisconnectReason) => void;
      /**
       * Konkord (the copy is one more viewer): a place free in
       * our stream (1 to 8) for the copy that only Stoat's app would take;
       * a viewer of ours who can't get it directly already had one
       */
      copyPlace?: (needers: ReadonlySet<string>) => boolean;
      /** the copy started or stopped going out (it takes a place and upload) */
      onCopyGoing?: (going: boolean) => void;
    },
  ) {
    this.#room = room;
    this.#join = options.join;
    this.#enabled = options.enabled;
    this.#onResult = options.onResult;
    this.#onHealth = options.onHealth;
    this.#onProblem = options.onProblem;
    this.#onStoat = options.onStoat;
    this.#copyPlace = options.copyPlace;
    this.#onCopyGoing = options.onCopyGoing;
    const [status, setStatus] = createSignal(new Map<string, BackupStatus>());
    const [streams, setStreams] = createSignal(new Map<string, MediaStream>());
    const [sounds, setSounds] = createSignal<DirectSound[]>([]);
    this.status = status;
    this.#setStatus = setStatus;
    this.streams = streams;
    this.#setStreams = setStreams;
    this.sounds = sounds;
    this.#setSounds = setSounds;
    room.on(RoomEvent.DataReceived, this.#onData);
    room.on(RoomEvent.ParticipantDisconnected, this.#onLeft);
    room.on(RoomEvent.LocalTrackUnpublished, this.#onLocalUnpublished);
    room.on(RoomEvent.LocalTrackPublished, this.#onLocalPublished);
  }

  // --- viewer side ---

  /** Ask for this streamer's copy through Stoat (again: nothing new) */
  need(identity: string) {
    if (this.#closed || !this.#enabled() || this.#asked.has(identity)) return;
    // (given up a moment ago: the direct link's next failure doesn't start
    // it all over at once)
    if (Date.now() - (this.#failedAt.get(identity) ?? 0) < AGAIN_AFTER_FAIL_MS)
      return;
    this.#asked.set(identity, {
      since: Date.now(),
      timer: setInterval(() => this.#ask(identity), ASK_AGAIN_MS),
    });
    this.#mark(identity, "asking");
    console.info("[konkord] stream through Stoat asked", identity);
    this.#ask(identity);
    this.#sync();
  }

  #ask(identity: string) {
    const asked = this.#asked.get(identity);
    if (!asked || this.streams().has(identity)) return;
    const waited = Date.now() - asked.since;
    if (waited > GIVE_UP_MS) {
      // given up: the streamer told so (no copy up for nobody); asked
      // again only when the direct link gives up again
      this.#onResult?.(false, waited, this.#stuckAt(identity));
      this.#forget(identity);
      this.#failedAt.set(identity, Date.now());
      this.#mark(identity, "failed");
      this.#sync();
      return;
    }
    this.#send(identity, { t: "need" });
  }

  /**
   * Konkord (two of a user's streams never came through
   * Stoat): where it stopped. join: we never got into Stoat's call;
   * streamer: the streamer never came into it; copy: no copy up there;
   * media: up, but its picture never reached us
   */
  #stuckAt(identity: string): StuckAt {
    if (!this.#stoat) return "join";
    if (!this.#stoat.remoteParticipants.has(identity)) return "streamer";
    return this.#screenOf(identity).some(
      (pub) => pub.source === Track.Source.ScreenShare,
    )
      ? "media"
      : "copy";
  }

  /** No longer needed (stopped watching) */
  done(identity: string) {
    this.#failedAt.delete(identity);
    if (!this.#asked.has(identity) && !this.status().has(identity)) return;
    this.#forget(identity);
    this.#mark(identity, undefined);
    this.#sync();
  }

  /**
   * The direct picture came: the copy through Stoat is let go once it has
   * stayed a few seconds (a direct link that comes and goes doesn't make
   * the picture jump back and forth)
   */
  directCame(identity: string, still: () => boolean) {
    this.#failedAt.delete(identity);
    const asked = this.#asked.get(identity);
    if (!asked) {
      if (this.status().get(identity) === "failed")
        this.#mark(identity, undefined);
      return;
    }
    if (this.status().get(identity) !== "on") return this.done(identity);
    asked.settle ??= setTimeout(() => {
      asked.settle = undefined;
      if (this.#asked.get(identity) === asked && still()) this.done(identity);
    }, DIRECT_SETTLE_MS);
  }

  /**
   * Konkord (one call): the streams of people only on Stoat's
   * app that we watch (all of them, every time): received from Stoat's call
   * as anyone there does, shown like a copy through Stoat
   */
  watchThere(identities: ReadonlySet<string>) {
    if (this.#closed) return;
    for (const identity of [...this.#there]) {
      if (identities.has(identity)) continue;
      this.#there.delete(identity);
      if (this.#asked.has(identity)) continue;
      this.#dropStream(identity);
      for (const pub of this.#screenOf(identity)) pub.setSubscribed(false);
    }
    for (const identity of identities) {
      if (this.#there.has(identity)) continue;
      this.#there.add(identity);
      for (const pub of this.#screenOf(identity)) pub.setSubscribed(true);
    }
  }

  /** The viewer side's streamers asked for, or given up on */
  asking() {
    return [...new Set([...this.#asked.keys(), ...this.status().keys()])];
  }

  /** Out of the asked ones: the streamer told, the screen not received */
  #forget(identity: string) {
    const asked = this.#asked.get(identity);
    if (!asked) return;
    clearInterval(asked.timer);
    clearTimeout(asked.settle);
    this.#asked.delete(identity);
    this.#send(identity, { t: "done" });
    this.#dropStream(identity);
    for (const pub of this.#screenOf(identity)) pub.setSubscribed(false);
  }

  #mark(identity: string, status: BackupStatus | undefined) {
    if (this.status().get(identity) === status) return;
    const next = new Map(this.status());
    if (status) next.set(identity, status);
    else next.delete(identity);
    this.#setStatus(next);
  }

  /** The streamer's screen (and its sound) on Stoat's call */
  #screenOf(identity: string): RemoteTrackPublication[] {
    const participant = this.#stoat?.remoteParticipants.get(identity);
    if (!participant) return [];
    return [...participant.trackPublications.values()].filter(isScreen);
  }

  #onStoatPublished = (
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    const identity = participant.identity;
    if (
      isScreen(pub) &&
      (this.#asked.has(identity) || this.#there.has(identity))
    )
      pub.setSubscribed(true);
  };

  #onStoatSubscribed = (
    track: RemoteTrack,
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    // (voices and cameras are the bridge's, stoatBridge.ts)
    if (!isScreen(pub)) return;
    const identity = participant.identity;
    const asked = this.#asked.get(identity);
    if (!asked && !this.#there.has(identity))
      return void pub.setSubscribed(false);
    if (pub.source === Track.Source.ScreenShare) {
      const streams = new Map(this.streams());
      streams.set(identity, new MediaStream([track.mediaStreamTrack]));
      this.#setStreams(streams);
      if (track.receiver) this.#receivers.set(identity, track.receiver);
      // (someone only on Stoat's app: their stream is there, nothing to count)
      if (!asked) return;
      const first = this.status().get(identity) !== "on";
      this.#mark(identity, "on");
      this.#watchHealth(identity, track);
      if (first) this.#countWhenShown(identity, track, asked.since);
      console.info("[konkord] stream through Stoat on", identity);
    } else if (pub.source === Track.Source.ScreenShareAudio) {
      this.#setSounds([
        ...this.sounds().filter((sound) => sound.identity !== identity),
        { identity, name: pub.trackName, track: track.mediaStreamTrack },
      ]);
    }
  };

  #onStoatUnsubscribed = (
    _track: RemoteTrack,
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    if (pub.source === Track.Source.ScreenShare)
      this.#dropStream(participant.identity);
    else if (pub.source === Track.Source.ScreenShareAudio)
      this.#setSounds(
        this.sounds().filter((s) => s.identity !== participant.identity),
      );
  };

  /** Receiver of a copy we watch through Stoat (stats panel) */
  receiver(identity: string) {
    return this.streams().has(identity)
      ? this.#receivers.get(identity)
      : undefined;
  }

  #watchHealth(identity: string, track: RemoteTrack) {
    this.#stopHealth(identity);
    const receiver = track.receiver;
    if (!this.#onHealth || !receiver) return;
    let before: HealthSample | undefined;
    // (still this track shown: not dropped or replaced meanwhile)
    const current = () =>
      this.streams().get(identity)?.getVideoTracks()[0] ===
      track.mediaStreamTrack;
    const next = () =>
      this.#healthTimers.set(
        identity,
        setTimeout(
          async () => {
            if (!current()) return;
            const now = await healthSample(receiver).catch(() => undefined);
            if (!current()) return;
            if (now && before) {
              const summary = healthSummary(before, now);
              if (summary) this.#onHealth?.(`${summary} via stoat`);
            }
            before = now;
            next();
          },
          before ? HEALTH_EVERY_MS : HEALTH_FIRST_MS,
        ),
      );
    next();
  }

  #stopHealth(identity: string) {
    clearTimeout(this.#healthTimers.get(identity));
    this.#healthTimers.delete(identity);
    clearTimeout(this.#pictureTimers.get(identity));
    this.#pictureTimers.delete(identity);
  }

  /** Konkord: counted through Stoat once a frame decodes (see PICTURE_MS) */
  #countWhenShown(identity: string, track: RemoteTrack, since: number) {
    const receiver = track.receiver;
    if (!receiver) return void this.#onResult?.(true, Date.now() - since);
    const started = Date.now();
    const current = () =>
      !this.#closed &&
      this.streams().get(identity)?.getVideoTracks?.()[0] ===
        track.mediaStreamTrack;
    const check = async () => {
      this.#pictureTimers.delete(identity);
      if (!current()) return;
      let decoded = 0;
      let bytes = 0;
      (await receiver.getStats().catch(() => undefined))?.forEach((stat) => {
        if (stat.type === "inbound-rtp" && stat.kind === "video") {
          decoded = stat.framesDecoded ?? 0;
          bytes = stat.bytesReceived ?? 0;
        }
      });
      if (!current()) return;
      if (decoded > 0) return void this.#onResult?.(true, Date.now() - since);
      if (Date.now() - started >= PICTURE_MS) {
        this.#onResult?.(false, Date.now() - since, "media");
        this.#problem(
          "StoatBackupNoPicture",
          `${Math.round(bytes / 1024)} kB arrived, no frame decoded`,
        );
        return;
      }
      this.#pictureTimers.set(identity, setTimeout(check, 1000));
    };
    this.#pictureTimers.set(identity, setTimeout(check, 1000));
  }

  #dropStream(identity: string) {
    this.#stopHealth(identity);
    this.#receivers.delete(identity);
    if (this.streams().has(identity)) {
      const streams = new Map(this.streams());
      streams.delete(identity);
      this.#setStreams(streams);
    }
    if (this.sounds().some((sound) => sound.identity === identity))
      this.#setSounds(this.sounds().filter((s) => s.identity !== identity));
    // still asked: waiting for the copy again (its own time to come)
    const asked = this.#asked.get(identity);
    if (!asked) return;
    asked.since = Date.now();
    this.#mark(identity, "asking");
  }

  // --- streamer side ---

  /**
   * Konkord: whether people on Stoat's own app are in Stoat's
   * call of this channel: our stream goes up there for them too
   */
  setAudience(present: boolean) {
    if (this.#closed) return;
    // (gone: only after a while, someone dropping out of Stoat's call for a
    // moment doesn't take the copy down and up again)
    clearTimeout(this.#audienceTimer);
    this.#audienceTimer = undefined;
    if (!present && this.#audience) {
      this.#audienceTimer = setTimeout(() => {
        this.#audienceTimer = undefined;
        this.#setAudience(false);
      }, AUDIENCE_GONE_MS);
      return;
    }
    this.#setAudience(present);
  }

  /**
   * Konkord (one call): whether to be in Stoat's call for the
   * voice bridge, streams or not
   */
  setPresent(present: boolean) {
    if (this.#closed || this.#present === present) return;
    this.#present = present;
    this.#sync();
  }

  #setAudience(present: boolean) {
    if (this.#audience === present || this.#closed) return;
    this.#audience = present;
    console.info(
      present
        ? "[konkord] people on Stoat's app in this call: our stream goes there too"
        : "[konkord] nobody on Stoat's app in this call any more",
    );
    this.#sync();
  }

  /** someone on Stoat's call needs our copy (a viewer of ours, or Stoat's app) */
  #copyWanted() {
    // (it is one viewer: once going it keeps its place, and whoever else
    // needs it gets it at no cost; it starts only with a place free, so
    // nobody watching directly is cut for it)
    if (!this.#going && !(this.#copyPlace?.(this.#needers) ?? true))
      return false;
    return this.#needers.size > 0 || (this.#audience && !!this.#ownScreen());
  }

  /** whether the copy goes out now: it takes a place and its upload */
  copyGoing() {
    return this.#going;
  }

  #setGoing(going: boolean) {
    if (this.#going === going) return;
    this.#going = going;
    this.#onCopyGoing?.(going);
  }

  #onData = (
    payload: Uint8Array,
    participant?: RemoteParticipant,
    _kind?: unknown,
    topic?: string,
  ) => {
    if (topic !== BACKUP_TOPIC || !participant || this.#closed) return;
    if (payload.byteLength > MAX_MESSAGE_BYTES) return;
    let message: Message;
    try {
      message = JSON.parse(decoder.decode(payload));
    } catch {
      return;
    }
    const from = participant.identity;
    switch (message?.t) {
      case "need":
        if (!this.#enabled()) return;
        if (!this.#ownScreen()) {
          // (asked every 5 s while it lasts: said once per viewer)
          if (!this.#noScreenTold.has(from)) {
            this.#noScreenTold.add(from);
            this.#problem(
              "StoatBackupNoScreen",
              "asked for our stream, none of ours live",
            );
          }
          return;
        }
        this.#noScreenTold.delete(from);
        if (this.#needers.has(from)) {
          // (asked again: the "on" may have been lost; or a place opened)
          if (this.#published.length) this.#send(from, { t: "on" });
          else this.#sync();
          return;
        }
        console.info("[konkord] a viewer needs our stream through Stoat");
        this.#needers.add(from);
        this.#sync();
        return;
      case "done":
        this.#needers.delete(from);
        this.#noScreenTold.delete(from);
        this.#sync();
        return;
      case "on":
        // the copy is on Stoat's call (should its publish have come first)
        this.#sync();
        return;
      case "off":
        // the streamer stopped the copy: asked again while we still need it
        if (this.#asked.has(from)) this.#dropStream(from);
        return;
    }
  };

  /** Our own screen share on our call (its picture and sound) */
  #ownScreen() {
    const local = this.#room.localParticipant;
    const video = local.getTrackPublication(Track.Source.ScreenShare)?.track
      ?.mediaStreamTrack;
    if (!video || video.readyState !== "live") return;
    const audio = local.getTrackPublication(Track.Source.ScreenShareAudio);
    const sound = audio?.track?.mediaStreamTrack;
    return {
      video,
      audio: sound,
      audioName: audio?.trackName,
      id: `${video.id}|${sound?.readyState === "live" ? sound.id : ""}`,
    };
  }

  /** Viewers of ours the copy serves (they asked for it) */
  get needing(): ReadonlySet<string> {
    return this.#needers;
  }

  /**
   * Our screen changed (another window or screen): a copy of the new one
   * (the old capture's copy stops: nothing of the old window goes on)
   */
  refresh() {
    if (this.#published.length && this.#ownScreen()?.id !== this.#sourceId)
      this.#unpublish();
    this.#sync();
  }

  async #publish(stoat: Room) {
    this.#publishing = true;
    const started = Date.now();
    try {
      const screen = this.#ownScreen();
      if (!screen) return;
      // (a copy of the capture: stopping it never stops our stream)
      this.#sourceId = screen.id;
      // (a screen too wide for Stoat, far wider than 16:9: no copy at all)
      const video = await stoatCopy(screen.video, BACKUP_HEIGHT, BACKUP_FPS);
      if (!video) {
        this.#tooBig = screen.id;
        this.#problem(
          "StoatBackupSize",
          "our screen's copy can't be made small enough for Stoat",
        );
        return;
      }
      this.#clones.push(video);
      const copy = await stoat.localParticipant.publishTrack(video, {
        source: Track.Source.ScreenShare,
        simulcast: false,
        // Konkord (a user's stream at 5-15 FPS through Stoat):
        // H.264 as our own stream (state.tsx), on the GPU; LiveKit's VP8
        // default went out encoded on the processor, which a game keeps busy
        videoCodec: prefersH264Encoding() ? "h264" : "vp8",
        // (a viewer without H.264 gets VP8 beside it: the default policy moves
        // everyone to VP8 for good, see refuseH264)
        backupCodecPolicy: BackupCodecPolicy.SIMULCAST,
        // (a screen's own field: livekit ignores videoEncoding for it and
        // took its default, 15 FPS: every copy went out at 15)
        screenShareEncoding: {
          maxBitrate: BACKUP_BITRATE,
          maxFramerate: BACKUP_FPS,
        },
      });
      this.#published.push(copy);
      if (this.#closed) return this.#unpublish();
      // only for Stoat's app so far: held until one of them looks at it
      await this.#applySending();
      if (screen.audio?.readyState === "live") {
        const audio = screen.audio.clone();
        this.#clones.push(audio);
        const sound = await stoat.localParticipant.publishTrack(audio, {
          source: Track.Source.ScreenShareAudio,
          name: screen.audioName,
        });
        this.#published.push(sound);
        // (its sound too, the picture taken meanwhile: both go)
        await this.#applySending();
      }
      if (this.#closed) return this.#unpublish();
      this.#publishFailures = 0;
      console.info(
        `[konkord] our stream goes through Stoat too (${Date.now() - started} ms)`,
      );
      if (this.#stoat === stoat)
        for (const viewer of this.#needers) this.#send(viewer, { t: "on" });
    } catch (err) {
      // (our call ended while it went up: nothing failed)
      if (this.#closed) return;
      console.warn("[konkord] couldn't send the stream through Stoat", err);
      this.#problem("StoatBackupPublish", err);
      this.#unpublish();
      const wait = Math.min(
        RETRY_MS * 2 ** this.#publishFailures,
        RETRY_MAX_MS,
      );
      this.#publishFailures++;
      this.#publishAfter = Date.now() + wait;
      clearTimeout(this.#publishTimer);
      this.#publishTimer = setTimeout(() => this.#sync(), wait);
    } finally {
      this.#publishing = false;
      // (whatever changed while it waited: no one needs it now, another
      // window, Stoat's call gone)
      this.refresh();
    }
  }

  /**
   * Konkord: only Stoat's app takes our
   * copy, and it may only be a tile gone with its person to another channel
   * (Stoat's app never lets go of it then). First, not to bother whoever
   * looks: a stand-in camera of ours (held, nothing sent), which Stoat's app
   * takes only where its call is on screen; taken: all stays. Not taken: the
   * copy goes and a new one comes up, held, which Stoat's app takes only
   * where the stream is shown (its small window on another channel, a stream
   * made big); nowhere: nothing goes out. (Old one off, then the new one up:
   * Stoat's server shows us streaming by the last of these; Stoat's app
   * there says the stream ended and started.)
   */
  async #lookAgain() {
    const stoat = this.#stoat;
    const copy = this.#published.find(
      (pub) => pub.source === Track.Source.ScreenShare,
    );
    const screen = this.#ownScreen();
    if (
      !stoat ||
      !copy ||
      this.#publishing ||
      this.#looking ||
      this.#needers.size ||
      !this.#taken.has(copy.trackSid) ||
      !screen ||
      screen.id !== this.#sourceId
    )
      // (another window meanwhile: its copy first)
      return this.refresh();
    this.#looking = true;
    try {
      const standIn = screen.video.clone();
      let seen = false;
      try {
        await standIn
          .applyConstraints({ height: { max: 90 }, frameRate: { max: 1 } })
          .catch(() => {});
        const probe = await stoat.localParticipant.publishTrack(standIn, {
          source: Track.Source.Camera,
          simulcast: false,
        });
        try {
          await this.#sending(probe, false);
          seen = await this.#takenWithin(probe.trackSid, STAND_IN_WAIT_MS);
        } finally {
          this.#taken.delete(probe.trackSid);
          if (probe.track)
            void stoat.localParticipant
              .unpublishTrack(probe.track)
              .catch(() => {});
        }
      } finally {
        standIn.stop();
      }
      // (the copy went or changed meanwhile, a viewer of ours came: as is)
      if (
        this.#closed ||
        this.#stoat !== stoat ||
        !this.#published.includes(copy) ||
        this.#needers.size
      )
        return;
      const every = Math.min(this.#lookEvery * 2, LOOK_MAX_MS);
      if (seen) {
        this.#lookEvery = every;
        console.info(
          `[konkord] Stoat's app has the call open: our stream stays (looked again in ${every / 1000} s)`,
        );
        return;
      }
      // a new copy (up again in refresh, below)
      this.#unpublish();
      this.#lookEvery = every;
      this.#renewTimer = setTimeout(() => {
        this.#renewTimer = undefined;
        const video = this.#published.find(
          (pub) => pub.source === Track.Source.ScreenShare,
        );
        const looked = !!video && this.#taken.has(video.trackSid);
        this.#lookEvery = looked ? LOOK_SHOWN_MS : LOOK_FIRST_MS;
        console.info(
          looked
            ? `[konkord] Stoat's app shows our stream: it goes on (looked again in ${this.#lookEvery / 1000} s)`
            : "[konkord] nobody on Stoat's app looks at our stream: held, nothing goes out",
        );
        void this.#applySending();
      }, RENEW_SETTLE_MS);
    } catch (err) {
      if (this.#closed) return;
      console.warn("[konkord] couldn't look again at Stoat's app", err);
      this.#problem("StoatBackupLook", err);
    } finally {
      this.#looking = false;
      this.refresh();
    }
  }

  /** whether Stoat's server says a track of ours is taken within `ms` */
  async #takenWithin(sid: string, ms: number) {
    const end = Date.now() + ms;
    while (!this.#taken.has(sid) && Date.now() < end && !this.#closed)
      await new Promise((done) => setTimeout(done, 200));
    return this.#taken.has(sid);
  }

  /** only Stoat's app takes the copy: looked again in a while */
  #planLook(onlyStoat: boolean) {
    if (this.#publishing || this.#looking || this.#renewTimer) return;
    if (!onlyStoat) {
      clearTimeout(this.#lookTimer);
      this.#lookTimer = undefined;
      this.#lookEvery = LOOK_FIRST_MS;
      return;
    }
    this.#lookTimer ??= setTimeout(() => {
      this.#lookTimer = undefined;
      void this.#lookAgain();
    }, this.#lookEvery);
  }

  #stopLooking() {
    clearTimeout(this.#lookTimer);
    clearTimeout(this.#renewTimer);
    this.#lookTimer = this.#renewTimer = undefined;
    this.#lookEvery = LOOK_FIRST_MS;
  }

  #unpublish() {
    const stoat = this.#stoat;
    for (const pub of this.#published)
      if (pub.track && stoat)
        void stoat.localParticipant.unpublishTrack(pub.track).catch(() => {});
    this.#published = [];
    this.#taken.clear();
    this.#setGoing(false);
    this.#stopLooking();
    for (const track of this.#clones) track.stop();
    this.#clones = [];
    this.#sourceId = undefined;
  }

  #onLocalPublished = (pub: LocalTrackPublication) => {
    // (the stream's sound came or changed: a copy with it)
    if (isScreen(pub)) this.refresh();
  };

  #onLocalUnpublished = (pub: LocalTrackPublication) => {
    if (pub.source === Track.Source.ScreenShareAudio) return this.refresh();
    if (pub.source !== Track.Source.ScreenShare) return;
    // our stream ended: the copy too
    for (const viewer of this.#needers) this.#send(viewer, { t: "off" });
    this.#needers.clear();
    this.#sync();
  };

  #onLeft = (participant: RemoteParticipant) => {
    this.#needers.delete(participant.identity);
    this.#noScreenTold.delete(participant.identity);
    if (this.#asked.has(participant.identity)) this.done(participant.identity);
    else this.#sync();
  };

  // --- Stoat's call, and keeping everything in line ---

  /** Brings Stoat's call, the copy and what we receive in line with who needs them */
  #sync() {
    if (this.#closed) return;
    if (!this.#enabled()) {
      this.#needers.clear();
      for (const identity of [...this.#asked.keys()]) this.#forget(identity);
    }
    const wanted = this.#copyWanted() || this.#asked.size > 0 || this.#present;
    const stoat = this.#stoat;
    if (wanted) {
      clearTimeout(this.#leaveTimer);
      this.#leaveTimer = undefined;
      if (!stoat && !this.#connecting && !this.#retryTimer)
        void this.#connect();
    } else if (stoat && !this.#leaveTimer) {
      this.#leaveTimer = setTimeout(() => {
        this.#leaveTimer = undefined;
        if (!this.#copyWanted() && !this.#asked.size && !this.#present)
          this.#leave();
      }, IDLE_MS);
    }
    if (this.#publishing) return;
    if (!this.#copyWanted() || !stoat) {
      if (this.#published.length) {
        this.#unpublish();
        console.info("[konkord] our stream's copy on Stoat taken down");
      }
    } else if (
      !this.#published.length &&
      this.#ownScreen() &&
      // (a capture whose copy can't be small enough: never again)
      this.#ownScreen()?.id !== this.#tooBig &&
      Date.now() >= this.#publishAfter
    ) {
      void this.#publish(stoat);
    } else void this.#applySending();
    for (const identity of this.#asked.keys())
      for (const pub of this.#screenOf(identity))
        if (!pub.isSubscribed) pub.setSubscribed(true);
  }

  /**
   * The copy (picture and sound) goes out while a viewer of ours needs it or
   * someone on Stoat's call takes its picture, and is held otherwise. Only
   * the picture counts: Stoat's app takes every sound in the call, the
   * stream's too, whether anyone looks at the stream or not
   */
  async #applySending() {
    const video = this.#published.find(
      (pub) => pub.source === Track.Source.ScreenShare,
    );
    const taken = !!video && this.#taken.has(video.trackSid);
    const on = this.#needers.size > 0 || taken;
    this.#setGoing(on);
    this.#planLook(taken && !this.#needers.size);
    for (const own of this.#published) {
      // (the format it really went up in: Firefox's only one is VP8)
      const unused =
        this.#onlyVp8.has(own.trackSid) &&
        (own.track as LocalVideoTrack | undefined)?.codec === "h264";
      await this.#sending(own, on && !unused);
    }
  }

  /**
   * Stoat's server says whether anyone takes a track of ours (dynacast; also
   * before the copy is up: remembered)
   */
  #onQuality = (update: QualityUpdate) => {
    if (!update.trackSid) return;
    const taken = [
      ...(update.subscribedQualities ?? []),
      ...(update.subscribedCodecs ?? []).flatMap(
        (codec) => codec.qualities ?? [],
      ),
    ].some((quality) => quality.enabled);
    if (taken) this.#taken.add(update.trackSid);
    else this.#taken.delete(update.trackSid);
    const inCodec = (codec: string) =>
      update.subscribedCodecs?.some(
        (one) =>
          one.codec?.toLowerCase() === codec &&
          one.qualities?.some((quality) => quality.enabled),
      );
    if (inCodec("vp8") && !inCodec("h264")) this.#onlyVp8.add(update.trackSid);
    else this.#onlyVp8.delete(update.trackSid);
    void this.#applySending();
  };

  /**
   * Stoat's call came back after a full reconnect: livekit published our
   * copy again (new ids, sent): ours are those now, held as they should be
   */
  #onStoatRepublished = (pub: LocalTrackPublication) => {
    if (!isScreen(pub) || this.#published.includes(pub)) return;
    // (the same capture copy: livekit says so of every publish, ours too)
    const at = this.#published.findIndex((own) => own.track === pub.track);
    if (at < 0) return;
    this.#taken.delete(this.#published[at].trackSid);
    this.#published[at] = pub;
    void this.#applySending();
  };

  /**
   * A copy sent or held, without telling Stoat it is muted (Stoat's app then
   * shows it as off and never takes it). The picture held this way is sent
   * again by Stoat's server itself once taken (dynacast); its sound by us.
   */
  async #sending(pub: LocalTrackPublication, on: boolean) {
    const sender = pub.track?.sender;
    if (!sender) return;
    const params = sender.getParameters();
    if (!params.encodings?.length) return;
    if (params.encodings.every((encoding) => encoding.active !== false) === on)
      return;
    for (const encoding of params.encodings) {
      encoding.active = on;
      // (in Firefox livekit holds a picture by asking for a tiny one too, and
      // only undoes it when it is the one that turns it on again)
      if (on && encoding.maxBitrate === LIVEKIT_HELD_BITRATE) {
        encoding.maxBitrate = BACKUP_BITRATE;
        encoding.scaleResolutionDownBy = 1;
      }
    }
    await sender.setParameters(params).catch(() => {});
  }

  async #connect() {
    this.#connecting = true;
    let stoat: Room | undefined;
    const started = Date.now();
    try {
      const { url, token } = await this.#join();
      if (this.#closed) return;
      const asked = Date.now() - started;
      // (dynacast: Stoat's server stops the copy while nobody there takes it)
      stoat = new Room({ adaptiveStream: false, dynacast: true });
      const room = stoat;
      room.on(RoomEvent.LocalTrackPublished, this.#onStoatRepublished);
      // (a copy from an AMD card had no picture for who took it late; set
      // as the sender is made, before its first key frame)
      room.localParticipant.on("localSenderCreated", keepParameterSets);
      room.on(RoomEvent.TrackPublished, this.#onStoatPublished);
      room.on(RoomEvent.TrackSubscribed, this.#onStoatSubscribed);
      room.on(RoomEvent.TrackUnsubscribed, this.#onStoatUnsubscribed);
      room.on(RoomEvent.Disconnected, (why) => this.#onStoatGone(room, why));
      await room.connect(url, token, { autoSubscribe: false });
      (room.engine as unknown as QualityEvents | undefined)?.on(
        "subscribedQualityUpdate",
        this.#onQuality,
      );
      if (this.#closed) return void room.disconnect();
      this.#stoat = room;
      this.#failures = 0;
      this.#onStoat?.(room);
      console.info(
        `[konkord] in Stoat's call (asked ${asked} ms, joined ${Date.now() - started} ms)`,
      );
    } catch (err) {
      console.warn("[konkord] couldn't join Stoat's call for a stream", err);
      this.#problem(
        "StoatBackupJoin",
        err,
        this.#needers.size ? "streamer" : "viewer",
      );
      void stoat?.disconnect();
      this.#retryLater();
    } finally {
      this.#connecting = false;
      this.#sync();
    }
  }

  #problem(name: string, error: unknown, side?: string) {
    const text =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    this.#onProblem?.(name, `${side ? `${side}, ` : ""}${text}`.slice(0, 200));
  }

  #retryLater() {
    if (this.#closed || this.#retryTimer) return;
    const wait = Math.min(RETRY_MS * 2 ** this.#failures, RETRY_MAX_MS);
    this.#failures++;
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      this.#sync();
    }, wait);
  }

  /** Stoat's call dropped us: joined again while someone needs it */
  #onStoatGone(room: Room, why?: DisconnectReason) {
    if (this.#stoat !== room) return;
    this.#stoat = undefined;
    this.#onStoat?.(undefined, why);
    this.#published = [];
    this.#taken.clear();
    this.#setGoing(false);
    this.#stopLooking();
    for (const track of this.#clones) track.stop();
    this.#clones = [];
    this.#sourceId = undefined;
    for (const identity of new Set([...this.#asked.keys(), ...this.#there]))
      this.#dropStream(identity);
    if (this.#copyWanted() || this.#asked.size || this.#present)
      this.#retryLater();
  }

  #leave() {
    const stoat = this.#stoat;
    if (!stoat) return;
    this.#unpublish();
    this.#stoat = undefined;
    this.#onStoat?.(undefined);
    for (const identity of this.#there) this.#dropStream(identity);
    void stoat.disconnect();
    console.info("[konkord] left Stoat's call (nobody needs the stream there)");
  }

  #send(identity: string, message: Message) {
    if (this.#closed) return;
    void this.#room.localParticipant
      .publishData(encoder.encode(JSON.stringify(message)), {
        reliable: true,
        topic: BACKUP_TOPIC,
        destinationIdentities: [identity],
      })
      .catch(() => {});
  }

  /** Our call ended */
  close() {
    if (this.#closed) return;
    for (const identity of [...this.#asked.keys()]) this.#forget(identity);
    this.#closed = true;
    this.#room.off(RoomEvent.DataReceived, this.#onData);
    this.#room.off(RoomEvent.ParticipantDisconnected, this.#onLeft);
    this.#room.off(RoomEvent.LocalTrackUnpublished, this.#onLocalUnpublished);
    this.#room.off(RoomEvent.LocalTrackPublished, this.#onLocalPublished);
    this.#needers.clear();
    clearTimeout(this.#audienceTimer);
    clearTimeout(this.#leaveTimer);
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#publishTimer);
    this.#unpublish();
    const stoat = this.#stoat;
    this.#stoat = undefined;
    if (stoat) this.#onStoat?.(undefined);
    void stoat?.disconnect();
  }
}
