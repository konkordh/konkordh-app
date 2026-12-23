/**
 * Konkord: screen share in the Android app. The phone's WebView has no getDisplayMedia, so
 * the native plugin KonkordScreen captures the screen with the phone's hardware H.264
 * encoder and sends the encoded frames over a local WebSocket (127.0.0.1, random token).
 * Here a VideoDecoder (WebCodecs) turns them back into frames, written into a
 * MediaStreamTrackGenerator (or drawn on a canvas + captureStream where it doesn't exist).
 * The result is a MediaStream, which is what the live code expects from getDisplayMedia.
 *
 * Messages (binary, first byte = type), written by ScreenCaptureService.java:
 *  1 JSON config {t:"video", codec, width, height} (again after a rotation)
 *  2 video [2][flags, 1 = key][timestamp us, 8 bytes BE][Annex B; keyframes carry SPS+PPS]
 *  3 audio [3][timestamp us, 8 bytes BE][PCM s16le, 48 kHz, stereo]
 * The page sends the text "key" to get a keyframe now (decoder error, fell behind).
 */
import { hasAndroidScreenPlugin } from "../common/lib/browserSupport";

type ScreenPlugin = {
  start(o: {
    width: number;
    height: number;
    fps: number;
    audio: boolean;
  }): Promise<{
    port: number;
    token: string;
    width: number;
    height: number;
    audio?: boolean;
  }>;
  stop(): Promise<void>;
  addListener(
    ev: "stopped",
    cb: () => void,
  ): Promise<{ remove(): Promise<void> }> | { remove(): Promise<void> };
};

/** Chromium's own, typed for the page */
type Generator<T> = MediaStreamTrack & { writable: WritableStream<T> };
type Chromium = {
  MediaStreamTrackGenerator?: {
    new (init: { kind: "video" }): Generator<VideoFrame>;
    new (init: { kind: "audio" }): Generator<AudioData>;
  };
};

/** PCM from AudioCapture.java */
const AUDIO_RATE = 48000;
const AUDIO_CHANNELS = 2;
/** Decoder queue past this = the page is behind: drop until the next keyframe */
const MAX_QUEUE = 4;

function plugin(): ScreenPlugin | undefined {
  return (
    globalThis as { Capacitor?: { Plugins?: { KonkordScreen?: ScreenPlugin } } }
  ).Capacitor?.Plugins?.KonkordScreen;
}

function generator() {
  return (globalThis as unknown as Chromium).MediaStreamTrackGenerator;
}

