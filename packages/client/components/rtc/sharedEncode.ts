import { decodesLocally } from "./encoderCheck";
import { captureOf } from "./evenFrames";
import { prefersH264Encoding } from "./h264Hardware";
import { ParameterSets } from "./h264ParameterSets";
import { LastPicture, realSize } from "./lastPicture";
import { MemoryFrames } from "./memoryFrames";
import { HIGH_SHARE } from "./streamBitrates";
import { cardBusy } from "./streamInfo";

/**
 * Konkord: one encode of our stream for every direct viewer.
 *
 * Each direct viewer has its own connection, and the browser encodes the
 * picture once per connection: 6 viewers, 6 encodes (measured: 32% of a
 * core for 1 viewer, 178% for 6, at 1080p60 on the GPU). Here a WebCodecs
 * encoder encodes it once, and each connection sends a tiny stand-in track
 * whose encoded frames get the real ones put in their place (encoded
 * insertable streams). The viewers receive a normal H.264 stream.
 *
 * Chromium only (WebCodecs, MediaStreamTrackProcessor, createEncodedStreams);
 * elsewhere each connection encodes its own copy as before.
 */

/**
 * Konkord: a viewer whose oldest waiting frame is this old starts again at a
 * key frame
 */
const MAX_QUEUE_MS = 400;
/** …and never holds more frames than this */
const MAX_QUEUE = 30;
/** Key frames asked by viewers (picture loss), at most one this often */
const KEY_FRAME_MIN_MS = 1000;
/** Frames waiting in the encoder above this are dropped (it is behind) */
const MAX_ENCODE_QUEUE = 2;
/** Konkord: frames come in but none comes out this long: the encoder is stuck */
const STALL_MS = 2500;
/** Konkord: stuck again this soon after a restart: give up (one per viewer) */
const RESTART_WINDOW_MS = 30_000;
/**
 * Konkord: a still screen (paused game, a menu, the desktop) gives no new
 * frames; the last one goes again this often, else viewers saw nothing come for
 * seconds, took the stream for broken and dropped it, and someone starting to
 * watch got no picture at all until something moved
 */
const STILL_REFRESH_MS = 1000;
/** Size of the stand-in picture each connection encodes (next to nothing) */
const STAND_IN_WIDTH = 64;
const STAND_IN_HEIGHT = 36;
/**
 * Konkord: frames out after a key frame was asked, none of them one: the
 * encoder ignored it (everyone joining after that would wait for a picture)
 */
const KEY_IGNORED_AFTER = 10;
/**
 * Konkord: H.264 level 5.1 (the codecs below), in pixels per second: past it a
 * card asked without the frame rate isn't tried (an ultrawide at 60)
 */
const LEVEL_MAX_PIXEL_RATE = 983_040 * 256;
/** Konkord: on the card without the frame rate, this share of frames dropped... */
const NO_RATE_DROPPED = 0.2;
/** ...in this many readings in a row: the card can't keep up (see #watchNoRate) */
const NO_RATE_BEHIND_READINGS = 3;
/** Konkord: busy this many readings in a row: frames go through memory */
const BUSY_READINGS = 2;
/** Konkord: …this many in a row without gaining from it: undone for good */
const NO_GAIN_READINGS = 3;
/** Konkord: …this many in a row with the card quick again: back to it */
const CALM_READINGS = 10;
/** Konkord: a frame's way to memory under this: the card is quick again (ms) */
const CALM_WAIT_MS = 15;

export function sharedEncodeSupported() {
  return (
    typeof VideoEncoder === "function" &&
    typeof MediaStreamTrackProcessor === "function" &&
    typeof RTCRtpSender !== "undefined" &&
    "createEncodedStreams" in RTCRtpSender.prototype &&
    prefersH264Encoding() &&
    canSendH264() &&
    h264Agreeable()
  );
}

const isH264 = (codec: RTCRtpCodec) =>
  codec.mimeType.toLowerCase() === "video/h264";

/**
 * Konkord: only H.264 on this connection, Constrained Baseline first (the
 * profile the shared encode makes, every browser decodes it). The send list
 * first, else the receive list: Android's WebView refuses its own send list
 * ("Missing codec from recv codec capabilities"), and the refusal
 * left VP8 agreed with H.264 frames put in (viewer decoded nothing)
 * @returns false when the browser refuses both
 */
export function preferOnlyH264(transceiver: RTCRtpTransceiver) {
  if (!transceiver.setCodecPreferences) return false;
  const rank = (codec: RTCRtpCodec) =>
    /profile-level-id=42e0/i.test(codec.sdpFmtpLine ?? "") ? 0 : 1;
  for (const caps of [
    RTCRtpSender.getCapabilities?.("video"),
    RTCRtpReceiver.getCapabilities?.("video"),
  ]) {
    const h264 = (caps?.codecs ?? [])
      .filter(isH264)
      .sort((a, b) => rank(a) - rank(b));
    if (!h264.length) continue;
    try {
      transceiver.setCodecPreferences(h264);
      return true;
    } catch {
      // the next list
    }
  }
  return false;
}

/**
 * Konkord: a connection here can be held to H.264, found once at start on a
 * connection that never connects: the offer must still carry the video.
 * Android's WebView 124 sends H.264 only at level 4.1 and receives it only at
 * 3.1, wants each codec in both lists, and drops the video altogether.
 * Unknown yet: not used.
 */
let agreeable: boolean | undefined;
async function probeH264() {
  let pc: RTCPeerConnection | undefined;
  try {
    pc = new RTCPeerConnection();
    const held = preferOnlyH264(
      pc.addTransceiver("video", { direction: "sendonly" }),
    );
    const { sdp = "" } = await pc.createOffer();
    agreeable = held && /^m=video [1-9]/m.test(sdp) && /H264\//.test(sdp);
  } catch {
    agreeable = false;
  }
  pc?.close();
}
if (typeof RTCPeerConnection === "function" && typeof window !== "undefined")
  void probeH264();
function h264Agreeable() {
  return agreeable === true;
}

/**
 * Konkord: the browser sends H.264 at all (Chrome on phones without it for
 * calls offers only VP8/VP9). Without it the connection agreed VP8 and got
 * the shared H.264 frames put in, which the viewer could never decode;
 * see also h264Agreeable
 */
export function canSendH264(
  capabilities = RTCRtpSender.getCapabilities?.("video"),
) {
  return !!capabilities?.codecs.some(isH264);
}

type Chunk = { data: ArrayBuffer; key: boolean; at: number };

type Viewer = {
  /** Its connection started sending (frames before that would pile up) */
  ready: boolean;
  queue: Chunk[];
  paused: boolean;
  /** Nothing sent until a key frame (just joined, resumed or fell behind) */
  waitingKey: boolean;
  removed: boolean;
  /**
   * Konkord: its link can't carry the shared encode: its connection encodes
   * its own copy (adapted to that link), sent as it is
   */
  own: boolean;
  /**
   * Konkord: fell behind and its connection hasn't sent since: the key
   * frame is asked when it sends again (a stopped connection asking every
   * time made key frames for everyone, over and over)
   */
  stalled: boolean;
  /** Konkord: its own copy started (frames before its first key are dropped) */
  ownStarted: boolean;
};

