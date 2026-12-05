/**
 * Konkord: our robot ("Konkordh", the bot of our voice server). It is
 * not a person: nobody hears or counts it in a call, and joining a
 * conversation's call on Stoat's server rings only it (state.tsx)
 */
export const KONKORD_ROBOTS: ReadonlySet<string> = new Set([
  "01M5Z6Y7526ZG59T1WEDTG328T",
]);

/**
 * Konkord: whether this user id is a person (not our robot)
 */
export function isPerson(userId: string) {
  return !KONKORD_ROBOTS.has(userId);
}
