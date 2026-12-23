import { AudioProcessorOptions, Track, TrackProcessor } from "livekit-client";
import { RNNoiseNode } from "livekit-rnnoise-processor";
import { createEffect, createRoot, createSignal, on } from "solid-js";

import { CONFIGURATION } from "@revolt/common";
import { Voice } from "@revolt/state/stores/Voice";

import { watchAudioClock } from "./audioClock";
import { keepContext } from "./backgroundKeeper";
import { createDpdfnetNode } from "./dpdfnet/node";
import { connectInputVolume } from "./volumeBoost";

/**
 * Machine learning noise suppression engines
 *
 * Konkord: DPDFNet2 (max quality) and RNNoise (light). DeepFilterNet3 was
 * dropped: in our tests (VoiceBank+DEMAND and gaming noise, DNSMOS P.835) its
 * WASM build scored below RNNoise and even lowered clean speech, while costing
 * twice the CPU. DPDFNet2: OVRL 3.17 vs RNNoise 2.97, DF3 2.75, noisy 2.32.
 */
type Engine = "enhanced" | "dpdfnet";

/**
 * Konkord: RNNoise and DPDFNet2 run natively at 48 kHz, so we process at that
 * rate and let the browser do the (high quality) device resampling.
 */

const SAMPLE_RATE = 48000;

/**
 * How long a (re)started track waits for its engine before audio is passed through unprocessed
 */
const ENGINE_WAIT_MS = 1500;
/** AI max unused this long (another level picked) is let go, see dpdfnetIdle */
const DPDFNET_IDLE_MS = 30_000;

/**
 * Don't retry loading DPDFNet2 for this long after a failure (or being too
 * slow); doubled for each failure in a row, up to DPDFNET_RETRY_MAX_MS
 */
const DPDFNET_RETRY_MS = 60_000;
const DPDFNET_RETRY_MAX_MS = 10 * 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Konkord: noise gate (what Discord calls input sensitivity, set automatically).
 * It follows the noise floor of the already suppressed signal and closes the
 * mic a moment after speech stops, so the leftover hiss between words (raised
 * by automatic gain control) doesn't come through. Opens in 3 ms, holds for
 * 250 ms, fades out over 120 ms.
 *
 * It also evens out how loud the voice is: the browser's automatic
 * gain hears the noise along with the voice, so after a loud noise a soft
 * voice stayed 20 dB down for 10 s and friends couldn't hear it. So the
 * browser's is never asked for, and this one listens after the suppression.
 * How loud the voice's peaks are is followed up at once and down slowly
 * (faster once something loud is gone), and the gain takes them to
 * LEVEL_TARGET. The microphone before the suppression (second input, when
 * there is one) says when nearly all of it is being taken out: what's left
 * then isn't a voice, and isn't made louder. Without suppression the gate
 * stays open and only this part works.
 */