export type SharedTarget = {
  height: number;
  fps: number;
  /** the table's bitrate for this size and frame rate (Baseline's) */
  bitrate: number;
  /**
   * Konkord: the most the slowest link carries
   */
  cap?: number;
};

export type SharedStats = {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  /** Average time from a frame given to the encoder to its output */
  encodeMs: number;
  /** Frames dropped since the last stats because the encoder was behind */
  dropped: number;
  keyFrames: number;
  /** Konkord: viewers' queues that fell too far behind and started again */
  restarts: number;
  /** Konkord: the encoder was asked for on the graphics card (and given) */
  hardware: boolean;
  /** Konkord: longest wait between two frames from the capture, in ms */
  captureGap: number;
  /** Konkord: longest wait between two frames out of the encoder, in ms */
  outputGap: number;
  /**
   * Konkord: what the capture gave, before any encoding: frames per second,
   * the frame rate asked for, and
   * the frames' size and kind ("2560x1440 BGRA": copies in memory)
   */
  captureFps: number;
  targetFps: number;
  frames: string;
};

/**
 * Konkord: H.264 High first:
 * the same picture with 20-25 % fewer bits (image quality VMAF measured on
 * the RTX 3070 and the Ryzen's Radeon, see HIGH_SHARE), and the
 * decoders take it whatever profile the connection named (Chrome, Edge,
 * Firefox measured). Then Constrained Baseline, the profile every encoder
 * makes (Chrome's on the processor makes only that); level 5.1 covers
 * 1440p60
 */
const HIGH_CODECS = ["avc1.640033", "avc1.64002a", "avc1.64001f"];
const BASELINE_CODECS = ["avc1.42e033", "avc1.42e02a", "avc1.42e01f"];
const CODECS = [...HIGH_CODECS, ...BASELINE_CODECS];

/**
 * Konkord: High failed on this computer (no picture, an error): no new
 * shared encode tries it again while the app is open
 */
let highFailed = false;

/** Konkord: the bitrate an encoder of this codec gets for the table's one */
export function codecBitrate(codec: string, bitrate: number) {
  return HIGH_CODECS.includes(codec)
    ? Math.round(bitrate * HIGH_SHARE)
    : bitrate;
}

/** A window being dragged changes size all the time: one new size this often */
const RESIZE_EVERY_MS = 200;

/**
 * The size to encode a frame at: its own shape, no taller than asked (the encoder
 * scales it), and even, as H.264 needs
 */
export function encodeSize(
  frame: { displayWidth: number; displayHeight: number },
  maxHeight: number,
) {
  const height = Math.min(maxHeight, frame.displayHeight);
  const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2);
  return {
    width: even((frame.displayWidth * height) / frame.displayHeight),
    height: even(height),
  };
}

/**
 * Konkord: what a frame needs before the encoder, set to this size, gets it:
 * - "as-is": really that size, or a frame the encoder shrinks by itself as
 *   it always did (a whole screen, I420/NV12 already in memory);
 * - "crop": a pixel too wide or too tall (a window 1439 tall goes out at
 *   1438): the extra row is cut off, nothing is drawn again or blurred;
 * - "draw": a picture from the graphics card (or BGRA/RGBA) that the encoder
 *   refuses as it comes: a window on a 125% screen (shown smaller than its
 *   real pixels) or one of an odd size. The graphics card redraws it at the
 *   encode size (see #shrink). Only those: the redraw keeps some 90 MB more
 * on the graphics card and saves no processor on a whole screen
 */
export function redrawPlan(
  frame: {
    displayWidth: number;
    displayHeight: number;
    format: string | null;
    codedWidth: number;
    codedHeight: number;
    visibleRect: { width: number; height: number } | null;
  },
  size: { width: number; height: number },
  cropHonored = CROP_HONORED,
  cardEncodes = true,
): "as-is" | "crop" | "draw" {
  const extraWidth = frame.displayWidth - size.width;
  const extraHeight = frame.displayHeight - size.height;
  // shown at the size it really has (a window on a 125% screen isn't)
  const unscaled =
    frame.visibleRect?.width === frame.displayWidth &&
    frame.visibleRect?.height === frame.displayHeight;
  // (shown at the size asked isn't enough: a 2567x1382 window shown at
  // 2560x1378 gave "Encoding error")
  if (unscaled && !extraWidth && !extraHeight) return "as-is";
  const odd = frame.displayWidth % 2 === 1 || frame.displayHeight % 2 === 1;
  // a whole screen the capture already shows smaller than it is (2560x1440
  // shown at 1280x720), asked smaller still: even, and of the same shape as
  // what goes out, which the card's encoder shrinks by itself. Redrawn, the
  // app kept 490 MB more. Only whole: a
  // part of a bigger picture (a window trimmed to fit) needs the cut the
  // encoder ignores, see below. And not for the processor's encoder: it
  // would read the whole screen back for every frame
  const real = frame.visibleRect;
  const sameShape =
    cardEncodes &&
    !!real &&
    real.width === frame.codedWidth &&
    real.height === frame.codedHeight &&
    real.width % 2 === 0 &&
    real.height % 2 === 0 &&
    real.width * size.height === real.height * size.width &&
    frame.displayWidth * size.height === frame.displayHeight * size.width;
  const onCard = frame.format === null || /^(BGR|RGB)/.test(frame.format);
  // cut straight from the frame's own pixels
  if (
    unscaled &&
    (extraWidth === 0 || extraWidth === 1) &&
    (extraHeight === 0 || extraHeight === 1)
  )
    // Konkord: before Chromium 153 the encoder ignores the cut (crbug
    // 543284189): on the graphics card "Encoding error"; frames in memory the
    // encoder shrinks by itself without trouble (measured too)
    return cropHonored ? "crop" : onCard ? "draw" : "as-is";
  return onCard && ((!unscaled && !sameShape) || odd) ? "draw" : "as-is";
}

/**
 * Konkord: whether this browser's encoder honours a frame's visible part
 * (Chromium 153 on; other browsers don't use the shared encode)
 */
const CROP_HONORED = (() => {
  if (typeof navigator === "undefined") return true;
  const major = Number(navigator.userAgent.match(/Chrome\/(\d+)/)?.[1]);
  return !major || major >= 153;
})();

/** Chromium's MediaStreamTrackProcessor, typed for the page (the bundled
 * types only know the worker version) */
type TrackProcessor = new (init: { track: MediaStreamTrack }) => {
  readable: ReadableStream<VideoFrame>;
};

function framesOf(track: MediaStreamTrack) {
  const Processor = MediaStreamTrackProcessor as unknown as TrackProcessor;
  return new Processor({ track }).readable.getReader();
}

