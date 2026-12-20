/**
 * Konkord: every H.264 key frame of the shared encode carries the stream's
 * parameter sets (SPS and PPS: picture size, profile, how slices are coded).
 *
 * The receiving browser throws away a key frame whose parameter sets it never
 * got, and asks for another one. NVIDIA's encoder puts them in front of every
 * key frame; AMD's only in front of the first, so
 * whoever started watching after that got key frame after key frame thrown
 * away: the data arrived (2 MB), no picture ever showed, only the sound
 * (StreamStuck "frames 0 decoded 0 keys 0 pli 4+"). Here the last ones the
 * encoder gave go in front of any key frame that comes without them.
 */

const SPS = 7;
const PPS = 8;
const AUD = 9;
/** Slices: everything before the first one is all a frame has in front */
const SLICE = 1;
const IDR_SLICE = 5;
const START = Uint8Array.of(0, 0, 0, 1);

type Unit = { type: number; start: number; end: number };

/**
 * The NAL units of an Annex B frame before its first slice, with where each
 * one's bytes are (after its start code)
 * @returns the units and where the first slice's start code begins
 */
function unitsBeforeSlice(data: Uint8Array) {
  const units: Unit[] = [];
  let sliceAt = data.length;
  let current: { type: number; start: number } | undefined;
  for (let i = 0; i + 3 <= data.length; i++) {
    if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 1) continue;
    const codeAt = i > 0 && data[i - 1] === 0 ? i - 1 : i;
    if (current) units.push({ ...current, end: codeAt });
    current = undefined;
    const start = i + 3;
    if (start >= data.length) break;
    const type = data[start] & 0x1f;
    if (type === SLICE || type === IDR_SLICE) {
      sliceAt = codeAt;
      break;
    }
    current = { type, start };
    i = start;
  }
  if (current) units.push({ ...current, end: data.length });
  return { units, sliceAt };
}

/**
 * Konkord: a frame without its SPS and PPS, as AMD's encoder gives every key
 * frame after the first (tests make one, see keepParameterSets.ts)
 */
export function withoutParameterSets(data: Uint8Array): Uint8Array {
  const { units, sliceAt } = unitsBeforeSlice(data);
  const kept = units.filter((u) => u.type !== SPS && u.type !== PPS);
  if (kept.length === units.length) return data;
  const rest = data.subarray(sliceAt);
  const out = new Uint8Array(
    kept.reduce((sum, u) => sum + 4 + u.end - u.start, 0) + rest.length,
  );
  let at = 0;
  for (const u of kept) {
    out.set(START, at);
    out.set(data.subarray(u.start, u.end), at + 4);
    at += 4 + u.end - u.start;
  }
  out.set(rest, at);
  return out;
}

export class ParameterSets {
  #sps: Uint8Array[] = [];
  #pps: Uint8Array[] = [];

  /** A new configure: the old sets may not fit the new stream */
  forget() {
    this.#sps = [];
    this.#pps = [];
  }

  /**
   * One encoded frame as it should go out
   * @param data the frame, Annex B (start codes)
   * @param key whether it is a key frame (only those are looked at)
   * @returns the same bytes, or a copy with the last parameter sets in front
   */
  fix(data: Uint8Array, key: boolean): Uint8Array {
    if (!key) return data;
    const { units, sliceAt } = unitsBeforeSlice(data);
    const sps = units.filter((unit) => unit.type === SPS);
    const pps = units.filter((unit) => unit.type === PPS);
    if (sps.length) this.#sps = sps.map((u) => data.slice(u.start, u.end));
    if (pps.length) this.#pps = pps.map((u) => data.slice(u.start, u.end));
    const missing =
      (!sps.length && this.#sps.length) || (!pps.length && this.#pps.length);
    if (!missing || sliceAt === data.length) return data;

    // what goes before the slice, rebuilt in the order decoders expect:
    // delimiter, SPS, PPS, then the rest (SEI...) as it came
    const own = (type: number) =>
      units
        .filter((unit) => unit.type === type)
        .map((u) => data.subarray(u.start, u.end));
    const head = [
      ...own(AUD),
      ...(sps.length ? own(SPS) : this.#sps),
      ...(pps.length ? own(PPS) : this.#pps),
      ...units
        .filter((u) => u.type !== AUD && u.type !== SPS && u.type !== PPS)
        .map((u) => data.subarray(u.start, u.end)),
    ];
    const rest = data.subarray(sliceAt);
    const out = new Uint8Array(
      head.reduce((sum, unit) => sum + 4 + unit.length, 0) + rest.length,
    );
    let at = 0;
    for (const unit of head) {
      out.set(START, at);
      out.set(unit, at + 4);
      at += 4 + unit.length;
    }
    out.set(rest, at);
    return out;
  }
}
