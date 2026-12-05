/**
 * Konkord: captures the audio of single programs (Windows process loopback),
 * in its own utility process so a native crash can't take the app down.
 *
 * The main process sends { type: "start", id, mode, pid } with a MessagePort;
 * PCM chunks (s16le, stereo, 48 kHz, 10 ms) go out through that port.
 * mode "include": the process tree of pid · "exclude": everything except the
 * tree of pid. Replies: "ready" once (whether the addon loaded), "error" when
 * a capture can't start, "ended" when the page let go of a port.
 * { type: "gain", value } (Konkord): every capture is scaled by it,
 * undoing the volume of the app's entry in Windows' volume mixer
 */
import { applyGain } from "./native/captureGain";

type Capture = {
  start(
    pid: number,
    includeTree: boolean,
    callback: (chunk: Buffer) => void,
  ): void;
  stop(): void;
};
type Addon = { LoopbackCapture: new () => Capture };

type Start = {
  type: "start";
  id: string;
  mode: "include" | "exclude";
  pid: number;
};
type Stop = { type: "stop"; id: string };
type Gain = { type: "gain"; value: number };

let gain = 1;

let addon: Addon | undefined;
let loadError = "";
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  addon = require("loopback-capture") as Addon;
} catch (err) {
  loadError = String(err);
}
process.parentPort.postMessage({
  type: "ready",
  ok: !!addon,
  message: loadError,
});

const captures = new Map<
  string,
  { capture: Capture; port: Electron.MessagePortMain }
>();

function stop(id: string) {
  const entry = captures.get(id);
  if (!entry) return;
  captures.delete(id);
  try {
    entry.capture.stop();
  } catch {
    // already stopped
  }
  entry.port.close();
}

process.parentPort.on("message", (event) => {
  const message = event.data as Start | Stop | Gain;
  if (message?.type === "gain") {
    if (
      typeof message.value === "number" &&
      Number.isFinite(message.value) &&
      message.value >= 1 &&
      message.value <= 20
    )
      gain = message.value;
    return;
  }
  if (message?.type === "stop") {
    stop(message.id);
    return;
  }
  if (message?.type !== "start") return;

  const port = event.ports[0];
  if (!port) return;
  stop(message.id);

  if (!addon) {
    port.close();
    process.parentPort.postMessage({
      type: "error",
      id: message.id,
      message: loadError,
    });
    return;
  }

  port.start();
  const capture = new addon.LoopbackCapture();
  // the gain on the last chunk of this capture (applyGain moves from it)
  let applied = 1;
  const send = (chunk: Buffer) => {
    // copy into its own buffer (the addon may reuse its memory)
    const copy = chunk.buffer.slice(
      chunk.byteOffset,
      chunk.byteOffset + chunk.byteLength,
    );
    if (gain !== 1 || applied !== 1)
      applied = applyGain(
        new Int16Array(copy, 0, copy.byteLength >> 1),
        gain,
        applied,
      );
    port.postMessage(copy);
  };

  try {
    capture.start(message.pid, message.mode === "include", send);
    captures.set(message.id, { capture, port });
    // the page reloaded or dropped the capture without saying so
    port.on("close", () => {
      if (captures.get(message.id)?.port !== port) return;
      stop(message.id);
      process.parentPort.postMessage({ type: "ended", id: message.id });
    });
  } catch (err) {
    port.close();
    process.parentPort.postMessage({
      type: "error",
      id: message.id,
      message: String(err),
    });
  }
});
