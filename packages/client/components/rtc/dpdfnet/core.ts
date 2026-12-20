/**
 * Konkord: DPDFNet2 48 kHz (Ceva, Apache-2.0) streaming speech enhancement.
 *
 * The network and the Fourier transforms around it are compiled to WebAssembly
 * (model-*.wasm, made by a test script from the ONNX file): the
 * same sound as onnxruntime-web, at half the processor and without its 11 MB.
 * The weights are a file of
 * their own. Pure code so the worker and tests share it.
 */

export const HOP = 480;

/** what the compiled model exports (addresses are bytes in its memory) */
type ModelExports = {
  memory: WebAssembly.Memory;
  weights(): number;
  weightsSize(): number;
  state(): number;
  input(): number;
  output(): number;
  /** one hop: input -> output */
  process(): void;
  /** a hop without the model: what was fading out ends in output */
  silence(): void;
};

/**
 * Initial recurrent state: zeros, except the ERB / spectral normalisation
 * running means (shipped next to the model, from its ONNX metadata)
 */
export function initialState(
  size: number,
  erbNormInit: number[],
  specNormInit: number[],
) {
  const state = new Float32Array(size);
  state.set(erbNormInit, 0);
  state.set(specNormInit, erbNormInit.length);
  return state;
}

/**
 * One stream (one microphone): feed 480 samples, get 480 enhanced samples back
 * (delayed by the model's look-ahead, ~40 ms)
 */
export class DpdfnetStream {
  private input: Float32Array;
  private output: Float32Array;

  private constructor(private model: ModelExports) {
    const { buffer } = model.memory;
    this.input = new Float32Array(buffer, model.input(), HOP);
    this.output = new Float32Array(buffer, model.output(), HOP);
  }

  /**
   * @param module the compiled model
   * @param weights its weights file, piece by piece (written straight where
   * the model reads them: no second copy of the 10 MB)
   * @param state see initialState
   */
  static async create(
    module: WebAssembly.Module,
    weights: ReadableStreamDefaultReader<Uint8Array>,
    state: Float32Array,
  ) {
    const instance = await WebAssembly.instantiate(module, {});
    const model = instance.exports as unknown as ModelExports;
    const { buffer } = model.memory;
    const size = model.weightsSize();
    const into = new Uint8Array(buffer, model.weights(), size);
    let at = 0;
    for (;;) {
      const { done, value } = await weights.read();
      if (done) break;
      if (at + value.length > size)
        throw new Error("DPDFNet2 weights: too long");
      into.set(value, at);
      at += value.length;
    }
    if (at !== size)
      throw new Error(`DPDFNet2 weights: ${at} of ${size} bytes`);
    new Float32Array(buffer, model.state(), state.length).set(state);
    return new DpdfnetStream(model);
  }

  /**
   * A silent hop (muted microphone): skip the model, finish the frame that was
   * still overlapping and start the next sound from a clean window
   */
  silence(): Float32Array {
    this.model.silence();
    return this.output.slice();
  }

  process(hop: Float32Array): Float32Array {
    this.input.set(hop);
    this.model.process();
    return this.output.slice();
  }
}

/** Konkord: root mean square of a hop */
export function rms(hop: Float32Array) {
  let sum = 0;
  for (let i = 0; i < hop.length; i++) sum += hop[i] * hop[i];
  return Math.sqrt(sum / hop.length);
}

/**
 * Konkord: level of the highs of a hop (difference of neighbouring samples, a
 * cheap high-pass rising 6 dB per octave)
 */
export function highs(hop: Float32Array) {
  let sum = 0;
  for (let i = 1; i < hop.length; i++) {
    const d = hop[i] - hop[i - 1];
    sum += d * d;
  }
  return Math.sqrt(sum / (hop.length - 1));
}

/** model output this quiet (about -50 dBFS) counts as nothing to say */
const QUIET_OUT = 0.003;
/** after this many quiet hops in a row (300 ms) the model rests */
const REST_AFTER_HOPS = 30;
/** the microphone this much above the noise heard while resting (+4 dB) wakes it */
const WAKE_OVER_FLOOR = 1.6;
/** hops heard just before waking, run first so the model starts in context */
const WARM_HOPS = 3;

/**
 * Konkord: lets the model rest while nobody talks. DPDFNet2 costs about a
 * fifth of a CPU core and ran the whole time, silence included. After 300 ms
 * of quiet output it stops; the raw microphone is watched instead (cheap),
 * and a rise over the background noise wakes it, running the last few hops
 * first so the start of the word isn't lost.
 */
export class ModelRest {
  private resting = false;
  private quietHops = 0;
  private floor = 0;
  /** the same for the highs: S, F, X start soft but stand out over a fan's hum */
  private highFloor = 0;
  /** quietest microphone levels during the current quiet stretch */
  private quietLevel = 0;
  private quietHigh = 0;
  private recent: Float32Array[] = [];

  /** hops resting so far (for stats) */
  rested = 0;

  /**
   * A hop from the microphone: undefined while the model rests (send
   * silence), otherwise the hops to run in order, this one last
   */
  next(hop: Float32Array): Float32Array[] | undefined {
    if (!this.resting) return [hop];
    const level = rms(hop);
    const high = highs(hop);
    if (
      level > this.floor * WAKE_OVER_FLOOR ||
      high > this.highFloor * WAKE_OVER_FLOOR
    ) {
      this.resting = false;
      this.quietHops = 0;
      const warm = this.recent;
      this.recent = [];
      return [...warm, hop];
    }
    // follow the background: down right away, up slowly (a voice that
    // swells slowly mustn't drag the floor along with it)
    this.floor =
      level < this.floor ? level : this.floor * 0.995 + level * 0.005;
    this.highFloor =
      high < this.highFloor ? high : this.highFloor * 0.995 + high * 0.005;
    this.recent.push(hop);
    if (this.recent.length > WARM_HOPS) this.recent.shift();
    this.rested++;
    return undefined;
  }

  /** what the model returned for the last hop it ran */
  ran(hop: Float32Array, out: Float32Array) {
    if (rms(out) >= QUIET_OUT) {
      this.quietHops = 0;
      return;
    }
    const level = rms(hop);
    const high = highs(hop);
    const first = this.quietHops++ === 0;
    this.quietLevel = first ? level : Math.min(this.quietLevel, level);
    this.quietHigh = first ? high : Math.min(this.quietHigh, high);
    if (this.quietHops < REST_AFTER_HOPS) return;
    // the model's output lags the microphone by its look-ahead: a word that
    // just started is still quiet at the output, so don't rest while the
    // microphone already rises over the quiet stretch
    if (
      level > this.quietLevel * WAKE_OVER_FLOOR ||
      high > this.quietHigh * WAKE_OVER_FLOOR
    )
      return;
    this.resting = true;
    // the background heard during the quiet stretch, not this hop
    this.floor = this.quietLevel;
    this.highFloor = this.quietHigh;
    // (this hop already went through the model)
    this.recent = [];
  }

  /** a muted stretch: what was heard before it isn't context anymore */
  muted() {
    this.recent = [];
  }
}
