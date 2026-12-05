/**
 * Konkord: bits a second per viewer, in H.264 Baseline (the shared encode
 * sends HIGH_SHARE of it in High). 60 FPS again; the 50 lines stay for a
 * stream picked at 50 before
 */
export const STREAM_BITRATES: Record<string, number> = {
  "720-30": 2_500_000,
  "720-50": 3_600_000,
  "720-60": 4_000_000,
  "1080-30": 4_500_000,
  "1080-50": 5_400_000,
  "1080-60": 6_000_000,
  "1440-30": 7_000_000,
  "1440-50": 8_500_000,
  "1440-60": 10_000_000,
};

/**
 * Konkord: High's bitrate, of the table's (Baseline): measured, High
 * at 80 % looked as good as Baseline at 100 % at every size and frame rate,
 * on both cards tried (NVIDIA and AMD; games and a fast edit)
 */
export const HIGH_SHARE = 0.8;

/**
 * Konkord: upload the stream needs for this many viewers, in Mbps (the
 * shared encode in High; undefined: no format yet)
 */
export function uploadFor(
  viewers: number,
  format?: { height: number; fps: number },
) {
  const bitrate = format && STREAM_BITRATES[`${format.height}-${format.fps}`];
  return bitrate
    ? Math.round((bitrate * HIGH_SHARE * viewers) / 1_000_000)
    : undefined;
}
