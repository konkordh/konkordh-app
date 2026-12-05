/**
 * Konkord: the capture of other programs' sound sits in the app's own
 * entry of Windows' volume mixer (one "Konkordh"), and that entry's volume
 * also scales what is captured (measured: 0.2 gave a fifth of the sound). The
 * stream's sound must not follow the mixer (people set the stream's volume in
 * the call), so the capture undoes it: gain = 1 / volume.
 */

/**
 * Below this the capture only gets quieter: at most 5 times
 */
export const MIN_VOLUME = 0.2;

/**
 * The gain that undoes the mixer's volume, or undefined when the answer has
 * no volume (an error of the helper: keep the gain there is). Muted: 1 (the
 * helper never leaves the capture muted)
 */
export function captureGain(
  volume: unknown,
  muted: unknown,
): number | undefined {
  if (typeof volume !== "number" || !Number.isFinite(volume)) return undefined;
  if (muted === true) return 1;
  if (volume >= 1) return 1;
  return 1 / Math.max(volume, MIN_VOLUME);
}

/** how much the gain may grow from one chunk (~10 ms) to the next */
export const RISE_PER_CHUNK = 1.25;

/**
 * Scale s16le samples in place, never past full scale, and give back the gain
 * the chunk ended on (the next chunk starts from it).
 * - A chunk the gain would clip gets only what fits, at once.
 * - Going up, the gain glides across the chunk, at most 25 % a chunk
 */
export function applyGain(
  samples: Int16Array,
  gain: number,
  from = gain,
): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i] < 0 ? -samples[i] : samples[i];
    if (value > peak) peak = value;
  }
  const fits = peak > 0 ? 32767 / peak : Infinity;
  let target = Math.max(1, Math.min(gain, fits));
  if (target > from) target = Math.min(target, from * RISE_PER_CHUNK);
  // (going down: at once, from the first sample)
  const start = Math.min(from, target);
  if (start === 1 && target === 1) return 1;
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const g = start + ((target - start) * (i + 1)) / n;
    const value = Math.round(samples[i] * g);
    samples[i] = value > 32767 ? 32767 : value < -32768 ? -32768 : value;
  }
  return target;
}
