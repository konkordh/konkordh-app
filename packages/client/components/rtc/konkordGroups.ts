/**
 * Konkord: a group created in the Konkord app is a Konkord group (its calls
 * on our voice server); one created in Stoat's app stays on Stoat's (see
 * our voice server, which decides). A group is only marked
 * as ours while it is new.
 */

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const STOAT_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** The same as the gateway's REGISTER_WINDOW_MS, a minute less to be safe */
export const CLAIM_WINDOW_MS = 29 * 60_000;

/**
 * When a Stoat id (a ULID) was made, in ms
 */
export function idTime(id: string) {
  if (!STOAT_ID.test(id)) return undefined;
  let time = 0;
  for (const char of id.slice(0, 10))
    time = time * 32 + CROCKFORD.indexOf(char);
  return time;
}

/**
 * From 04/11 to 22/11/2026 every group's calls ran on our server: the owner
 * of a group created since then may still mark it, until the end of January
 * (the gateway's ALL_GROUPS_FROM / ALL_GROUPS_CLAIM_UNTIL)
 */
const ALL_GROUPS_FROM = Date.UTC(2026, 10, 4);
const ALL_GROUPS_CLAIM_UNTIL = Date.UTC(2027, 1, 1);

/**
 * Whether a group can still be marked as a Konkord group (just created, or
 * from when every group's calls were ours)
 */
export function groupStillNew(id: string, now = Date.now()) {
  const made = idTime(id);
  if (made === undefined) return false;
  if (now - made < CLAIM_WINDOW_MS) return true;
  return made >= ALL_GROUPS_FROM && now < ALL_GROUPS_CLAIM_UNTIL - 60_000;
}
