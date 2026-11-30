/**
 * Konkord: DPDFNet2 48 kHz (Ceva, Apache-2.0) streaming speech enhancement.
 *
 * The ONNX model takes one STFT frame (481 complex bins) and a recurrent state
 * and returns the enhanced frame; this does the STFT around it exactly like the
 * reference (vorbis window, n_fft 960, hop 480, no normalisation). Pure code so
 * the worker and tests share it.
 */

export const HOP = 480;
export const N_FFT = 960;
export const BINS = N_FFT / 2 + 1;

/** what's needed from onnxruntime-web (kept structural for tests) */
export type OrtLike = {
  Tensor: new (
    type: "float32",
    data: Float32Array,
    dims: number[],
  ) => { data: unknown };
};
export type SessionLike = {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(
    feeds: Record<string, unknown>,
  ): Promise<Record<string, { data: unknown }>>;
};

/** vorbis window: power complementary at 50% overlap, so plain overlap-add */
function vorbisWindow(n: number) {
  const w = new Float32Array(n);
  const half = n / 2;
  for (let i = 0; i < n; i++) {
    const s = Math.sin((0.5 * Math.PI * (i + 0.5)) / half);
    w[i] = Math.sin(0.5 * Math.PI * s * s);
  }
  return w;
}

/**
 * Mixed radix (2, 3, 5) complex FFT for one fixed size, in place on (re, im)
 */
export class FFT {
  readonly n: number;
  private factors: number[] = [];
  private cos: Float64Array;
  private sin: Float64Array;
  private tr: Float64Array;
  private ti: Float64Array;
  private scratchR: Float64Array;
  private scratchI: Float64Array;

  constructor(n: number) {
    this.n = n;
    let rest = n;
    for (const p of [5, 3, 2]) {
      while (rest % p === 0) {
        this.factors.push(p);
        rest /= p;
      }
    }
    if (rest !== 1) throw new Error(`FFT size ${n} must factor into 2, 3, 5`);
    this.cos = new Float64Array(n);
    this.sin = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    this.tr = new Float64Array(5);
    this.ti = new Float64Array(5);
    this.scratchR = new Float64Array(n);
    this.scratchI = new Float64Array(n);
  }

  /** forward transform of (re, im) into (outR, outI) */
  forward(
    re: Float64Array,
    im: Float64Array,
    outR: Float64Array,
    outI: Float64Array,
  ) {
    this.rec(re, im, 0, 1, this.n, outR, outI, 0, 0);
  }

  /** inverse transform (scaled by 1 / n) */
  inverse(
    re: Float64Array,
    im: Float64Array,
    outR: Float64Array,
    outI: Float64Array,
  ) {
    const { scratchR, scratchI, n } = this;
    for (let i = 0; i < n; i++) {
      scratchR[i] = re[i];
      scratchI[i] = -im[i];
    }
    this.rec(scratchR, scratchI, 0, 1, n, outR, outI, 0, 0);
    for (let i = 0; i < n; i++) {
      outR[i] /= n;
      outI[i] = -outI[i] / n;
    }
  }

  private rec(
    xr: Float64Array,
    xi: Float64Array,
    off: number,
    stride: number,
    n: number,
    outR: Float64Array,
    outI: Float64Array,
    o: number,
    f: number,
  ) {
    if (n === 1) {
      outR[o] = xr[off];
      outI[o] = xi[off];
      return;
    }
    const p = this.factors[f];
    const m = n / p;
    for (let q = 0; q < p; q++) {
      this.rec(
        xr,
        xi,
        off + q * stride,
        stride * p,
        m,
        outR,
        outI,
        o + q * m,
        f + 1,
      );
    }
    const N = this.n;
    const step = N / n;
    const { tr, ti, cos, sin } = this;
    for (let k = 0; k < m; k++) {
      // twiddled sub-results for this k
      for (let q = 0; q < p; q++) {
        const idx = (q * k * step) % N;
        const ar = outR[o + q * m + k];
        const ai = outI[o + q * m + k];
        tr[q] = ar * cos[idx] - ai * sin[idx];
        ti[q] = ar * sin[idx] + ai * cos[idx];
      }
      // p point DFT of the twiddled values
      for (let u = 0; u < p; u++) {
        let sr = 0;
        let si = 0;
        for (let q = 0; q < p; q++) {
          const idx = ((q * u * N) / p) % N;
          sr += tr[q] * cos[idx] - ti[q] * sin[idx];
          si += tr[q] * sin[idx] + ti[q] * cos[idx];
        }
        outR[o + k + u * m] = sr;
        outI[o + k + u * m] = si;
      }
    }
  }
}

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
  private window = vorbisWindow(N_FFT);
  private fft = new FFT(N_FFT);
  private frame = new Float64Array(N_FFT);
  private zeros = new Float64Array(N_FFT);
  private specR = new Float64Array(N_FFT);
  private specI = new Float64Array(N_FFT);
  private timeR = new Float64Array(N_FFT);
  private timeI = new Float64Array(N_FFT);
  private input = new Float32Array(BINS * 2);
  private tail = new Float32Array(HOP);
  private previous = new Float32Array(HOP);
  private state: unknown;

  constructor(
    private ort: OrtLike,
    private session: SessionLike,
    state: Float32Array,
  ) {
    this.state = new ort.Tensor("float32", state, [state.length]);
  }

  /**
   * A silent hop (muted microphone): skip the model, finish the frame that was
   * still overlapping and start the next sound from a clean window
   */
  silence(): Float32Array {
    const out = this.tail.slice();
    this.tail.fill(0);
    this.previous.fill(0);
    return out;
  }

  async process(hop: Float32Array): Promise<Float32Array> {
    const { window, frame, fft, input, session } = this;

    // analysis frame: previous hop + this hop, windowed
    for (let i = 0; i < HOP; i++) {
      frame[i] = this.previous[i] * window[i];
      frame[HOP + i] = hop[i] * window[HOP + i];
    }
    this.previous.set(hop);
    fft.forward(frame, this.zeros, this.specR, this.specI);
    for (let k = 0; k < BINS; k++) {
      input[2 * k] = this.specR[k];
      input[2 * k + 1] = this.specI[k];
    }

    const [inSpec, inState] = session.inputNames;
    const [outSpec, outState] = session.outputNames;
    const result = await session.run({
      [inSpec]: new this.ort.Tensor("float32", input, [1, 1, BINS, 2]),
      [inState]: this.state,
    });
    this.state = result[outState];
    const enhanced = result[outSpec].data as Float32Array;

    // Hermitian spectrum → real frame
    const { specR, specI } = this;
    for (let k = 0; k < BINS; k++) {
      specR[k] = enhanced[2 * k];
      specI[k] = enhanced[2 * k + 1];
    }
    for (let k = 1; k < N_FFT / 2; k++) {
      specR[N_FFT - k] = specR[k];
      specI[N_FFT - k] = -specI[k];
    }
    specI[0] = 0;
    specI[N_FFT / 2] = 0;
    fft.inverse(specR, specI, this.timeR, this.timeI);

    // synthesis window + overlap-add
    const out = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++) {
      out[i] = this.tail[i] + this.timeR[i] * window[i];
      this.tail[i] = this.timeR[HOP + i] * window[HOP + i];
    }
    return out;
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