/** Where decoded frames go: a generator track, or a canvas captured as a stream */
function videoSink(fps: number) {
  const Gen = generator();
  if (Gen) {
    const track = new Gen({ kind: "video" });
    const writer = track.writable.getWriter();
    return {
      track: track as MediaStreamTrack,
      write(frame: VideoFrame) {
        // the consumer is behind: skip this frame
        if (writer.desiredSize !== null && writer.desiredSize <= 0) {
          frame.close();
          return;
        }
        // (a refused frame is still ours: free it, or the video memory leaks)
        writer.write(frame).catch(() => frame.close());
      },
      resize() {},
      close() {
        writer.close().catch(() => {});
      },
    };
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const [track] = canvas.captureStream(fps).getVideoTracks();
  return {
    track,
    write(frame: VideoFrame) {
      ctx?.drawImage(frame, 0, 0, canvas.width, canvas.height);
      frame.close();
    },
    resize(w: number, h: number) {
      canvas.width = w;
      canvas.height = h;
    },
    close() {},
  };
}

/** Where the PCM goes: an audio generator, or Web Audio scheduling into a stream */
function audioSink() {
  const Gen = generator();
  if (Gen && typeof AudioData !== "undefined") {
    const track = new Gen({ kind: "audio" });
    const writer = track.writable.getWriter();
    return {
      track: track as MediaStreamTrack,
      write(pcm: Int16Array<ArrayBuffer>, timestamp: number) {
        writer
          .write(
            new AudioData({
              format: "s16",
              sampleRate: AUDIO_RATE,
              numberOfChannels: AUDIO_CHANNELS,
              numberOfFrames: pcm.length / AUDIO_CHANNELS,
              timestamp,
              data: pcm,
            }),
          )
          .catch(() => {});
      },
      close() {
        writer.close().catch(() => {});
      },
    };
  }
  const ac = new AudioContext({ sampleRate: AUDIO_RATE });
  void ac.resume().catch(() => {});
  const dest = ac.createMediaStreamDestination();
  let at = 0;
  return {
    track: dest.stream.getAudioTracks()[0],
    write(pcm: Int16Array<ArrayBuffer>) {
      const frames = pcm.length / AUDIO_CHANNELS;
      const buf = ac.createBuffer(AUDIO_CHANNELS, frames, AUDIO_RATE);
      for (let c = 0; c < AUDIO_CHANNELS; c++) {
        const ch = buf.getChannelData(c);
        for (let i = 0; i < frames; i++) {
          ch[i] = pcm[i * AUDIO_CHANNELS + c] / 32768;
        }
      }
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.connect(dest);
      // ~60 ms of cushion; start over if it ran dry or piled up
      const now = ac.currentTime;
      if (at < now + 0.01 || at > now + 0.3) at = now + 0.06;
      src.start(at);
      at += buf.duration;
    },
    close() {
      void ac.close().catch(() => {});
    },
  };
}

/** 8-byte big-endian microseconds */
function readTimestamp(v: DataView, at: number) {
  return v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);
}

/**
 * Starts the capture and returns a MediaStream (video, plus the other apps' sound when
 * audio is asked and Android 10+ allows it). Rejects with a DOMException
 * "NotAllowedError" when the user refuses (same as the browser picker), so
 * isCancelledCapture / mediaError keep working.
 */
