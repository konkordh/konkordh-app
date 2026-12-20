/**
 * Konkord: SPS/PPS in front of every H.264 key frame that goes out through
 * LiveKit (the copy on Stoat's server, our own stream on ours).
 *
 * The browser's own encoder is the graphics card's: on AMD (and Qualcomm)
 * Chrome on Windows uses Media Foundation's, which puts the parameter sets
 * only in front of the first key frame. A user watching
 * a user's stream (Radeon RX 580) through Stoat got its data (2-6 Mbps),
 * frames thrown away (drop 10-100) and a blank tile. The fix runs in a worker
 * (RTCRtpScriptTransform), so a busy page doesn't hold the picture back.
 */

/** Senders given the worker (taken back from it if it dies) */
const senders = new Set<RTCRtpSender>();
/** The worker every sender shares; false: this browser can't */
let worker: Worker | false | undefined;

/** Tests: makes this encoder behave like AMD's (see keepParameterSets.worker.ts) */
const AMD_TEST_KEY = "konkord.test.amdKeyFrames";

function amdTest() {
  try {
    const value = localStorage.getItem(AMD_TEST_KEY);
    return value === "strip" || value === "strip-only" ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param sender a video sender (anything else, or a browser without sender
 * transforms, is left as it is)
 */
export function keepParameterSets(sender: RTCRtpSender | undefined) {
  if (
    !sender ||
    senders.has(sender) ||
    sender.track?.kind !== "video" ||
    // (someone else's, e.g. livekit's end-to-end encryption)
    sender.transform ||
    typeof RTCRtpScriptTransform !== "function" ||
    // (Chromium only: Firefox's and Safari's encoders already send the sets
    // with every key frame, and a transform is one more thing to go wrong)
    !("createEncodedStreams" in RTCRtpSender.prototype)
  )
    return;
  if (worker === undefined) {
    try {
      worker = new Worker(
        new URL("./keepParameterSets.worker.ts", import.meta.url),
        { type: "module" },
      );
      // a dead worker would hold every picture: the frames go out as the
      // encoder gives them again
      worker.onerror = () => {
        if (worker) worker.terminate();
        worker = false;
        for (const own of senders)
          try {
            own.transform = null;
          } catch {
            // closed
          }
        senders.clear();
      };
    } catch {
      worker = false;
    }
  }
  if (!worker) return;
  try {
    sender.transform = new RTCRtpScriptTransform(worker, { amd: amdTest() });
    senders.add(sender);
    // (those of calls that ended)
    for (const own of senders)
      if (own.transport?.state === "closed") senders.delete(own);
  } catch {
    // the frames go out as the encoder gives them
  }
}