const NOISE_GATE_PROCESSOR = "konkord-noise-gate";
export const NOISE_GATE_CODE = `
// dBFS of the voice's peaks (30 ms): where they are taken, and what a voice
// not heard yet is taken for
const LEVEL_TARGET = -23;
const LEVEL_START = -35;
// quieter than this isn't a voice (what's left of the noise)
const LEVEL_FROM = -62;
// a voice comes and goes: this much (dB) over the quietest of the last second
const LEVEL_OVER = 10;
// dB: at most this much down and up, and how fast a voice gone quiet is followed
const LEVEL_MIN = -9;
const LEVEL_MAX = 27;
const LEVEL_FALL = 2;
// the voice's peaks this far under (dB) for this long (s): what was loud is
// gone, followed faster; and at once at the start and after a loud noise, for
// the first LEVEL_FAST_S of voice
const LEVEL_AWAY = 8;
const LEVEL_AWAY_S = 0.5;
const LEVEL_AWAY_FALL = 14;
const LEVEL_FAST_S = 3;
const LEVEL_FAST_FALL = 40;
// what comes out this far under the microphone (dB) isn't the voice; further
// and for this long (s), in a room this loud (dBFS): only noise, not raised
const NOT_VOICE = 10;
const ONLY_NOISE = 15;
const ONLY_NOISE_S = 0.3;
const LOUD_ROOM = -45;
class KonkordNoiseGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.floor = -60;
    this.gain = 0;
    this.open = false;
    this.hold = 0;
    this.enabled = true;
    this.leveling = false;
    this.sound = 0;
    this.voice = LEVEL_START;
    this.level = 1;
    this.raw = 0;
    this.away = 0;
    this.noise = 0;
    this.removed = 0;
    this.fast = LEVEL_FAST_S;
    this.lows = [0, 0];
    this.lowFor = 0;
    this.silent = true;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === "enabled") this.enabled = !!e.data.value;
      if (e.data && e.data.type === "leveling") this.leveling = !!e.data.value;
    };
  }
  /** the gain that evens out the voice, a block on */
  nextLevel(sound, raw, quantum) {
    // muted (exact silence) says nothing about the room; what comes after is
    // measured from scratch, else its hiss would look like a voice starting
    if ((raw || sound) < 1e-10) {
      this.silent = true;
      return this.level;
    }
    if (this.silent) {
      this.silent = false;
      this.sound = sound;
      this.raw = raw;
      this.lows = [0, 0];
      this.lowFor = 0;
    }
    this.sound += (sound - this.sound) * Math.min(1, quantum / 0.03);
    this.raw += (raw - this.raw) * Math.min(1, quantum / 0.03);
    const db = 10 * Math.log10(this.sound + 1e-12);
    const mic = 10 * Math.log10(this.raw + 1e-12);
    this.lows[1] = Math.min(this.lows[1], db);
    this.lowFor += quantum;
    if (this.lowFor > 1) {
      this.lows = [this.lows[1], db];
      this.lowFor = 0;
    }
    if (
      this.open &&
      db > LEVEL_FROM &&
      db > mic - NOT_VOICE &&
      db > Math.min(this.lows[0], this.lows[1]) + LEVEL_OVER
    ) {
      this.away = db > this.voice - LEVEL_AWAY ? 0 : this.away + quantum;
      this.fast -= quantum;
      // (a bang, or someone loud starting: once gone, back fast)
      if (db > this.voice + 6) this.fast = LEVEL_FAST_S;
      if (db > this.voice)
        // (a word much louder than the last: at once, before it is cut)
        this.voice +=
          (db - this.voice) *
          Math.min(1, quantum / (db > this.voice + 6 ? 0.01 : 0.1));
      else
        this.voice -=
          (this.away <= LEVEL_AWAY_S
            ? LEVEL_FALL
            : this.fast > 0
              ? LEVEL_FAST_FALL
              : LEVEL_AWAY_FALL) * quantum;
    }
    this.noise =
      mic > LOUD_ROOM && db < mic - ONLY_NOISE ? this.noise + quantum : 0;
    // (for longer than the suppressor's delay, ~70 ms: not a word starting)
    this.removed =
      mic > LOUD_ROOM && db < mic - NOT_VOICE ? this.removed + quantum : 0;
    if (this.removed > 0.15) this.fast = LEVEL_FAST_S;
    let gain = this.leveling
      ? Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, LEVEL_TARGET - this.voice))
      : 0;
    if (this.noise > ONLY_NOISE_S) gain = Math.min(0, gain);
    const wanted = Math.pow(10, gain / 20);
    return this.level + (wanted - this.level) * Math.min(1, quantum / 0.02);
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input[0] || !output) return true;
    const ch = input[0];
    let sum = 0;
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    const mic = inputs[1] && inputs[1][0];
    let raw = 0;
    if (mic) for (let i = 0; i < mic.length; i++) raw += mic[i] * mic[i];
    // (a number gone wrong would stay in what is remembered: left out)
    if (!Number.isFinite(sum + raw)) return true;
    const db = 10 * Math.log10(sum / ch.length + 1e-12);
    // the floor drops to quiet moments fast and rises very slowly (~1 min),
    // so long speech doesn't become the new floor. Exact silence (the AI
    // model resting) says nothing about the room's noise: skipped.
    if (sum > 0)
      this.floor += (db - this.floor) * (db < this.floor ? 0.05 : 0.00005);
    const openAt = Math.max(this.floor + 12, -72);
    const quantum = ch.length / sampleRate;
    if (db > openAt) {
      this.open = true;
      this.hold = 0.25;
    } else if (this.open && db < openAt - 4) {
      this.hold -= quantum;
      if (this.hold <= 0) this.open = false;
    }
    const target = !this.enabled || this.open ? 1 : 0;
    const from = this.level;
    this.level = this.nextLevel(sum / ch.length, raw / ch.length, quantum);
    const start = this.gain;
    this.gain = target > start
      ? Math.min(1, start + quantum / 0.003)
      : Math.max(0, start - quantum / 0.12);
    for (let c = 0; c < output.length; c++) {
      const src = input[c] || ch;
      const dst = output[c];
      for (let i = 0; i < dst.length; i++) {
        const part = i / dst.length;
        dst[i] =
          src[i] *
          (start + (this.gain - start) * part) *
          (from + (this.level - from) * part);
      }
    }
    return true;
  }
}
registerProcessor("konkord-noise-gate", KonkordNoiseGate);
`;

