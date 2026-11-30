/**
 * Konkord: the bitrate and frame rate picked for our stream, written on the
 * connection's sender itself.
 *
 * LiveKit writes them only when the picture's size changed, and skips a copy
 * nobody takes from the server. 60 → 30 FPS at the same size (the gear, or
 * streamEase.ts by itself) left 60 there: the copy to the server went at 30
 * (the capture did change) and the direct links, which read what to send
 * from the sender (directStream.ts #picked), kept sending 60. The note said
 * "30 FPS" and the computer went on encoding 60.
 */
/** Below this a bitrate is LiveKit's mark of a copy switched off (bits/s) */
const SWITCHED_OFF_BITRATE = 10_000;

export async function setSenderEncoding(
  sender: RTCRtpSender | undefined,
  encoding: { maxBitrate?: number; maxFramerate?: number } | undefined,
) {
  if (!sender || !encoding) return false;
  const parameters = sender.getParameters();
  if (!parameters.encodings?.length) return false;
  // the best copy (streams go as one: no simulcast)
  const best = parameters.encodings.reduce((top, each) =>
    (each.maxBitrate ?? 0) > (top.maxBitrate ?? 0) ? each : top,
  );
  const bitrate =
    // (a copy nobody takes is switched off; Firefox can't, and LiveKit gives
    // it a bitrate of nearly nothing instead: that one is kept)
    best.active === false && (best.maxBitrate ?? 0) < SWITCHED_OFF_BITRATE
      ? undefined
      : encoding.maxBitrate;
  if (
    (!bitrate || best.maxBitrate === bitrate) &&
    (!encoding.maxFramerate || best.maxFramerate === encoding.maxFramerate)
  )
    return false;
  if (bitrate) best.maxBitrate = bitrate;
  if (encoding.maxFramerate) best.maxFramerate = encoding.maxFramerate;
  try {
    await sender.setParameters(parameters);
    return true;
  } catch {
    return false;
  }
}
