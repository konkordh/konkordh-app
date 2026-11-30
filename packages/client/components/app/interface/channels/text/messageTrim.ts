/**
 * Konkord: Stoat's SDK keeps every message it ever received or fetched, of
 * every channel of every server, until the app is closed: an app left open
 * all day only grows. The SDK is not ours (a submodule), so the app drops
 * from the SDK's collection the messages nothing uses any more.
 *
 * A message handle the app still holds goes blank once its message is
 * dropped (the handle is only an id; the SDK also stops telling about edits
 * and deletions of a message it doesn't have), so a message is dropped only
 * when all of this holds:
 *  - nothing on screen or kept for later holds it (see MessageCache: the
 *    open conversation, the conversations kept to come back to, search
 *    results and pins on screen, the messages those reply to, the replies of
 *    the drafts);
 *  - it has been in the collection for a while (TRIM_GRACE_MS): whatever
 *    just fetched or received it had time to show it or let it go (and the
 *    SDK tells a new message apart from its own echo by the collection);
 *  - the collection is big enough to bother (TRIM_ABOVE).
 * Dropped messages come back the usual way: scrolling up or opening the
 * channel fetches them again.
 */

/** Messages in the SDK's collection before any is dropped */
export const TRIM_ABOVE = 2000;
/** How long a message stays whatever happens, counted from when it is first seen here */
export const TRIM_GRACE_MS = 10 * 60_000;
/** How often the collection is looked at */
export const TRIM_EVERY_MS = 60_000;

export class MessageTrimmer {
  /** When each message of the collection was first seen by a sweep */
  #seen = new Map<string, number>();

  /**
   * One look at the collection
   * @param ids Every id in the collection
   * @param size How many there are
   * @param kept The ids in use (never dropped)
   * @param now Current time
   * @returns The ids to drop from the collection
   */
  sweep(
    ids: Iterable<string>,
    size: number,
    kept: () => ReadonlySet<string>,
    now: number,
  ): string[] {
    const seen = new Map<string, number>();
    const old: string[] = [];
    for (const id of ids) {
      const since = this.#seen.get(id) ?? now;
      seen.set(id, since);
      if (now - since >= TRIM_GRACE_MS) old.push(id);
    }
    // (ids no longer in the collection are forgotten with the old map)
    this.#seen = seen;

    if (size <= TRIM_ABOVE || !old.length) return [];
    const inUse = kept();
    const drop = old.filter((id) => !inUse.has(id));
    for (const id of drop) seen.delete(id);
    return drop;
  }
}

/**
 * The ids of these messages and of the messages they reply to (shown above
 * each reply)
 */
export function withReplies(
  into: Set<string>,
  messages: Iterable<{ id: string; replyIds?: string[] }> | undefined,
) {
  for (const message of messages ?? []) {
    into.add(message.id);
    for (const id of message.replyIds ?? []) into.add(id);
  }
  return into;
}

/** Conversations kept to come back to (the rest are fetched again) */
export const KEPT_CHANNELS = 8;

/**
 * Which kept conversations go when one more is kept: the ones left longest
 * ago, past the limit
 * @param ids Kept channels, the one left longest ago first
 */
export function channelsToForget(ids: string[], limit = KEPT_CHANNELS) {
  return ids.slice(0, Math.max(0, ids.length - limit));
}