const noiseGateModules = new WeakMap<BaseAudioContext, Promise<void>>();

async function createNoiseGate(context: AudioContext) {
  let module = noiseGateModules.get(context);
  if (!module) {
    const url = URL.createObjectURL(
      new Blob([NOISE_GATE_CODE], { type: "application/javascript" }),
    );
    module = context.audioWorklet
      .addModule(url)
      .finally(() => URL.revokeObjectURL(url));
    noiseGateModules.set(context, module);
  }
  await module;
  // (the suppressed voice, and the microphone before that)
  return new AudioWorkletNode(context, NOISE_GATE_PROCESSOR, {
    numberOfInputs: 2,
    // (one voice: a microphone heard only on the right side is in it too)
    channelCount: 1,
    channelCountMode: "explicit",
    outputChannelCount: [1],
  });
}

let dpdfnetFailedAt = 0;
let dpdfnetFailures = 0;

/** DPDFNet2 failed on this computer: RNNoise for a while */
export function dpdfnetFailed() {
  dpdfnetFailedAt = Date.now();
  dpdfnetFailures++;
}

/** how long until DPDFNet2 may be tried again (0: now) */
export function dpdfnetWait() {
  if (!dpdfnetFailures) return 0;
  const pause = Math.min(
    DPDFNET_RETRY_MS * 2 ** (dpdfnetFailures - 1),
    DPDFNET_RETRY_MAX_MS,
  );
  return Math.max(0, dpdfnetFailedAt + pause - Date.now());
}

function dpdfnetUnavailable() {
  return dpdfnetWait() > 0;
}

/** (tests) */
export function resetDpdfnetFailures() {
  dpdfnetFailedAt = 0;
  dpdfnetFailures = 0;
}

export { activeNoiseEngine };

/**
 * Konkord: the engine actually running on the microphone (DPDFNet2 may still be
 * loading, or have handed over to RNNoise on a slow computer), for the UI
 */
const [activeNoiseEngine, setActiveNoiseEngine] = createSignal<{
  engine?: Engine;
  loadingDpdfnet: boolean;
  /** Konkord: the level picked couldn't load here, the voice goes out as is */
  failed?: boolean;
}>({ loadingDpdfnet: false });

export class VoiceProcessor implements TrackProcessor<
  Track.Kind.Audio,
  AudioProcessorOptions
