/// <reference lib="webworker" />
/**
 * Konkord: DPDFNet2 inference off the audio thread. The AudioWorklet sends
 * 480 sample hops (or 0 for a silent hop) through a MessagePort, this returns
 * the enhanced hops in order, and tells the page when this computer is too
 * slow for it.
 */
import { DpdfnetStream, HOP, ModelRest, initialState } from "./core";
import meta from "./dpdfnet2_48khz_hr.json";
import modelRelaxed from "./model-relaxed.wasm?url";
import modelSimd from "./model-simd.wasm?url";

/** average inference above this (per 10 ms of audio) is too slow to keep up */
const SLOW_MS = 6;
/** first check soon (a slow computer shouldn't stutter for long), then every 3 s */
const FIRST_CHECK = 50;
const CHECK_EVERY = 300;

type Init = {
  type: "init";
  weights: string;
  port: MessagePort;
};

/**
 * the compiled model: the version with multiply-and-add in one step where the
 * browser knows it (Chromium; 15% faster), else the plain one
 */
async function compileModel() {
  for (const url of [modelRelaxed, modelSimd]) {
    const response = await fetch(url);
    if (!response.ok) continue;
    const bytes = await response.arrayBuffer();
    if (WebAssembly.validate(bytes)) return WebAssembly.compile(bytes);
  }
  throw new Error("DPDFNet2: no version for this browser");
}

/**
 * a download piece by piece, always into the same piece of memory where the
 * browser can (else its 10 MB stay behind until the next clean-up)
 */
function pieces(body: ReadableStream<Uint8Array>) {
  let reader: ReadableStreamBYOBReader;
  try {
    reader = body.getReader({ mode: "byob" });
  } catch {
    return body.getReader();
  }
  let piece = new ArrayBuffer(65536);
  return {
    read: async () => {
      const got = await reader.read(new Uint8Array(piece));
      if (got.value) piece = got.value.buffer as ArrayBuffer;
      return got as ReadableStreamReadResult<Uint8Array>;
    },
  };
}

self.onmessage = async (event: MessageEvent<Init>) => {
  if (event.data?.type !== "init") return;
  const { weights, port } = event.data;

  try {
    const module = await compileModel();
    // (no time limit on slow connections)
    const response = await fetch(weights);
    if (!response.ok || !response.body) {
      throw new Error(`DPDFNet2 weights: HTTP ${response.status}`);
    }
    const stream = await DpdfnetStream.create(
      module,
      pieces(response.body),
      initialState(meta.stateSize, meta.erbNormInit, meta.specNormInit),
    );
    // Konkord: the model rests while nobody talks (see ModelRest)
    const rest = new ModelRest();
    let busy = 0;
    let frames = 0;
    let reported = false;
    let muted = false;
    // each hop goes back with a later sound in it: none is made anew
    let spare: Float32Array = new Float32Array(HOP);
    const swap = (hop: Float32Array) => {
      const out = spare;
      spare = hop;
      return out;
    };

    const handle = (hop: Float32Array | 0) => {
      // silent hop (muted mic): no inference, just keep the timeline
      if (hop === 0) {
        // (the first ends the frame in progress, after it all is silence)
        if (muted) return 0;
        muted = true;
        rest.muted();
        return stream.silence();
      }
      muted = false;
      const hops = rest.next(hop);
      // nobody talking: no inference, the frame in progress fades out
      if (!hops) return stream.silence(swap(hop));
      const started = performance.now();
      if (rest.startOver) stream.forget();
      // waking up: the hops just before run first, their sound is already
      // out as silence
      for (const warm of hops.slice(0, -1)) stream.process(warm, warm);
      const out = stream.process(hop, spare);
      // a number gone wrong would stay in the model's memory and mute the
      // microphone for good: the page goes on with the light engine
      if (!Number.isFinite(out[0] + out[HOP - 1]))
        throw new Error("DPDFNet2: not a number");
      rest.ran(hop, out);
      spare = hop;
      busy += (performance.now() - started) / hops.length;
      frames++;
      if (frames === FIRST_CHECK || frames % CHECK_EVERY === 0) {
        const average =
          busy / (frames === FIRST_CHECK ? FIRST_CHECK : CHECK_EVERY);
        busy = 0;
        if (average > SLOW_MS && !reported) {
          reported = true;
          self.postMessage({ type: "slow", average });
        }
      }
      return out;
    };

    // (a worker that falls behind is noticed on the audio side: worklet.ts)
    port.onmessage = (message: MessageEvent<Float32Array | 0>) => {
      try {
        const out = handle(message.data);
        if (out) port.postMessage(out, [out.buffer as ArrayBuffer]);
        else port.postMessage(0);
      } catch (err) {
        self.postMessage({ type: "error", message: String(err) });
      }
    };

    self.postMessage({ type: "ready" });
  } catch (err) {
    self.postMessage({ type: "error", message: String(err) });
  }
};
