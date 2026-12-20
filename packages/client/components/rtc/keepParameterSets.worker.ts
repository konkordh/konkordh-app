/// <reference lib="webworker" />
/**
 * Konkord: puts the last SPS/PPS in front of every H.264 key frame a sender
 * gives without them (see keepParameterSets.ts). One worker serves every
 * sender: each gets its own "rtctransform".
 */
import { ParameterSets, withoutParameterSets } from "./h264ParameterSets";

type Options = {
  /** Tests: "strip" makes this encoder behave like AMD's (every key frame
   * after the first without its SPS/PPS) and fixes it; "strip-only" doesn't
   * fix it (what viewers got before) */
  amd?: "strip" | "strip-only";
};

/** An Annex B frame starts with a start code (VP8 or anything else doesn't) */
const annexB = (data: Uint8Array) =>
  data[0] === 0 && data[1] === 0 && (data[2] === 1 || data[3] === 1);

addEventListener("rtctransform", (event) => {
  const { transformer } = event as RTCTransformEvent;
  const options = (transformer.options ?? {}) as Options;
  // (a stream per layer: each has its own picture size, so its own sets)
  const sets = new Map<number, ParameterSets>();
  /** Tests: layers and sizes whose first key frame went (AMD's encoder
   * gives the sets again only when it starts again, e.g. at a new size) */
  const keysSeen = new Set<string>();
  void transformer.readable
    .pipeThrough(
      new TransformStream<RTCEncodedVideoFrame, RTCEncodedVideoFrame>({
        transform(frame, out) {
          // (a mistake here would stop the picture without a word: the
          // frame then goes as it came)
          try {
            fixSets(frame);
          } catch {
            // as it came
          }
          out.enqueue(frame);
        },
      }),
    )
    .pipeTo(transformer.writable)
    .catch(() => {});

  function fixSets(frame: RTCEncodedVideoFrame) {
    if (frame.type === "key") {
      const meta = frame.getMetadata();
      const data = new Uint8Array(frame.data);
      if ((!meta.mimeType || /h264/i.test(meta.mimeType)) && annexB(data)) {
        // (no layer: the sets of one could go in front of another's)
        const layer = meta.synchronizationSource;
        if (layer === undefined) return;
        let fixed: Uint8Array = data;
        const started = `${layer} ${meta.width}x${meta.height}`;
        if (options.amd && keysSeen.has(started))
          fixed = withoutParameterSets(fixed);
        keysSeen.add(started);
        if (options.amd !== "strip-only") {
          let own = sets.get(layer);
          if (!own) sets.set(layer, (own = new ParameterSets()));
          fixed = own.fix(fixed, true);
        }
        // (a new array, from its start)
        if (fixed !== data) frame.data = fixed.buffer as ArrayBuffer;
      }
    }
  }
});