/**
 * Konkord: one connection's encoded frames (createEncodedStreams works once
 * per sender), handed to whichever shared encoder carries this viewer now.
 * With a second, smaller encode (everyone at the size of their
 * own screen) a viewer moves between the two.
 */
export class SenderPort {
  /** What takes the connection's frames now (nothing: they're dropped) */
  handle?: (
    frame: RTCEncodedVideoFrame,
    controller: TransformStreamDefaultController<RTCEncodedVideoFrame>,
  ) => void;

  constructor(readonly sender: RTCRtpSender) {
    const { readable, writable } = (
      sender as RTCRtpSender & {
        createEncodedStreams(): {
          readable: ReadableStream<RTCEncodedVideoFrame>;
          writable: WritableStream<RTCEncodedVideoFrame>;
        };
      }
    ).createEncodedStreams();
    void readable
      .pipeThrough(
        new TransformStream<RTCEncodedVideoFrame, RTCEncodedVideoFrame>({
          transform: (frame, controller) => this.handle?.(frame, controller),
        }),
      )
      .pipeTo(writable)
      .catch(() => {});
  }
}

export class SharedEncoder {
  /** The stand-in track given to every direct connection */
  readonly track: MediaStreamTrack;

  #scaled: MediaStreamTrack;
  #encoder: VideoEncoder;
  #reader: ReadableStreamDefaultReader<VideoFrame>;
  #standIn: CanvasRenderingContext2D;
  #tick = 0;
  #viewers = new Set<Viewer>();
  #needKey = true;
  #lastKeyAsk = 0;
  #keyTimer?: ReturnType<typeof setTimeout>;
  #closed = false;
  #codec = CODECS[0];
  #target: SharedTarget;
  /** Konkord: what the encoder runs now (update compares with it) */
  #applied: SharedTarget = { height: 0, fps: 0, bitrate: 0 };
  #applying = false;
  #size = { width: 0, height: 0 };
  /** Konkord: one more stand-in frame asked, to carry waiting frames */
  #draining = false;
  /** Konkord: watch for an encoder that stopped (see #checkStall) */
  #watchdog: ReturnType<typeof setInterval>;
  #lastInput = 0;
  #lastOutput = performance.now();
  #restartedAt = -RESTART_WINDOW_MS;
  #restarts = 0;
  #onError: (error: unknown) => void;
  /** Konkord: the size frames really come at (see #pump) */
  #frameSize?: { width: number; height: number };
  /** Konkord: the real pixels of the last frame encoded ("2560x1440") */
  #realSize?: string;
  #resizedAt = -Infinity;
  /** For the log, when the encoder fails */
  #lastFrame = "";
  /**
   * Konkord: the capture's last picture, sent again while the screen is still:
   * one for all the encoders of this capture (see lastPicture.ts)
   */
  #last: LastPicture;
  /** Konkord: the size our own frames are shown at (the other encoder's differ) */
  #shown?: { displayWidth: number; displayHeight: number };
  /** Konkord: with frames through memory, the last of those instead */
  #still?: VideoFrame;
  /** Konkord: where frames are made smaller before the encoder (see #shrink) */
  #small?: OffscreenCanvas;
  #smallContext?: OffscreenCanvasRenderingContext2D;
  #encoderConfig = "";
  /** Konkord: SPS/PPS in front of every key frame (see h264ParameterSets.ts) */
  #parameterSets = new ParameterSets();
  /**
   * Konkord: the graphics card's encoder made no picture, or ignored key
   * frame requests: the processor's from then on (see encoderCheck.ts)
   */
  #noHardware = false;
  /** Konkord: the bitrate asked of the encoder now (High's is smaller) */
  #wantedBitrate = 0;
  /** Konkord: what the encoder runs (codec, card or processor, size) */
  #signature = "";
  /** Konkord: the next key frame is decoded here first (a new setup) */
  #checkNext?: { codec: string; hardware: boolean; signature: string };
  /** Konkord: frames out since a key frame was asked, until one comes */
  #keyWait?: number;
  #keysIgnored = 0;
  /** Konkord: restarted to get a key frame: the one it starts with isn't an answer */
  #restartedForKey = false;
  /** Konkord: the encoder runs on the card without the frame rate */
  #noRate = false;
  /** Konkord: that turned out too much for the card: not again */
  #noRateOff = false;
  #noRateBehind = 0;
  #noRateOver = 0;
  /**
   * Konkord: the card counts 30 FPS without the frame rate (it sent far more
   * than asked): it gets the bitrate times 30/FPS
   */
  #countsThirty = false;
  /** Konkord: frames go through memory, the card is busy (see #watchBusy) */
  #memory?: MemoryFrames;
  #memoryOff = false;
  #fpsBefore = 0;
  #busy = 0;
  #noGain = 0;
  #calm = 0;
  /** Konkord: frames that found the line to memory full */
  #lineDropped = 0;
  /** Konkord: the last frame encoded */
  #lastStamp = -Infinity;
  // stats
  #started = new Map<number, number>();
  #encodeTime = 0;
  #captureGap = 0;
  #capturedFrames = 0;
  #capturedAt = 0;
  #outputGap = 0;
  #outputAt = 0;
  #encodedFrames = 0;
  #encodedBytes = 0;
  #dropped = 0;
  #keyFrames = 0;
  #statsAt = performance.now();

  constructor(
    source: MediaStreamTrack,
    target: SharedTarget,
    onError: (error: unknown) => void,
    // Konkord: the encoder before this one found the card's encoder no good
    // (see noHardware): this one starts on the processor's
    noHardware = false,
  ) {
    this.#target = target;
    this.#onError = onError;
    this.#noHardware = noHardware;

    // the browser scales and paces our own copy of the capture (on the GPU)
    this.#scaled = captureOf(source).clone();
    this.#last = new LastPicture(captureOf(source));

    const canvas = document.createElement("canvas");
    canvas.width = STAND_IN_WIDTH;
    canvas.height = STAND_IN_HEIGHT;
    // in memory, not on the graphics card: every tiny frame painted there was
    // read back to be encoded (a round trip to the card per frame sent)
    this.#standIn = canvas.getContext("2d", { willReadFrequently: true })!;
    this.track = canvas.captureStream(0).getVideoTracks()[0];

    this.#encoder = this.#newEncoder();

    this.#reader = framesOf(this.#scaled);
    this.#watchdog = setInterval(() => this.#checkStall(), 1000);
    void this.#start();
  }

  #newEncoder() {
    const encoder: VideoEncoder = new VideoEncoder({
      output: (chunk) => this.#output(chunk),
      error: (error) => {
        if (this.#closed || encoder !== this.#encoder) return;
        // Konkord: High failing on this card: a new encoder in Baseline (an
        // encoder that failed is closed for good)
        // (not when the browser took an unused encoder back: QuotaExceededError,
        // the streamer in a game; directStream starts a new one in High)
        if (
          !highFailed &&
          HIGH_CODECS.includes(this.#codec) &&
          error.name !== "QuotaExceededError"
        ) {
          console.warn(
            `[konkord] shared encode failed in High (${error.message}): H.264 Baseline from now on`,
          );
          highFailed = true;
          this.#encoder = this.#newEncoder();
          this.#restartEncoder();
          return;
        }
        this.close();
        this.#onError(error);
      },
    });
    return encoder;
  }

  async #start() {
    try {
      await this.#reconfigure(true);
    } catch (error) {
      this.close();
      this.#onError(error);
      return;
    }
    void this.#pump();
  }

