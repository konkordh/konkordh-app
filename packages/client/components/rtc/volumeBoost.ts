/**
 * Konkord: what a volume slider over 100% does to the sound.
 *
 * It used to multiply the signal by the slider's value: 300% was 3 times the
 * signal, +9.5 dB, heard as less than twice as loud (the ear takes about
 * +10 dB as "twice"), and whatever went over the sound card's ceiling was cut
 * flat (a harsh distortion). Now, over 100%:
 *  - the slider counts in what is heard: 200% is +10 dB (twice as loud),
 *    300% is +15.8 dB (three times);
 *  - after the gain, the top of the signal is rounded off before the
 *    ceiling instead of cut flat: a loud sound still comes out louder, and
 *    nothing leaves over the ceiling.
 * Konkord: under 100% too the slider counts in what is heard. It was the
 * signal times the value: 50% was -6 dB, heard as about two thirds, and 20%
 * still about half. Now 50% is heard as half (-10 dB), 25% as a quarter
 * (-20 dB). Up to 100% no chain (the element's volume).
 * Measured in a real browser by a test script
 */

/** twice on the slider = +10 dB = heard twice as loud */
export const BOOST_EXPONENT = Math.log2(10 ** 0.5);

/**
 * What one slider multiplies the signal by (half on the slider: heard half
 * as loud, -10 dB; twice: heard twice, +10 dB)
 * @param value The slider's value (1 = 100%)
 */
export function sliderGain(value: number) {
  if (!(value > 0)) return 0;
  return value ** BOOST_EXPONENT;
}

/**
 * What several sliders on the same sound (everyone's, the person's or the
 * stream's, the program's) multiply the signal by: each counts by itself, so
 * 300% on a person does the same whatever the general volume is
 */
export function heardGain(...sliders: number[]) {
  return sliders.reduce((gain, value) => gain * sliderGain(value), 1);
}

/** Up to here the signal passes as it is; from here to 1 it is rounded off */
const KNEE = 0.5;
/** The curve covers signals up to this (the highest gain times a full signal) */
const RANGE = 32;
const POINTS = 16385;

/**
 * The knee of the microphone's own volume: what reaches it was already
 * limited to about 0.9 (VoiceProcessor's limiter), so with the knee at half a
 * loud voice was bent, and came out lower, as soon as the slider passed 100%
 */
const MICROPHONE_KNEE = 0.8;

const roundedOff = new Map<number, Float32Array<ArrayBuffer>>();

/**
 * The curve of the rounding: itself up to the knee, then bending towards 1
 * and never reaching it. Over -RANGE..RANGE (a shaper's curve covers -1..1:
 * the signal is brought down by RANGE before it).
 */
export function softCeiling(knee = KNEE) {
  let curve = roundedOff.get(knee);
  if (!curve) {
    curve = new Float32Array(POINTS);
    for (let index = 0; index < POINTS; index++) {
      const value = ((index / (POINTS - 1)) * 2 - 1) * RANGE;
      const size = Math.abs(value);
      curve[index] =
        Math.sign(value) *
        (size <= knee
          ? size
          : knee + (1 - knee) * Math.tanh((size - knee) / (1 - knee)));
    }
    roundedOff.set(knee, curve);
  }
  return curve;
}

/**
 * The chain of a boosted sound: gain, then the rounded ceiling, to the
 * context's output
 * @param context Audio context (a real one or an offline one, for measuring)
 * @param source Where the sound comes from
 * @returns The gain node, to set how much
 */
export function connectBoost(context: BaseAudioContext, source: AudioNode) {
  const gain = context.createGain();
  const ceiling = roundedCeiling(context);
  source.connect(gain);
  gain.connect(ceiling.input);
  ceiling.output.connect(context.destination);
  return gain;
}

/**
 * The rounded ceiling by itself: what goes into `input` leaves `output`
 * under the ceiling
 */
function roundedCeiling(context: BaseAudioContext, knee = KNEE) {
  const input = context.createGain();
  input.gain.value = 1 / RANGE;
  const output = context.createWaveShaper();
  output.curve = softCeiling(knee);
  // (no oversampling: its filter rings up to 17% over the curve's top,
  // measured, and that part would be cut flat by the sound card again)
  output.oversample = "none";
  input.connect(output);
  return { input, output };
}

/**
 * The end of the microphone's chain, its volume: the slider times the signal,
 * as always. Over 100% the top is rounded off as well: the gain comes after
 * the limiter, so a loud voice left over the ceiling and was cut flat on its
 * way to the others (a harsh distortion). Up to 100% the sound goes
 * straight through, as before.
 * @param context Audio context
 * @param gain The volume's gain node (whatever feeds it stays as it is)
 * @param destination Where the microphone's sound leaves
 * @returns Sets the volume (1 = 100%)
 */
export function connectInputVolume(
  context: BaseAudioContext,
  gain: GainNode,
  destination: AudioNode,
) {
  const ceiling = roundedCeiling(context, MICROPHONE_KNEE);
  ceiling.output.connect(destination);
  let rounded: boolean | undefined;
  return (value: number) => {
    gain.gain.value = value;
    const over = value > 1;
    if (over === rounded) return;
    rounded = over;
    gain.disconnect();
    gain.connect(over ? ceiling.input : destination);
  };
}

/**
 * A sound played louder than 100%: its own audio context on the output
 * device, closed when the volume comes back to normal
 * @param stream The sound (in Chrome it also has to be playing on an
 * element, silent, or nothing arrives here)
 * @param output Output device, if not the default one
 */
export function createBoost(stream: MediaStream, output?: string) {
  const context = new AudioContext();
  if (output && "setSinkId" in context)
    void (context as AudioContext & { setSinkId(id: string): Promise<void> })
      .setSinkId(output)
      .catch(() => {});
  const gain = connectBoost(context, context.createMediaStreamSource(stream));
  return {
    /** Created before any click on the page: silent until resumed */
    get suspended() {
      return context.state === "suspended";
    },
    set(value: number) {
      gain.gain.value = value;
    },
    resume() {
      void context.resume().catch(() => {});
    },
    close() {
      gain.disconnect();
      void context.close().catch(() => {});
    },
  };
}

export type Boost = ReturnType<typeof createBoost>;
