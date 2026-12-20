import type { ReconnectContext, ReconnectPolicy } from "livekit-client";

/**
 * Konkord: how long the call waits before trying to come back again. LiveKit
 * waits longer each time, up to 8 s: with the internet already back, the call
 * stood there doing nothing. At most 2.5 s here, and more tries, so it never
 * gives up before LiveKit would. Tries are counted, not time: LiveKit's
 * `elapsedMs` can come from a drop before this one.
 */
const FIRST_WAITS = [0, 300, 1200];
const WAIT_MS = 2000;
const TRIES = 29;

export const reconnectWait: ReconnectPolicy = {
  nextRetryDelayInMs({ retryCount }: ReconnectContext) {
    if (retryCount >= TRIES) return null;
    const wait = FIRST_WAITS[retryCount] ?? WAIT_MS;
    // (not everyone at the same instant when it was the server that went)
    return retryCount < 2 ? wait : wait + Math.random() * 500;
  },
};