  /** Konkord: one configure at a time (update asks every couple of seconds) */
  async #reconfigure(resize: boolean) {
    this.#applying = true;
    try {
      await this.#applyTarget(resize);
    } finally {
      this.#applying = false;
    }
  }

  /**
   * Size, frame rate and bitrate for every viewer: the biggest size any of
   * them shows, the bitrate the slowest link carries
   */
  async update(target: SharedTarget) {
    this.#target = target;
    // the running configure picks the newest target up on the next update
    if (this.#applying) return;
    const applied = this.#applied;
    // Konkord: compared with what the encoder runs, not with the last ask
    // (small drops one after another never reached it); a drop applies
    // right away (the link can't carry more), a rise when worth it
    const wanted = (t: SharedTarget) =>
      Math.min(codecBitrate(this.#codec, t.bitrate), t.cap ?? Infinity);
    const bitrateChanged =
      wanted(target) < wanted(applied) * 0.92 ||
      wanted(target) > wanted(applied) * 1.15;
    if (
      target.height !== applied.height ||
      target.fps !== applied.fps ||
      bitrateChanged
    ) {
      // Konkord: the capture follows the frame rate too: left at 60 with the
      // encoder at 24's bitrate, the picture only got blurrier
      await this.#reconfigure(
        target.height !== applied.height || target.fps !== applied.fps,
      ).catch((error: unknown) => {
        this.close();
        this.#onError(error);
      });
    }
  }

  async #applyTarget(resize: boolean) {
    if (this.#closed) return;
    // Konkord: one target for the whole configure (update may change
    // #target meanwhile: the next update applies that)
    const target = { ...this.#target };
    const { height, fps } = target;
    if (resize || !this.#size.height) {
      await this.#scaled
        // Konkord: the rate asked, not only a ceiling: a capture already at
        // 30 (the browser's default when nothing asked for more) stayed at
        // 30 under a ceiling of 60
        .applyConstraints({
          height: { max: height },
          frameRate: { ideal: fps, max: fps },
        })
        .catch(() => {});
    }
    const settings = this.#scaled.getSettings();
    // even sizes, as H.264 needs
    const outHeight =
      this.#frameSize?.height ??
      Math.max(2, Math.floor((settings.height ?? height) / 2) * 2);
    // Konkord: the size frames really come at, once one came: before the first
    // frame the capture reports the biggest screen's size, whatever was picked
    const outWidth =
      this.#frameSize?.width ??
      Math.max(
        2,
        Math.floor(
          ((settings.width ?? (height * 16) / 9) * outHeight) /
            (settings.height ?? height) /
            2,
        ) * 2,
      );

    // Konkord: the graphics card first, else the processor: Chromium takes
    // "prefer-hardware" as hardware only, so a computer without an H.264
    // encoder on its card (Linux) had no shared encode and fell back
    // to one encode per viewer, 2 viewers at most on the processor (a
    // camera reached 1 of 7). One encode on the processor still beats one
    // per viewer
    // Konkord: the card asked once more without the frame rate: Chromium
    // refuses a card's encoder past a rate of pixels it assumes (NVIDIA,
    // 1920x1080 at 60 yes, 2560x1440 at 60 or a 125% window no), and 1440p60
    // then went on the processor, 125% of a core; without the frame rate the
    // card takes it (5%, the bitrate as asked: it follows the frames' times)
    type Try = {
      codec: string;
      hardwareAcceleration: HardwareAcceleration;
      rate: boolean;
    };
    const tries = CODECS.filter(
      (codec) => !highFailed || !HIGH_CODECS.includes(codec),
    )
      .flatMap(
        (codec): Try[] =>
          (this.#noHardware
            ? (["prefer-software", "no-preference"] as const)
            : (["prefer-hardware", "no-preference"] as const)
          ).flatMap((hardwareAcceleration): Try[] =>
            hardwareAcceleration === "prefer-hardware" &&
            !this.#noRateOff &&
            outWidth * outHeight * fps <= LEVEL_MAX_PIXEL_RATE
              ? [
                  { codec, hardwareAcceleration, rate: true },
                  { codec, hardwareAcceleration, rate: false },
                ]
              : [{ codec, hardwareAcceleration, rate: true }],
          ),
        // the asked one (card, or processor after a failed check) before
        // "whatever the browser picks", for every codec
      )
      .sort(
        (a, b) =>
          Number(a.hardwareAcceleration === "no-preference") -
          Number(b.hardwareAcceleration === "no-preference"),
      );
    for (const { codec, hardwareAcceleration, rate } of tries) {
      const wanted = Math.min(
        codecBitrate(codec, target.bitrate),
        target.cap ?? Infinity,
      );
      const config: VideoEncoderConfig = {
        codec,
        width: outWidth,
        height: outHeight,
        bitrate: rate
          ? wanted
          : this.#countsThirty
            ? Math.round((wanted * 30) / Math.max(30, fps))
            : wanted,
        ...(rate ? { framerate: fps } : {}),
        hardwareAcceleration,
        latencyMode: "realtime",
        // Konkord: alt-tab changes the whole picture at once: without a steady
        // rate the frames grow huge for a moment, the link's estimate collapses
        // and the viewers' picture drops to 9 FPS for seconds (none of that with
        // this, on the same upload)
        bitrateMode: "constant",
        avc: { format: "annexb" },
      };
      const support = await VideoEncoder.isConfigSupported(config);
      if (!support.supported) continue;
      if (this.#closed) return;
      // (High failed while this was asked: Baseline next)
      if (highFailed && HIGH_CODECS.includes(codec)) continue;
      if (
        codec !== this.#codec ||
        outWidth !== this.#size.width ||
        outHeight !== this.#size.height
      ) {
        this.#needKey = true;
        // Konkord: another stream: its first key frame brings its own sets
        // (a new bitrate or frame rate keeps the encoder, which doesn't send
        // them again: AMD's only did on its first key frame)
        this.#parameterSets.forget();
      }
      // Konkord: a new size on the running encoder ended in "Encoding error" on
      // the graphics card: it starts clean
      if (
        this.#encoder.state === "configured" &&
        (outWidth !== this.#size.width || outHeight !== this.#size.height)
      ) {
        this.#encoder.reset();
        this.#started.clear();
      }
      const signature = `${codec} ${hardwareAcceleration} ${outWidth}x${outHeight}`;
      if (signature !== this.#signature)
        this.#checkNext = {
          codec,
          hardware: hardwareAcceleration === "prefer-hardware",
          signature,
        };
      this.#signature = signature;
      this.#codec = codec;
      this.#size = { width: outWidth, height: outHeight };
      this.#encoderConfig = `${codec} ${hardwareAcceleration}${rate ? "" : " no-rate"} ${wanted}`;
      this.#wantedBitrate = wanted;
      this.#noRate = !rate;
      this.#encoder.configure(config);
      this.#applied = target;
      return;
    }
    throw new Error("no H.264 encoder for the shared stream");
  }

  async #pump() {
    const reader = this.#reader;
    for (;;) {
      let result: ReadableStreamReadResult<VideoFrame>;
      try {
        result = await reader.read();
      } catch {
        return;
      }
      // a new source took over (setSource): its own pump runs
      if (result.done) return;
      const frame = result.value;
      if (this.#closed || reader !== this.#reader) {
        frame.close();
        return;
      }
      // every frame the capture gave counts, encoded or not
      this.#capturedFrames++;
      // (kept even when not encoded: a still screen gives no other, and one
      // left from before would be a second picture held, see lastPicture.ts)
      this.#shown = {
        displayWidth: frame.displayWidth,
        displayHeight: frame.displayHeight,
      };
      if (!this.#memory) this.#keepLast(frame);
      // nobody to send to (all paused, or all on their own copy): nothing
      // to encode
      const active = [...this.#viewers].some(
        (viewer) => !viewer.paused && !viewer.own,
      );
      if (!active || this.#encoder.state !== "configured") {
        frame.close();
        continue;
      }
      // Konkord: another size (a new screen or window, a window resized, a
      // game changing the resolution): told to encode it as it was, the graphics
      // card gave "Encoding error" and even took the app down. The encoder goes
      // to that size first; frames meanwhile are dropped
      const size = encodeSize(frame, this.#target.height);
      // (the screen's own resolution too: shown at the same size, its frames
      // go to the encoder at their real one, see redrawPlan)
      const real = realSize(frame);
      this.#lastFrame = `${frame.displayWidth}x${frame.displayHeight} ${frame.format ?? "texture"}`;
      if (
        size.width !== this.#size.width ||
        size.height !== this.#size.height ||
        real !== (this.#realSize ?? real)
      ) {
        const at = performance.now();
        // (a still screen gives only this one: #refreshStill sends it when the
        // encoder can't go to its size now)
        this.#keepLast(frame);
        // (nor may one of the size before, still in line, take its place)
        this.#memory?.forget();
        frame.close();
        if (!this.#applying && at - this.#resizedAt >= RESIZE_EVERY_MS) {
          this.#resizedAt = at;
          this.#frameSize = size;
          if (real !== (this.#realSize ?? real)) {
            this.#forgetFrames();
            this.#restartEncoder();
            continue;
          }
          void this.#reconfigure(false).catch((error: unknown) => {
            this.close();
            this.#onError(error);
          });
        }
        continue;
      }
      this.#realSize = real;
      const now = performance.now();
      if (this.#capturedAt)
        this.#captureGap = Math.max(this.#captureGap, now - this.#capturedAt);
      this.#capturedAt = now;
      // Konkord: frames again after a pause: the encoder has had no chance
      // to answer yet (not stuck)
      if (now - this.#lastInput > 1000) this.#lastOutput = now;
      this.#lastInput = now;
      if (this.#encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
        this.#dropped++;
        frame.close();
        continue;
      }
      if (this.#memory) {
        if (!this.#memory.push(frame, size)) this.#lineDropped++;
        continue;
      }
      const small = this.#shrink(frame, size);
      this.#encode(small);
      if (small !== frame) small.close();
      frame.close();
    }
  }

  #encode(frame: VideoFrame) {
    this.#started.set(frame.timestamp, performance.now());
    this.#lastStamp = frame.timestamp;
    try {
      this.#encoder.encode(frame, { keyFrame: this.#needKey });
      if (this.#needKey) {
        this.#keyFrames++;
        this.#keyWait ??= 0;
      }
      this.#needKey = false;
    } catch {
      // reconfiguring: the next frame goes
    }
  }

  /**
   * Konkord: the graphics card full (a heavy game): the frames come to
   * memory several at a time instead of one after another (memoryFrames.ts),
   * until the card is quick again. No gain from it: undone, and not tried
   * again
   */
  #watchBusy(stats: SharedStats, wait: number | undefined) {
    const { encodeMs, fps, captureFps, targetFps, hardware } = stats;
    // (nobody watching: nothing to judge by)
    if (this.#closed || this.#memoryOff || !fps) return;
    const count = (so: boolean, readings: number) => (so ? readings + 1 : 0);
    if (this.#memory) {
      this.#noGain = count(
        fps < this.#fpsBefore * 1.1 && fps < captureFps * 0.8,
        this.#noGain,
      );
      this.#calm = count((wait ?? Infinity) < CALM_WAIT_MS, this.#calm);
      if (this.#noGain >= NO_GAIN_READINGS) this.#leaveMemory("no gain");
      else if (this.#calm >= CALM_READINGS) {
        console.info("[konkord] graphics card quick again: frames straight");
        this.#memory.close();
        this.#memory = undefined;
      }
      return;
    }
    this.#busy = count(
      hardware && cardBusy(encodeMs) && fps < targetFps * 0.8,
      this.#busy,
    );
    if (this.#busy < BUSY_READINGS) return;
    console.info(
      `[konkord] graphics card busy (${Math.round(encodeMs)} ms a frame, ${fps} FPS): frames through memory`,
    );
    this.#fpsBefore = fps;
    this.#busy = this.#noGain = this.#calm = this.#noRateBehind = 0;
    try {
      this.#memory = new MemoryFrames(
        (frame) => {
          // (the encoder may have gone to another size meanwhile, or got the
          // last picture again: never an older one after it)
          if (
            this.#encoder.state === "configured" &&
            frame.codedWidth === this.#size.width &&
            frame.codedHeight === this.#size.height &&
            frame.timestamp > this.#lastStamp
          ) {
            this.#encode(frame);
            this.#keepStill(frame);
            // (nothing of the capture held while it goes through memory)
            this.#last.letGo();
          }
        },
        (reason) => this.#leaveMemory(reason),
      );
    } catch (error) {
      this.#leaveMemory(String(error));
    }
  }

  #leaveMemory(reason: string) {
    console.warn(`[konkord] frames through memory: off (${reason})`);
    this.#memoryOff = true;
    this.#memory?.close();
    this.#memory = undefined;
  }

  #output(chunk: EncodedVideoChunk) {
    const started = this.#started.get(chunk.timestamp);
    if (started !== undefined) {
      this.#encodeTime += performance.now() - started;
      this.#started.delete(chunk.timestamp);
    }
    if (this.#started.size > 120) this.#started.clear();
    this.#encodedFrames++;
    this.#encodedBytes += chunk.byteLength;
    const now = performance.now();
    this.#lastOutput = now;
    if (this.#outputAt)
      this.#outputGap = Math.max(this.#outputGap, now - this.#outputAt);
    this.#outputAt = now;

    const key = chunk.type === "key";
    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);
    const fixed = this.#parameterSets.fix(bytes, key);
    const data = fixed.buffer as ArrayBuffer;
    if (key) {
      this.#keyWait = undefined;
      // Konkord: the key frame a restart starts with answers no request. It
      // set the count back to zero, so "ignored twice in a row" never came:
      // a card that ignores requests was restarted on every one of them,
      // for the whole stream, and never left for the processor's encoder
      if (this.#restartedForKey) this.#restartedForKey = false;
      else this.#keysIgnored = 0;
    } else if (
      this.#keyWait !== undefined &&
      ++this.#keyWait > KEY_IGNORED_AFTER
    )
      this.#keyIgnored();
    if (key && this.#checkNext) {
      const check = this.#checkNext;
      this.#checkNext = undefined;
      void this.#selfCheck(fixed, check);
    }
    for (const viewer of this.#viewers) {
      if (viewer.paused || !viewer.ready || viewer.own) continue;
      if (viewer.waitingKey) {
        if (!key) continue;
        viewer.waitingKey = false;
      }
      // Konkord: a key frame makes what waits before it useless
      if (key) viewer.queue.length = 0;
      viewer.queue.push({ data, key, at: now });
      // fell behind (slow link or frames held back): start again at a key
      // frame instead of sending a picture that can't be decoded
      if (
        now - viewer.queue[0].at > MAX_QUEUE_MS ||
        viewer.queue.length > MAX_QUEUE
      ) {
        viewer.queue.length = 0;
        viewer.waitingKey = true;
        this.#restarts++;
        viewer.stalled = true;
      }
    }
    // one stand-in frame per real one: each connection encodes it (tiny)
    // and its encoded frame carries the real one
    this.#paintStandIn();
  }

  #paintStandIn() {
    this.#standIn.fillStyle = this.#tick++ % 2 ? "#000" : "#010101";
    this.#standIn.fillRect(0, 0, STAND_IN_WIDTH, STAND_IN_HEIGHT);
    (this.track as CanvasCaptureMediaStreamTrack).requestFrame();
  }

  /**
   * Konkord: a viewer still has real frames waiting (a stand-in frame got
   * lost on its connection): one more stand-in soon carries them, instead
   * of the queue only ever growing (connections without any just drop it)
   */
  #drain() {
    if (this.#draining || this.#closed) return;
    this.#draining = true;
    setTimeout(() => {
      this.#draining = false;
      if (!this.#closed) this.#paintStandIn();
    }, 0);
  }

  /**
   * Konkord: the desktop app's capture on the graphics card hands over the
   * whole screen (2560x1440) whatever size was asked of it, and the encoder
   * then brought every frame to memory at full size to make it smaller there.
   * A whole screen goes through that way, as it always did. A window on a
   * 125% screen or of an odd size (2560x1439, real pixels 3218x1809) doesn't:
   * the encoder refused it ("Encoding error") and every viewer fell to a small
   * copy of their own (480x269). For those the graphics card redraws the frame
   * at the encode size first
   * @returns the frame to encode: a copy at the encode size (the caller
   * closes it), or the frame itself when it goes as it is or the copy failed
   * (as before this existed)
   */
  #shrink(frame: VideoFrame, size: { width: number; height: number }) {
    try {
      const plan = redrawPlan(frame, size, CROP_HONORED, this.onCard);
      if (plan === "as-is") return frame;
      if (plan === "crop") {
        const visible = frame.visibleRect!;
        return new VideoFrame(frame, {
          visibleRect: {
            x: visible.x,
            y: visible.y,
            width: size.width,
            height: size.height,
          },
          displayWidth: size.width,
          displayHeight: size.height,
        });
      }
      // the graphics process started again: a lost canvas draws nothing, and
      // black frames would go out
      if (this.#smallContext?.isContextLost()) this.#small = undefined;
      if (
        !this.#small ||
        this.#small.width !== size.width ||
        this.#small.height !== size.height
      ) {
        this.#small = new OffscreenCanvas(size.width, size.height);
        this.#smallContext =
          this.#small.getContext("2d", { alpha: false }) ?? undefined;
        if (this.#smallContext)
          this.#smallContext.imageSmoothingQuality = "high";
      }
      if (!this.#smallContext || this.#smallContext.isContextLost())
        return frame;
      this.#smallContext.drawImage(frame, 0, 0, size.width, size.height);
      return new VideoFrame(this.#small, {
        timestamp: frame.timestamp,
        duration: frame.duration ?? undefined,
        alpha: "discard",
      });
    } catch {
      return frame;
    }
  }

  /** The capture's newest picture, instead of whatever was kept */
  #keepLast(frame: VideoFrame) {
    this.#still?.close();
    this.#still = undefined;
    this.#last.keep(frame, performance.now());
  }

  #keepStill(frame: VideoFrame) {
    this.#still?.close();
    try {
      this.#still = frame.clone();
    } catch {
      this.#still = undefined;
    }
  }

  /**
   * Konkord: the screen didn't change for a while: the last frame again
   */
  #refreshStill(now: number) {
    if (now - this.#lastInput < STILL_REFRESH_MS - 100) return;
    const last = this.#last.get();
    const still = this.#still ?? last?.picture;
    if (!still) return;
    const since = this.#still ? this.#lastInput : last!.at;
    if (this.#encoder.state !== "configured") return;
    if (this.#encoder.encodeQueueSize > MAX_ENCODE_QUEUE) return;
    // (shown as our own frames: the other encoder's may be shown smaller)
    const shown = this.#still ? undefined : this.#shown;
    const size = encodeSize(shown ?? still, this.#target.height);
    // Konkord: a size #pump had no time for (a window resized twice within
    // RESIZE_EVERY_MS, then still), or a viewer's size changed since: ready for
    // it first, the next round sends the picture. Waiting for a frame that
    // never came, nothing more went out to anyone
    const resized =
      size.width !== this.#size.width || size.height !== this.#size.height;
    if (resized) this.#frameSize = size;
    const inMemory = /^(I420|NV12)/.test(still.format ?? "");
    // (its resolution changed too, while the encoder was busy with another
    // setup: the same, see #pump. In memory it is only the other encoder's
    // bigger one, made smaller on the way in)
    const another =
      !this.#still &&
      !inMemory &&
      realSize(still) !== (this.#realSize ?? realSize(still));
    if (another) this.#forgetFrames();
    if (resized || another) {
      this.#restartEncoder();
      return;
    }
    let again: VideoFrame | undefined;
    let small: VideoFrame | undefined;
    try {
      again = new VideoFrame(still, {
        ...shown,
        timestamp: Math.max(
          still.timestamp + Math.round((now - since) * 1000),
          this.#lastStamp + 1,
        ),
      });
      small = this.#still ? again : this.#shrink(again, size);
      this.#encoder.encode(small, { keyFrame: this.#needKey });
      this.#lastStamp = again.timestamp;
      // (the resolution the encoder now goes by, see #pump)
      if (!this.#still && !inMemory) this.#realSize ??= realSize(still);
      if (this.#needKey) this.#keyFrames++;
      this.#needKey = false;
    } catch {
      // closed or reconfiguring: the next round
    }
    if (small !== again) small?.close();
    again?.close();
  }

  /**
   * Konkord: frames come in but the encoder gives nothing back: restart it
   * once; stuck again soon after, give up (each viewer then gets its own
   * encode, see the error handler)
   */
  #checkStall() {
    if (this.#closed) return;
    if ([...this.#viewers].some((viewer) => viewer.queue.length)) this.#drain();
    if (this.#applying) return;
    const now = performance.now();
    if ([...this.#viewers].some((viewer) => !viewer.paused && !viewer.own))
      this.#refreshStill(now);
    const feeding = [...this.#viewers].some(
      (viewer) => !viewer.paused && !viewer.own,
    );
    if (
      !feeding ||
      now - this.#lastInput > 1000 ||
      now - this.#lastOutput < STALL_MS
    )
      return;
    // the way through memory first: the encoder may be fine
    if (this.#memory) {
      this.#leaveMemory("stuck");
      this.#lastOutput = now;
      return;
    }
    if (now - this.#restartedAt < RESTART_WINDOW_MS) {
      this.close();
      this.#onError(new Error("shared encode stuck"));
      return;
    }
    console.warn("[konkord] shared encode stuck, restarting it");
    this.#restartedAt = now;
    this.#lastOutput = now;
    try {
      this.#encoder.reset();
    } catch {
      // closed meanwhile
    }
    this.#needKey = true;
    this.#size = { width: 0, height: 0 };
    void this.#reconfigure(true).catch((error: unknown) => {
      this.close();
      this.#onError(error);
    });
  }

  /**
   * Konkord: the first key frame of a setup, decoded here: no picture from
   * it and the stream moves to the processor's encoder, or, already there,
   * to each viewer's own copy (the error handler)
   */
  async #selfCheck(
    data: Uint8Array,
    check: { codec: string; hardware: boolean; signature: string },
  ) {
    const pictured = await decodesLocally(check.codec, data);
    // (the encoder changed meanwhile: this answer is about the old one)
    if (
      pictured !== false ||
      this.#closed ||
      check.signature !== this.#signature
    )
      return;
    this.#fallBack(
      new Error(
        `shared encode made no picture (${check.hardware ? "graphics card" : "processor"})`,
      ),
    );
  }

  /**
   * Konkord: key frames asked and not given (some drivers): a restart gives
   * one (the first frame after a setup always is); again, the processor's
   */
  #keyIgnored() {
    this.#keyWait = undefined;
    if (++this.#keysIgnored >= 2) {
      this.#fallBack(new Error("shared encode ignores key frame requests"));
      return;
    }
    console.warn(
      "[konkord] shared encode ignored a key frame request, restarting it",
    );
    this.#restartedForKey = true;
    this.#restartEncoder();
  }

  /** Konkord: the processor's encoder next; already on it, give up */
  #fallBack(error: Error) {
    if (this.#closed) return;
    // Konkord: High first gives way to Baseline on the same encoder
    if (!highFailed && HIGH_CODECS.includes(this.#codec)) {
      console.warn(`[konkord] ${error.message}: H.264 Baseline from now on`);
      highFailed = true;
      this.#keysIgnored = 0;
      this.#restartEncoder();
      return;
    }
    if (this.#noHardware || !this.#encoderConfig.includes("prefer-hardware")) {
      this.close();
      this.#onError(error);
      return;
    }
    console.warn(
      `[konkord] ${error.message}: the processor encodes from now on`,
    );
    this.#noHardware = true;
    this.#keysIgnored = 0;
    this.#restartEncoder();
  }

  #restartEncoder() {
    if (this.#closed) return;
    // a setup on its way: right after it
    if (this.#applying) {
      setTimeout(() => this.#restartEncoder(), 200);
      return;
    }
    try {
      this.#encoder.reset();
    } catch {
      // closed meanwhile
    }
    this.#started.clear();
    this.#needKey = true;
    this.#size = { width: 0, height: 0 };
    void this.#reconfigure(true).catch((error: unknown) => {
      this.close();
      this.#onError(error);
    });
  }

  /** The frames so far are of another picture: none is sent again */
  #forgetFrames() {
    this.#realSize = undefined;
    this.#still?.close();
    this.#still = undefined;
    this.#memory?.forget();
    this.#lastStamp = -Infinity;
  }

  /**
   * A key frame for everyone soon (a viewer joined, resumed or lost
   * pictures)
   */
  requestKeyFrame() {
    const now = performance.now();
    const wait = this.#lastKeyAsk + KEY_FRAME_MIN_MS - now;
    // asked again too soon: one later, so nobody waits for good
    if (wait > 0) {
      this.#keyTimer ??= setTimeout(() => {
        this.#keyTimer = undefined;
        this.requestKeyFrame();
      }, wait);
      return;
    }
    this.#lastKeyAsk = now;
    this.#needKey = true;
  }

  /**
   * Our screen share got new pictures (another screen or window)
   */
  setSource(source: MediaStreamTrack) {
    if (this.#closed) return;
    void this.#reader.cancel().catch(() => {});
    this.#scaled.stop();
    this.#scaled = captureOf(source).clone();
    this.#last.letGo();
    this.#last = new LastPicture(captureOf(source));
    this.#shown = undefined;
    // (the encoder starts clean, as for another resolution: a still screen
    // gives one frame, and it can't be the one dropped for the restart)
    this.#forgetFrames();
    if (this.#encoder.state === "configured") this.#encoder.reset();
    this.#started.clear();
    this.#size = { width: 0, height: 0 };
    this.#reader = framesOf(this.#scaled);
    this.#frameSize = undefined;
    this.#needKey = true;
    void this.#reconfigure(true)
      .then(() => this.#pump())
      .catch((error: unknown) => {
        this.close();
        this.#onError(error);
      });
  }

  /** What it was doing, for the log when it fails */
  describe() {
    return `${this.#size.width}x${this.#size.height}, frames ${this.#lastFrame}, ${this.#encoderConfig}`;
  }

  /**
   * Konkord: the card's encoder made no picture or ignored key frame
   * requests here. The next encoder of this stream is told (it starts when
   * the next viewer comes, or after the browser took this one back):
   * starting on the card again left that viewer seconds without a picture,
   * every time
   */
  /** Konkord: of the table's bitrate, what this encoder's codec needs (High 0.8) */
  get bitrateShare() {
    return HIGH_CODECS.includes(this.#codec) ? HIGH_SHARE : 1;
  }

  get noHardware() {
    return this.#noHardware;
  }

  /** Konkord: the height it encodes at now (before the first frame: the one asked) */
  get height() {
    return this.#size.height || this.#target.height;
  }

  /** Konkord: encoding on the graphics card now (a second encode costs little) */
  get onCard() {
    return !this.#noHardware && this.#encoderConfig.includes("prefer-hardware");
  }

  /**
   * Send through this connection's sender (made on a connection created
   * with encodedInsertableStreams); returns the controls for this viewer
   */
  attach(target: RTCRtpSender | SenderPort) {
    const port = target instanceof SenderPort ? target : new SenderPort(target);
    const viewer: Viewer = {
      ready: false,
      queue: [],
      paused: false,
      waitingKey: true,
      removed: false,
      own: false,
      stalled: false,
      ownStarted: false,
    };
    this.#viewers.add(viewer);

    let first = true;
    const handle: NonNullable<SenderPort["handle"]> = (frame, controller) => {
      if (viewer.removed) return;
      // Konkord: its own copy (slow link), sent as the connection
      // encoded it, from its first key frame (stand-ins already on
      // their way are dropped)
      if (viewer.own) {
        if (!viewer.ownStarted) {
          const width = frame.getMetadata?.().width ?? 0;
          if (frame.type !== "key" || width <= STAND_IN_WIDTH) return;
          viewer.ownStarted = true;
        }
        return controller.enqueue(frame);
      }
      // the first frame through: the connection sends now, start it
      // at a key frame
      if (first) {
        first = false;
        viewer.ready = true;
        viewer.waitingKey = true;
        viewer.queue.length = 0;
        this.requestKeyFrame();
      } else if (frame.type === "key" || viewer.stalled) {
        // Konkord: a stand-in key frame later: the viewer lost
        // pictures and asked for one; the real one starts its queue
        // again when it comes (nothing waiting is thrown away now).
        // Or its connection sends again after falling behind
        viewer.stalled = false;
        this.requestKeyFrame();
      }
      const next = viewer.queue.shift();
      if (!next) return;
      frame.data = next.data;
      controller.enqueue(frame);
      if (viewer.queue.length) this.#drain();
    };
    port.handle = handle;

    return {
      port,
      setPaused: (paused: boolean) => {
        if (viewer.paused === paused) return;
        viewer.paused = paused;
        viewer.queue.length = 0;
        if (!paused && !viewer.own) {
          viewer.waitingKey = true;
          this.requestKeyFrame();
        }
      },
      /**
       * Konkord: its connection encodes its own copy (true) or carries the
       * shared one again (false)
       */
      setOwn: (own: boolean, started = false) => {
        if (viewer.own === own) return;
        viewer.own = own;
        // Konkord: started: an own copy moved here from the other encode,
        // already sending (no new key frame will come to start it)
        viewer.ownStarted = own && started;
        viewer.stalled = false;
        viewer.queue.length = 0;
        if (!own) {
          viewer.waitingKey = true;
          this.requestKeyFrame();
        }
      },
      detach: () => {
        viewer.removed = true;
        viewer.queue.length = 0;
        this.#viewers.delete(viewer);
        if (port.handle === handle) port.handle = undefined;
      },
    };
  }

  get viewers() {
    return this.#viewers.size;
  }

  /**
   * What the encoder made since the last call
   */
  stats(): SharedStats {
    const now = performance.now();
    const seconds = (now - this.#statsAt) / 1000 || 1;
    const wait = this.#memory?.takeWait();
    const result = {
      width: this.#size.width,
      height: this.#size.height,
      fps: Math.round(this.#encodedFrames / seconds),
      bitrate: Math.round((this.#encodedBytes * 8) / seconds),
      // (through memory with frames still lost: the card's wait counts, it is
      // what holds the stream back)
      encodeMs:
        (this.#encodedFrames ? this.#encodeTime / this.#encodedFrames : 0) +
        (this.#lineDropped > this.#capturedFrames * 0.2 ? (wait ?? 0) : 0),
      dropped: this.#dropped + this.#lineDropped,
      keyFrames: this.#keyFrames,
      restarts: this.#restarts,
      hardware: this.#encoderConfig.includes("prefer-hardware"),
      captureGap: this.#captureGap,
      outputGap: this.#outputGap,
      captureFps: Math.round(this.#capturedFrames / seconds),
      targetFps: this.#target.fps,
      frames: this.#lastFrame + (this.#memory ? " memory" : ""),
    };
    this.#watchNoRate(result.bitrate, this.#encodedFrames, this.#dropped);
    this.#watchBusy(result, wait);
    this.#statsAt = now;
    this.#encodedFrames = 0;
    this.#encodedBytes = 0;
    this.#encodeTime = 0;
    this.#captureGap = 0;
    this.#capturedFrames = 0;
    this.#outputGap = 0;
    this.#dropped = 0;
    this.#lineDropped = 0;
    this.#keyFrames = 0;
    this.#restarts = 0;
    return result;
  }

  /**
   * Konkord: a card taken without the frame rate is watched. Dropping frames
   * reading after reading: more than it can do (an old one at 1440p60), the
   * frame rate is told again (the processor, as before). Sending far more
   * than asked: it counts 30 FPS without being told (NVIDIA follows the
   * frames' times; others weren't measured), the bitrate it gets is scaled.
   */
  #watchNoRate(bitrate: number, encoded: number, dropped: number) {
    if (!this.#noRate || this.#applying || this.#closed) return;
    const offered = encoded + dropped;
    this.#noRateBehind =
      offered > 10 && dropped / offered > NO_RATE_DROPPED
        ? this.#noRateBehind + 1
        : 0;
    if (this.#noRateBehind >= NO_RATE_BEHIND_READINGS) {
      console.warn(
        "[konkord] shared encode: the card can't keep up, frame rate told again",
      );
      this.#noRateOff = true;
      this.#noRateBehind = 0;
      this.#restartEncoder();
      return;
    }
    const fps = this.#applied.fps;
    const wanted = this.#wantedBitrate;
    // (at 50 FPS counting 30 sends 1.67 times the bitrate, 2 times at 60)
    this.#noRateOver =
      !this.#countsThirty && fps > 35 && wanted > 0 && bitrate > wanted * 1.5
        ? this.#noRateOver + 1
        : 0;
    if (this.#noRateOver >= 2) {
      this.#noRateOver = 0;
      this.#countsThirty = true;
      void this.#reconfigure(false).catch((error: unknown) => {
        this.close();
        this.#onError(error);
      });
    }
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#keyTimer);
    clearInterval(this.#watchdog);
    this.#still?.close();
    this.#still = undefined;
    this.#last.letGo();
    this.#small = undefined;
    this.#smallContext = undefined;
    this.#memory?.close();
    for (const viewer of this.#viewers) {
      viewer.removed = true;
      viewer.queue.length = 0;
    }
    this.#viewers.clear();
    void this.#reader.cancel().catch(() => {});
    this.#scaled.stop();
    this.track.stop();
    if (this.#encoder.state !== "closed") this.#encoder.close();
  }
}
