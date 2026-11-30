/**
 * Konkord: whether a key frame from our encoder makes a picture, decoded here
 * before anyone depends on it.
 *
 * A graphics card's encoder can say yes to everything and still give frames
 * nobody can decode. The shared encode
 * decodes its first key frame of each setup on this computer; one that gives
 * no picture moves the stream to another encoder.
 */

/** Longer than this without an answer: can't tell (a busy computer), not broken */
const CHECK_MS = 3000;

/**
 * @param codec the encoder's codec string
 * @param data one key frame, Annex B, as the viewers get it
 * @returns true: a picture came out; false: the decoder refused it or gave
 * nothing; undefined: this browser can't decode it here, or no answer in time
 */
export async function decodesLocally(
  codec: string,
  data: Uint8Array,
  wait = CHECK_MS,
): Promise<boolean | undefined> {
  if (typeof VideoDecoder !== "function") return undefined;
  // Konkord: on the processor: the graphics card's decoder busy or restarting
  // (a game) would fail the check and move a good encoder off the card
  const config: VideoDecoderConfig = {
    codec,
    optimizeForLatency: true,
    hardwareAcceleration: "prefer-software",
  };
  try {
    if (!(await VideoDecoder.isConfigSupported(config)).supported)
      return undefined;
  } catch {
    return undefined;
  }
  return new Promise((resolve) => {
    let done = false;
    let pictures = 0;
    const finish = (result: boolean | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        if (decoder.state !== "closed") decoder.close();
      } catch {
        // already closed
      }
      resolve(result);
    };
    const decoder = new VideoDecoder({
      output: (frame) => {
        frame.close();
        pictures++;
        finish(true);
      },
      error: () => finish(false),
    });
    const timer = setTimeout(() => finish(undefined), wait);
    try {
      // (no description: Annex B, the parameter sets in the frame itself)
      decoder.configure(config);
      decoder.decode(
        new EncodedVideoChunk({ type: "key", timestamp: 0, data }),
      );
      decoder.flush().then(
        () => finish(pictures > 0),
        () => finish(false),
      );
    } catch {
      finish(false);
    }
  });
}
