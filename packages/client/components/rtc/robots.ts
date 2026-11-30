/**
 * Konkord: our robot ("Konkordh", the bot of our voice server) sits in
 * Stoat's call of a channel while our call there has people, so that people
 * on Stoat's own app see that there is a call, and it tells whoever joins
 * there how to get to ours. It is not a person: nobody follows it into
 * Stoat's call, and it is not listed as someone "on the other server".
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

/**
 * Konkord: put our robot in a Konkord group (one just created here, with the
 * owner's session), so it can tell people on Stoat's app where the call is.
 * Best effort: the group works without it.
 */
export async function inviteRobot(
  api: { post: (path: never, body: never) => Promise<unknown> },
  serverId: string,
) {
  for (const robot of KONKORD_ROBOTS)
    await api
      .post(`/bots/${robot}/invite` as never, { server: serverId } as never)
      .catch(() => {});
}
