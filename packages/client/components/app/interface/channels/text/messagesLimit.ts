/**
 * Konkord: a conversation left open does not keep every message that arrives
 * on the page. Scrolling already kept the list at its limit; a new message
 * was added with no limit at all, so a busy channel open all day held
 * thousands of messages, each one redone in the list at every new arrival.
 *
 * The oldest go only while the newest are being read (the list grows from
 * the bottom, nothing on screen moves) and nothing is being fetched; they
 * are fetched again by scrolling up, like any older message.
 */

/**
 * How far past the limit the list goes before it is cut back to it: one cut
 * every so many messages, not one at each
 */
export const OVER_LIMIT_SLACK = 50;

/**
 * The most the page keeps for the sake of what was not read yet (the app
 * open and out of sight for hours: the "new" line and the first unread ones
 * stay on the page up to this many)
 */
export const UNREAD_LIMIT = 500;

/**
 * The list (newest first) with a new message on it
 * @param list Messages on the page, newest first
 * @param message The one that arrived
 * @param limit How many the page keeps
 * @param canCut Whether the oldest may go now (asked only when over the limit)
 * @param unread How many of the newest must stay whatever the limit: the
 * unread ones and the last one read (asked only when over the limit)
 * @returns The new list and whether the oldest were cut from it
 */
export function withNewMessage<T>(
  list: T[],
  message: T,
  limit: number,
  canCut: () => boolean,
  unread: () => number = () => 0,
): { list: T[]; cut: boolean } {
  const next = [message, ...list];
  if (next.length <= limit + OVER_LIMIT_SLACK)
    return { list: next, cut: false };
  const keep = Math.min(Math.max(limit, unread()), UNREAD_LIMIT);
  if (next.length <= keep + OVER_LIMIT_SLACK || !canCut())
    return { list: next, cut: false };
  return { list: next.slice(0, keep), cut: true };
}

/**
 * How many of the newest messages (the list is newest first) are unread,
 * plus the last one read: the "new" line is drawn between the two
 */
export function unreadWithLastRead(
  list: { id: string }[],
  lastReadId: string | undefined,
) {
  if (!lastReadId) return 0;
  const read = list.findIndex(
    (message) => message.id.localeCompare(lastReadId) <= 0,
  );
  return read < 0 ? list.length : read + 1;
}

/**
 * Whether the end of a list that grows from the bottom is what is on screen
 * (`scrollTop` is 0 at the bottom and negative above it)
 */
export function readingTheEnd(
  scroller: Pick<Element, "scrollTop"> | null | undefined,
) {
  return !!scroller && Math.abs(scroller.scrollTop) < 200;
}
