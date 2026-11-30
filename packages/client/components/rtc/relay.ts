/**
 * Konkord: access to our relay (coturn next to the voice server), which the
 * voice server hands over with every call token.
 * A stream uses it only when a direct link with that streamer failed (two
 * networks that never connect directly): see DirectStreams.watch.
 */
let relay: RTCIceServer | undefined;

/** turn:host:port?transport=udp|tcp (the same rule as the voice server's) */
const TURN_URL = /^turns?:[A-Za-z0-9.-]+(:\d{1,5})?(\?transport=(udp|tcp))?$/;

/** Name "expiry:user": unusable a minute before it expires */
const usable = (entry: RTCIceServer) =>
  Number(String(entry.username).split(":")[0]) * 1000 > Date.now() + 60_000;

/**
 * What the voice server sent (anything else, or nothing, keeps what we had:
 * an older voice server sends no relay)
 */
export function setRelay(value: unknown) {
  if (!value || typeof value !== "object") return;
  const { urls, username, credential } = value as Record<string, unknown>;
  if (
    !Array.isArray(urls) ||
    !urls.length ||
    // (a malformed address makes the browser refuse the whole connection)
    !urls.every((url) => typeof url === "string" && TURN_URL.test(url)) ||
    typeof username !== "string" ||
    typeof credential !== "string"
  )
    return;
  const entry = { urls: urls as string[], username, credential };
  if (usable(entry)) relay = entry;
}

/** The relay as an ICE server, when we have a valid one */
export function relayServers(): RTCIceServer[] {
  return relay && usable(relay) ? [relay] : [];
}
