/**
 * Konkord (a user stopped getting the stream): joining
 * Stoat's call for a stream's copy (stoatBackup.ts).
 *
 * Stoat lets an account be in one call only, and forgets it there only when
 * its voice server says the person left. When that word is lost (a page
 * closed or updated mid-call), Stoat refuses every join after
 * ("AlreadyConnected") with the account in no call at all, and the copy
 * never comes again. Stoat's own app always joins pushing the old connection
 * out; we do so only when Stoat shows us in no other call we can see, so a
 * real call on another device is never cut.
 */
export async function joinStoatCall<T>(
  join: (force: boolean) => Promise<T>,
  inAnotherCall: () => boolean,
): Promise<T> {
  try {
    return await join(false);
  } catch (error) {
    if (!String(error).includes("AlreadyConnected") || inAnotherCall())
      throw error;
    console.info(
      "[konkord] Stoat thought we were still in a call: joining anyway",
    );
    return await join(true);
  }
}
