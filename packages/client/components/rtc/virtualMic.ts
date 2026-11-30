/**
 * Konkord: the sound source the desktop app makes on Linux (PipeWire) to
 * carry a stream's own sound. Our app names it "konkord-virtual-source"
 * (desktop/src/constants.ts); Stoat's app, "stoat-virtual-source". Until
 * 21/11/2026 only Stoat's name was looked for here, so a stream from our
 * Linux app went out without its sound, and the source showed up in the
 * microphone lists
 */
export const virtualSourceNames = [
  "konkord-virtual-source",
  "stoat-virtual-source",
];

/**
 * Whether a device is the app's own sound source, by its label (PipeWire
 * may put a prefix before the name, "something:name")
 */
export function isVirtualSource(label: string) {
  return virtualSourceNames.includes(label.split(":").pop() ?? "");
}

export async function getVirtmic() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioDevice = devices.find(({ label }) => isVirtualSource(label));
    return audioDevice?.deviceId;
  } catch {
    return null;
  }
}