export async function getAndroidScreenStream(
  opts: { width?: number; height?: number; fps?: number; audio?: boolean } = {},
): Promise<MediaStream> {
  const p = plugin();
  if (!p || !hasAndroidScreenPlugin() || typeof VideoDecoder === "undefined") {
    throw new DOMException("Screen capture not supported", "NotSupportedError");
  }
  const fps = opts.fps ?? 30;
  let info;
  try {
    info = await p.start({
      width: opts.width ?? 1280,
      height: opts.height ?? 720,
      fps,
      audio: !!opts.audio,
    });
  } catch (e) {
    const reason = String((e as { message?: string })?.message ?? e);
    throw new DOMException(
      reason,
      reason === "denied" ? "NotAllowedError" : "AbortError",
    );
  }

  const video = videoSink(fps);
  video.resize(info.width, info.height);
  const sound = info.audio ? audioSink() : undefined;
  const stream = new MediaStream(
    sound ? [video.track, sound.track] : [video.track],
  );

  const ws = new WebSocket(`ws://127.0.0.1:${info.port}/${info.token}`);
  ws.binaryType = "arraybuffer";
  let ended = false;
  let decoder: VideoDecoder | undefined;
  let config: VideoDecoderConfig | undefined;
  let waitKey = true;
  /** decoder errors since the last decoded frame: past a few, give up */
  let errors = 0;

  const askKey = () => {
    if (ws.readyState === WebSocket.OPEN) ws.send("key");
  };

  const finish = (stopNative: boolean) => {
    if (ended) return;
    ended = true;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    try {
      if (decoder && decoder.state !== "closed") decoder.close();
    } catch {
      /* already closed */
    }
    void Promise.resolve(sub).then((s) => s?.remove?.());
    if (stopNative) void p.stop().catch(() => {});
    video.close();
    sound?.close();
    // the live code watches "ended" to close the stream
    for (const t of [video.track, sound?.track]) {
      if (t && t.readyState !== "ended") {
        if (t === video.track) origStop();
        else t.stop();
        t.dispatchEvent(new Event("ended"));
      }
    }
  };

  /** A decoder ready for this config; a new one after an error (an errored one is closed) */
  const configure = () => {
    if (!config) return;
    if (!decoder || decoder.state === "closed") {
      decoder = new VideoDecoder({
        output: (frame) => {
          // frames still coming out after the stop: free them
          if (ended) return frame.close();
          errors = 0;
          video.write(frame);
        },
        error: () => {
          waitKey = true;
          if (++errors > 5) finish(true);
          else askKey();
        },
      });
    }
    try {
      decoder.configure(config);
    } catch {
      finish(true);
      return;
    }
    waitKey = true;
    askKey();
  };

  ws.onmessage = (ev) => {
    if (ended || !(ev.data instanceof ArrayBuffer)) return;
    const buf = ev.data;
    const v = new DataView(buf);
    const type = v.getUint8(0);
    if (type === 1) {
      const cfg = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 1)));
      if (cfg.t !== "video") return;
      config = { codec: cfg.codec, optimizeForLatency: true };
      video.resize(cfg.width, cfg.height);
      configure();
    } else if (type === 2) {
      if (!config) return;
      if (!decoder || decoder.state === "closed") configure();
      if (!decoder || decoder.state !== "configured") return;
      const key = (v.getUint8(1) & 1) === 1;
      if (waitKey && !key) return;
      if (decoder.decodeQueueSize > MAX_QUEUE) {
        waitKey = true;
        askKey();
        return;
      }
      waitKey = false;
      decoder.decode(
        new EncodedVideoChunk({
          type: key ? "key" : "delta",
          timestamp: readTimestamp(v, 2),
          data: new Uint8Array(buf, 10),
        }),
      );
    } else if (type === 3 && sound) {
      sound.write(new Int16Array(buf.slice(9)), readTimestamp(v, 1));
    }
  };
  ws.onclose = () => finish(true);
  ws.onerror = () => finish(true);

  const sub = p.addListener("stopped", () => finish(false));

  // track.stop() called by the live code (stop sharing) also ends the native capture
  const origStop = video.track.stop.bind(video.track);
  video.track.stop = () => {
    origStop();
    finish(true);
  };

  return stream;
}

/**
 * Konkord: the stream sizes the phone offers: 720p and 1080p, at 30 FPS (the
 * capture never goes past 30, ScreenCaptureService.java; 1440p and 60 FPS only
 * cost the phone's battery and data)
 */
export const PHONE_STREAM_HEIGHTS = [720, 1080] as const;

/** The height picked for the next capture (the live code's quality, see state.tsx) */
let nextHeight = 720;
export function setAndroidScreenHeight(height: number) {
  nextHeight = height >= 1080 ? 1080 : 720;
}
/** The height of the capture running (or the next one) */
export function androidScreenHeight() {
  return nextHeight;
}

/**
 * Makes navigator.mediaDevices.getDisplayMedia exist in the Android app, so the live code
 * (LiveKit setScreenShareEnabled, state.tsx) works unchanged. Call once at startup, BEFORE
 * the wrapper in rtc/index.ts reads navigator.mediaDevices.getDisplayMedia.
 */
export function installAndroidScreen() {
  if (!hasAndroidScreenPlugin()) return;
  // a page that just loaded has no capture: one still running belonged to the page
  // before it (reloaded while sharing), and sharing again would be refused
  void plugin()?.stop().catch(() => {});
  const md = navigator.mediaDevices;
  if (!md || typeof md.getDisplayMedia === "function") return;
  md.getDisplayMedia = (opts?: DisplayMediaStreamOptions) =>
    // The size is the one picked (setAndroidScreenHeight), at 30 FPS; only
    // "with sound or not" is taken from the caller
    getAndroidScreenStream({
      audio: !!opts?.audio,
      width: Math.round((nextHeight * 16) / 9),
      height: nextHeight,
    });
}
