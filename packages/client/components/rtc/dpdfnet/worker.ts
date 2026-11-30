/// <reference lib="webworker" />
/**
 * Konkord: DPDFNet2 inference off the audio thread. The AudioWorklet sends
 * 480 sample hops (or 0 for a silent hop) through a MessagePort, this returns
 * the enhanced hops in order, and tells the page when this computer is too
 * slow for it.
 */
import * as ort from "onnxruntime-web/wasm";

import { DpdfnetStream, ModelRest, initialState } from "./core";
import meta from "./dpdfnet2_48khz_hr.json";

/** average inference above this (per 10 ms of audio) is too slow to keep up */
const SLOW_MS = 6;
/** first check soon (a slow computer shouldn't stutter for long), then every 3 s */
const FIRST_CHECK = 50;
const CHECK_EVERY = 300;
/** hops waiting to be processed (100 ms): the worker can't keep up */
const MAX_BACKLOG = 10;

type Init = {
  type: "init";
  model: string;
  mjs: string;
  wasm: string;
  port: MessagePort;
};

self.onmessage = async (event: MessageEvent<Init>) => {
  if (event.data?.type !== "init") return;
  const { model, mjs, wasm, port } = event.data;

  try {
    ort.env.wasm.numThreads = 1;
    // the runtime (glue + binary) comes from the asset host, same version
    ort.env.wasm.wasmPaths = { mjs, wasm };

    // download first (no time limit on slow connections), then build
    const response = await fetch(model);
    if (!response.ok) {
      throw new Error(`DPDFNet2 model: HTTP ${response.status}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    self.postMessage({ type: "downloaded" });

    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const stream = new DpdfnetStream(
      ort,
      session,
      initialState(meta.stateSize, meta.erbNormInit, meta.specNormInit),
    );

    // Konkord: the model rests while nobody talks (see ModelRest)
    const rest = new ModelRest();
    const backlog: (Float32Array | 0)[] = [];
    let running = false;
    let busy = 0;
    let frames = 0;
    let reported = false;
    const slow = (average: number) => {
      if (reported) return;
      reported = true;
      self.postMessage({ type: "slow", average });
    };

    const drain = async () => {
      if (running) return;
      running = true;
      try {
        while (backlog.length) {
          const hop = backlog.shift()!;
          let out: Float32Array;
          if (hop === 0) {
            // silent hop (muted mic): no inference, just keep the timeline
            out = stream.silence();
            rest.muted();
          } else {
            const hops = rest.next(hop);
            if (!hops) {
              // nobody talking: no inference, the frame in progress fades out
              const quiet = stream.silence();
              port.postMessage(quiet, [quiet.buffer]);
              continue;
            }
            const started = performance.now();
            // waking up: the hops just before run first, their sound is
            // already out as silence
            for (const warm of hops.slice(0, -1)) await stream.process(warm);
            out = await stream.process(hop);
            rest.ran(hop, out);
            busy += (performance.now() - started) / hops.length;
            frames++;
            if (frames === FIRST_CHECK || frames % CHECK_EVERY === 0) {
              const average =
                busy / (frames === FIRST_CHECK ? FIRST_CHECK : CHECK_EVERY);
              busy = 0;
              if (average > SLOW_MS) slow(average);
            }
          }
          port.postMessage(out, [out.buffer]);
        }
      } catch (err) {
        self.postMessage({ type: "error", message: String(err) });
      } finally {
        running = false;
      }
    };

    port.onmessage = (message: MessageEvent<Float32Array | 0>) => {
      backlog.push(message.data);
      if (backlog.length > MAX_BACKLOG) {
        // falling behind: drop the oldest audio rather than build up delay
        backlog.splice(0, backlog.length - MAX_BACKLOG);
        slow(Number.POSITIVE_INFINITY);
      }
      void drain();
    };

    self.postMessage({ type: "ready" });
  } catch (err) {
    self.postMessage({ type: "error", message: String(err) });
  }
};
