/**
 * Konkord: the people whose camera the viewer accepted to see: user id ->
 * true. It follows the
 * account (settings store), so the choice holds on every device.
 */
export type CamerasSeen = Record<string, true>;

/** a Stoat user id (ULID) */
const USER_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** at most this many people kept (the account's settings have a size limit) */
export const MAX_CAMERAS_SEEN = 500;

/**
 * The list as saved, checked: only user ids, only "true", at most
 * MAX_CAMERAS_SEEN (the last ones added stay); undefined when empty or wrong
 */
export function camerasSeen(value: unknown): CamerasSeen | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const ids = Object.entries(value as Record<string, unknown>)
    .filter(([id, seen]) => seen === true && USER_ID.test(id))
    .map(([id]) => id)
    .slice(-MAX_CAMERAS_SEEN);
  if (!ids.length) return;
  return Object.fromEntries(ids.map((id) => [id, true])) as CamerasSeen;
}

/** The list with one person added or taken out */
export function withCameraSeen(
  list: CamerasSeen | undefined,
  userId: string,
  seen: boolean,
): CamerasSeen {
  const next: Record<string, true> = { ...(list ?? {}) };
  delete next[userId];
  if (seen && USER_ID.test(userId)) next[userId] = true;
  return camerasSeen(next) ?? {};
}

/**
 * Konkord: whether a person's camera waits for the viewer:
 * with "ask before showing" on, the camera of someone the viewer never
 * accepted isn't received; the tile says it is on and offers "Ver câmera".
 * Once accepted it comes by itself in every later call (the list follows the
 * account). Someone whose video was left out never comes.
 */
export function cameraBlocked(person: {
  /** the viewer left this person's video out */
  hidden: boolean;
  /** "ask before showing a camera" is on */
  ask: boolean;
  /** the viewer already accepted this person's camera once */
  seen: boolean;
}) {
  return person.hidden || (person.ask && !person.seen);
}
