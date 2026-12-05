/**
 * Konkord: bridge to the native "KonkordCall" Capacitor plugin of the Android app
 * (android/.../call/). It keeps the microphone alive with the screen off and shows
 * the "Em chamada no Konkordh" notification. Outside the Android app it does nothing.
 */

interface KonkordCallPlugin {
  start(options: { channelName: string; camera?: boolean }): Promise<void>;
  stop(): Promise<void>;
  setSpeaker(options: { on: boolean }): Promise<void>;
  addListener(event: "hangup", cb: () => void): unknown;
}

function plugin(): KonkordCallPlugin | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (globalThis as any).Capacitor?.Plugins?.KonkordCall;
  } catch {
    return undefined;
  }
}

export const androidCallAvailable = () => !!plugin();

/** Call joined: starts the foreground service. */
export function androidCallStart(channelName: string, camera = false) {
  plugin()
    ?.start({ channelName, camera })
    ?.catch?.(() => {});
}

/** Call left: stops the service and gives the audio back. */
export function androidCallStop() {
  plugin()
    ?.stop()
    ?.catch?.(() => {});
}

/** The user tapped "Desligar" in the notification. Call once, when the call state is created. */
export function androidCallOnHangup(cb: () => void) {
  try {
    plugin()?.addListener("hangup", cb);
  } catch {
    /* not on Android */
  }
}
