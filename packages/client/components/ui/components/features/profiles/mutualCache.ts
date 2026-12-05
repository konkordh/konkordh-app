/**
 * Konkord: Stoat's server takes ~1.8 s to say who and which
 * groups someone has in common with us. What it
 * said is kept on this device, per account, and shown at once the next time
 * (also after the app is closed); it is asked again behind it.
 */

/** What Stoat's server said: the ids of the friends and groups in common */
export type KeptMutual = { at: number; users: string[]; servers: string[] };

/** Older than this, not shown any more (asked again first) */
const KEEP_MS = 7 * 24 * 60 * 60_000;
/** People kept per account, the most recently asked */
const MOST_KEPT = 300;

const KEY = (me: string) => `konkord.mutual.${me}`;

let loaded: { me: string; map: Record<string, KeptMutual> } | undefined;

function mapOf(me: string) {
  if (loaded?.me === me) return loaded.map;
  let map: Record<string, KeptMutual> = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(me)) ?? "{}");
    if (raw && typeof raw === "object") map = raw;
  } catch {
    // broken or not allowed: start empty
  }
  loaded = { me, map };
  return map;
}

/** What was last said about this person, if not too old */
export function keptMutual(
  me: string | undefined,
  id: string,
  now = Date.now(),
): KeptMutual | undefined {
  if (!me) return;
  const entry = mapOf(me)[id];
  if (
    !entry ||
    typeof entry.at !== "number" ||
    !Array.isArray(entry.users) ||
    !Array.isArray(entry.servers) ||
    now - entry.at > KEEP_MS
  )
    return;
  return entry;
}

/** Keep what Stoat's server just said */
export function keepMutual(
  me: string | undefined,
  id: string,
  mutual: { users: string[]; servers: string[] },
  now = Date.now(),
) {
  if (!me) return;
  const map = mapOf(me);
  map[id] = { at: now, users: mutual.users, servers: mutual.servers };
  const ids = Object.keys(map);
  if (ids.length > MOST_KEPT)
    ids
      .sort((a, b) => map[a].at - map[b].at)
      .slice(0, ids.length - MOST_KEPT)
      .forEach((old) => delete map[old]);
  try {
    localStorage.setItem(KEY(me), JSON.stringify(map));
  } catch {
    // full or not allowed: kept for this visit only
  }
}