> {
  readonly name = "stoat-voice-processor";
  processedTrack?: MediaStreamTrack;

  /**
   * Konkord: which track to send now: the processed one, or the microphone
   * untouched while the processing lags behind real time (audioClock.ts).
   * Set by whoever owns the sender.
   */
  onSend?: (track: MediaStreamTrack) => void;
  /** Konkord: the microphone as captured (muting disables this one) */
  private inputTrack?: MediaStreamTrack;
  private stopClockWatch?: () => void;

  private settings: Voice;

  /**
   * Konkord: the processor owns its audio context so it can run at 48 kHz,
   * a new one is created for every (re)started track
   */
  private audioContext?: AudioContext;
  private generation = 0;

  private sourceNode?: MediaStreamAudioSourceNode;
  private highpassNode?: BiquadFilterNode;
  private compressorNode?: DynamicsCompressorNode;
  /** Konkord: closes the mic between words, after noise suppression */
  private gateNode?: AudioWorkletNode;
  private gainNode?: GainNode;
  /** Konkord: sets the volume, over 100% through a rounded ceiling */
  private setInputVolume?: (value: number) => void;
  private destinationNode?: MediaStreamAudioDestinationNode;

  /**
   * Engine nodes are created at most once per audio context and kept around,
   * so switching modes only re-routes the graph (instant toggle, no track restart)
   */
  private engineNodes: Partial<Record<Engine, AudioNode>> = {};
  /** Konkord: cleanup for engines with more than a node (DPDFNet2's worker) */
  private engineDisposers: (() => void)[] = [];
  private loadingEngines = new Set<Engine>();
  private failedEngines = new Set<Engine>();
  private retryTimer?: ReturnType<typeof setTimeout>;
  /**
   * Konkord: AI max set aside for another level lets go of
   * its worker and model after a while, instead of keeping them till hangup
   */
  private dpdfnetIdle?: ReturnType<typeof setTimeout>;
  private dpdfnetDispose?: () => void;
  private forgetContext?: () => void;
  private pendingLoad?: Promise<void>;

  private disposeSolidjsContext: () => void = () => {};

  /**
   * Konkord: whether this one tells the UI which engine runs (the call's
   * does; the microphone test's, running beside it, doesn't)
   */
  private reports: boolean;

  constructor(voiceSettings: Voice, options?: { reports?: boolean }) {
    this.settings = voiceSettings;
    this.reports = options?.reports ?? true;

    // Create a solid root to track changes to the settings
    createRoot((dispose) => {
      // On input volume setting change, set the gain
      createEffect(() => {
        this.setGain(this.getSettings().inputVolume);
      });

      // On noise suppression setting change, re-route the graph
      // (Konkord: and on the gate's and the automatic gain's)
      createEffect(
        on(
          () => [
            this.getSettings().noiseSupression,
            this.getSettings().noiseGate,
            this.getSettings().autoGainControl,
          ],
          () => this.route(),
          { defer: true },
        ),
      );

      // This is needed to destroy the solid context on unload
      this.disposeSolidjsContext = dispose;
    });
  }

  private getSettings(): Voice {
    return this.settings;
  }

  private setGain(newGain: number) {
    // Konkord: (see connectInputVolume)
    this.setInputVolume?.(newGain);
  }

  async init(opts: AudioProcessorOptions): Promise<void> {
    return this.build(opts.track);
  }

  async restart(opts: AudioProcessorOptions): Promise<void> {
    return this.build(opts.track);
  }

  async destroy(): Promise<void> {
    // Destroy the solid context on processor destruction
    this.disposeSolidjsContext();
    this.generation++;
    return this.teardown();
  }

  /**
   * Resolve which engine should run for the current settings, if any
   */
  private wantedEngine(): Engine | undefined {
    const mode = this.getSettings().noiseSupression;
    // Konkord: "deepfilter" (DeepFilterNet3) settings run DPDFNet2 now
    const engine: Engine | undefined =
      mode === "enhanced"
        ? "enhanced"
        : mode === "dpdfnet" || mode === "deepfilter"
          ? "dpdfnet"
          : undefined;
    if (!engine) return;

    // DPDFNet2 needs a 48 kHz context and a computer that keeps up with it,
    // otherwise fall back to RNNoise (which resamples)
    if (
      engine === "dpdfnet" &&
      (dpdfnetUnavailable() || this.audioContext?.sampleRate !== SAMPLE_RATE)
    ) {
      // Konkord: a failure used to keep DPDFNet2
      // off for the rest of the call (until the next device change), and a
      // device switch is when it most often fails (two contexts at once).
      // The pause ends: DPDFNet2 is tried again then
      this.retryDpdfnetLater();
      return this.failedEngines.has("enhanced") ? undefined : "enhanced";
    }

    return this.failedEngines.has(engine) ? undefined : engine;
  }

  /**
   * Konkord: route again when DPDFNet2's pause after a failure ends (one
   * timer per build)
   */
  private retryDpdfnetLater() {
    const wait = dpdfnetWait();
    if (!wait || this.retryTimer !== undefined) return;
    const generation = this.generation;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (generation === this.generation) this.route();
    }, wait + 100);
  }

  /**
   * Connect the source to the output, either directly or through the active engine.
   * Everything feeding the output gain is disconnected first so raw and processed audio never mix.
   */
  private route() {
    const context = this.audioContext;
    if (!context || !this.sourceNode || !this.gainNode) return;

    this.sourceNode.disconnect();
    this.highpassNode?.disconnect();
    for (const node of Object.values(this.engineNodes)) node.disconnect();

    let engine = this.wantedEngine();
    let node = engine ? this.engineNodes[engine] : undefined;
    this.releaseDpdfnetLater(engine);

    // Konkord: RNNoise carries the mic while DPDFNet2 downloads / starts,
    // so the voice never goes out without suppression
    if (engine === "dpdfnet" && !node) {
      void this.loadEngine("dpdfnet", context);
      if (!this.failedEngines.has("enhanced")) {
        engine = "enhanced";
        node = this.engineNodes.enhanced;
      }
    }

    if (this.reports)
      setActiveNoiseEngine({
        engine: node ? engine : undefined,
        loadingDpdfnet: this.loadingEngines.has("dpdfnet"),
        failed:
          !engine &&
          ["enhanced", "dpdfnet", "deepfilter"].includes(
            this.getSettings().noiseSupression ?? "",
          ),
      });

    this.gateNode?.disconnect();
    const leveling = !!this.getSettings().autoGainControl;
    this.gateNode?.port.postMessage({ type: "leveling", value: leveling });
    this.gateNode?.port.postMessage({
      type: "enabled",
      value: !!node && this.getSettings().noiseGate,
    });

    if (engine && node) {
      this.sourceNode.connect(this.highpassNode!);
      this.highpassNode!.connect(node);
      // Konkord: what's left of the noise between words is gated away
      if (this.gateNode) {
        node.connect(this.gateNode);
        this.highpassNode!.connect(this.gateNode, 0, 1);
        this.gateNode.connect(this.compressorNode!);
      } else {
        node.connect(this.compressorNode!);
      }
      return;
    }

    // Bypass, or pass audio through untouched while the engine loads
    // (Konkord: but as loud as with one, unless the automatic gain is off)
    if (this.gateNode && leveling) {
      this.sourceNode.connect(this.highpassNode!);
      this.highpassNode!.connect(this.gateNode);
      this.gateNode.connect(this.compressorNode!);
    } else {
      this.sourceNode.connect(this.gainNode);
    }
    if (engine) this.pendingLoad = this.loadEngine(engine, context);
  }

  /** see dpdfnetIdle */
  private releaseDpdfnetLater(wanted: Engine | undefined) {
    if (wanted === "dpdfnet" || !this.engineNodes.dpdfnet) {
      clearTimeout(this.dpdfnetIdle);
      this.dpdfnetIdle = undefined;
      return;
    }
    if (this.dpdfnetIdle !== undefined) return;
    const node = this.engineNodes.dpdfnet;
    this.dpdfnetIdle = setTimeout(() => {
      this.dpdfnetIdle = undefined;
      if (this.engineNodes.dpdfnet !== node) return;
      if (this.wantedEngine() === "dpdfnet") return;
      node.disconnect();
      delete this.engineNodes.dpdfnet;
      const dispose = this.dpdfnetDispose;
      this.dpdfnetDispose = undefined;
      if (dispose) {
        this.engineDisposers = this.engineDisposers.filter(
          (d) => d !== dispose,
        );
        dispose();
      }
    }, DPDFNET_IDLE_MS);
  }

  private async loadEngine(engine: Engine, context: AudioContext) {
    // Sets are replaced on every build, keep a reference to the ones for this context
    const loading = this.loadingEngines;
    const failed = this.failedEngines;
    if (loading.has(engine)) return;
    loading.add(engine);

    try {
      let node: AudioNode;
      if (engine === "dpdfnet") {
        const created = await createDpdfnetNode(context, () => {
          // too slow (or crashed / stalled) here: RNNoise for a while
          if (context === this.audioContext) dpdfnetFailed();
          if (this.engineNodes.dpdfnet === created.node) {
            delete this.engineNodes.dpdfnet;
            this.route();
          }
          // stop the worker, it's no use here
          created.dispose();
        });
        if (context !== this.audioContext) {
          created.dispose();
          return;
        }
        this.engineDisposers.push(created.dispose);
        this.dpdfnetDispose = created.dispose;
        node = created.node;
      } else {
        await RNNoiseNode.loadModule(
          context,
          CONFIGURATION.RNNOISE_WORKLET_CDN_URL,
        );
        if (context !== this.audioContext) return;
        node = new RNNoiseNode(context);
      }

      if (context !== this.audioContext) {
        node.disconnect();
        return;
      }

      // Worklet crashed at runtime, fall back to the next engine
      if (node instanceof AudioWorkletNode) {
        node.onprocessorerror = (event) => {
          console.error(`[VoiceProcessor] ${engine} crashed`, event);
          if (engine === "dpdfnet") {
            if (context === this.audioContext) dpdfnetFailed();
          } else failed.add(engine);
          if (this.engineNodes[engine] === node) {
            node.disconnect();
            delete this.engineNodes[engine];
            this.route();
          }
        };
      }

      this.engineNodes[engine] = node;
    } catch (err) {
      console.error(`[VoiceProcessor] failed to load ${engine}`, err);
      // (DPDFNet2: a pause that ends, see wantedEngine; a context that was
      // already replaced, device switch, says nothing about the next one)
      if (engine !== "dpdfnet") failed.add(engine);
      else if (context === this.audioContext) dpdfnetFailed();
    } finally {
      loading.delete(engine);
    }

    if (context === this.audioContext) this.route();
  }

  private createContext(track: MediaStreamTrack) {
    const stream = new MediaStream([track]);

    try {
      const context = new AudioContext({
        sampleRate: SAMPLE_RATE,
        latencyHint: "interactive",
      });

      try {
        return { context, source: context.createMediaStreamSource(stream) };
      } catch (err) {
        // Firefox refuses to connect a track with a different sample rate
        void context.close();
        console.warn("[VoiceProcessor] 48 kHz context unavailable", err);
      }
    } catch (err) {
      console.warn("[VoiceProcessor] 48 kHz context unavailable", err);
    }

    const context = new AudioContext({ latencyHint: "interactive" });
    return { context, source: context.createMediaStreamSource(stream) };
  }

  private async build(track: MediaStreamTrack): Promise<void> {
    const generation = ++this.generation;
    await this.teardown();
    if (generation !== this.generation) return;

    const { context, source } = this.createContext(track);
    this.audioContext = context;
    // Konkord: resumed if a phone suspends it behind another app
    this.forgetContext = keepContext(context);
    this.sourceNode = source;
    this.engineNodes = {};
    this.loadingEngines = new Set();
    this.failedEngines = new Set();
    this.pendingLoad = undefined;

    // Highpass filter in front of the engine
    this.highpassNode = context.createBiquadFilter();
    this.highpassNode.type = "highpass";
    // (the suppressors read one channel: the two sides together)
    this.highpassNode.channelCount = 1;
    this.highpassNode.channelCountMode = "explicit";
    this.highpassNode.frequency.value = 50;
    this.highpassNode.Q.value = Math.SQRT1_2;

    // Limiter after the engine
    this.compressorNode = context.createDynamicsCompressor();
    this.compressorNode.threshold.value = -3;
    this.compressorNode.knee.value = 0;
    this.compressorNode.ratio.value = 20;
    this.compressorNode.attack.value = 0.003;
    this.compressorNode.release.value = 0.05;

    // Create the target gain node for input volume
    this.gainNode = context.createGain();
    this.compressorNode.connect(this.gainNode);

    // Create the destination node, connect the gain node and send it off to livekit
    this.destinationNode = context.createMediaStreamDestination();
    this.setInputVolume = connectInputVolume(
      context,
      this.gainNode,
      this.destinationNode,
    );
    this.setInputVolume(this.settings.inputVolume);
    this.processedTrack = this.destinationNode.stream.getAudioTracks()[0];

    // Konkord: while this context lags behind real time the voice would break
    // up for everyone: send the microphone untouched until it catches up
    this.inputTrack = track;
    this.stopClockWatch = watchAudioClock(context, (slow) => {
      if (generation !== this.generation) return;
      console.warn(
        `[VoiceProcessor] audio ${slow ? "lagging behind real time: sending the microphone untouched" : "back to real time: processing again"}`,
      );
      const send = slow ? this.inputTrack : this.processedTrack;
      if (send) this.onSend?.(send);
    });

    // Konkord: the gate is optional, the call works without it
    const gate = await createNoiseGate(context).catch((err) => {
      console.warn("[VoiceProcessor] noise gate unavailable", err);
      return undefined;
    });
    if (generation !== this.generation || context !== this.audioContext) {
      gate?.disconnect();
      return;
    }
    this.gateNode = gate;

    this.route();

    // A context created outside of a user gesture may start suspended and resume() can hang
    // until the user interacts with the page, never block LiveKit's track lock on it
    await Promise.race([context.resume().catch(() => {}), sleep(200)]);
    if (context.state !== "running") {
      const resume = () => {
        if (context.state === "suspended")
          void context.resume().catch(() => {});
      };
      document.addEventListener("pointerdown", resume, { once: true });
      document.addEventListener("keydown", resume, { once: true });
    }

    // Wait briefly for the engine so the first moments of audio aren't sent unprocessed
    if (this.pendingLoad) {
      await Promise.race([this.pendingLoad, sleep(ENGINE_WAIT_MS)]);
    }
  }

  private async teardown() {
    this.forgetContext?.();
    this.forgetContext = undefined;
    if (this.reports) setActiveNoiseEngine({ loadingDpdfnet: false });
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    clearTimeout(this.dpdfnetIdle);
    this.dpdfnetIdle = undefined;
    this.dpdfnetDispose = undefined;
    this.stopClockWatch?.();
    this.stopClockWatch = undefined;
    this.sourceNode?.disconnect();
    this.highpassNode?.disconnect();
    for (const node of Object.values(this.engineNodes)) node.disconnect();
    this.compressorNode?.disconnect();
    this.gateNode?.disconnect();
    this.gainNode?.disconnect();
    this.destinationNode?.disconnect();

    const context = this.audioContext;
    this.audioContext = undefined;
    this.sourceNode = undefined;
    this.highpassNode = undefined;
    this.engineNodes = {};
    for (const dispose of this.engineDisposers) dispose();
    this.engineDisposers = [];
    this.compressorNode = undefined;
    this.gateNode = undefined;
    this.gainNode = undefined;
    this.setInputVolume = undefined;
    this.destinationNode = undefined;

    await context?.close().catch(() => {});
  }
}
