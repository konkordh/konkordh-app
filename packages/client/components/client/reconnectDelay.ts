/**
 * Konkord: how long to wait before connecting to Stoat again, in seconds.
 *
 * Stoat's own wait doubled with no ceiling (1, 3, 7, 15, 31, 63, 127 s...):
 * after a few failures (an antivirus or a bad network) the app waited minutes
 * on "Connecting…" even when the network was already back.
 */
export const MAX_RECONNECT_SECONDS = 30;

/**
 * Seconds to wait after this many failed tries in a row (1 = the first)
 * @param random 0 to 1, spreads everyone's tries apart
 */
export function reconnectDelay(failures: number, random = Math.random()) {
  const base = Math.min(
    Math.pow(2, Math.max(1, failures)) - 1,
    MAX_RECONNECT_SECONDS,
  );
  return base * (0.8 + random * 0.4);
}

/**
 * Konkord: Windows can say "no internet" while the internet works (and the
 * browser believes it): while offline, try again anyway every this many seconds
 */
export const OFFLINE_RETRY_SECONDS = 30;
