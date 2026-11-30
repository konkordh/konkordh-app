/**
 * Konkord: the picture of our stream that people see before watching it (the
 * page of the voice channel, the stream's tile in the call) is made only
 * while someone looks at one: the voice gateway holds the question "is it
 * wanted?" until someone does. A stream nobody looks at, or with nobody
 * there to look, makes no picture and sends nothing.
 */

/** Between two pictures while someone looks (the gateway keeps one 90 s) */
export const PREVIEW_EVERY_MS = 40_000;
/** The stream has just started: its first frames are still on their way */
export const PREVIEW_FIRST_MS = 3_000;
/** The gateway answered at once that nobody looks (it holds no more of us) */
export const PREVIEW_NOT_HELD_MS = 10_000;
/** The gateway couldn't be asked */
export const PREVIEW_RETRY_MS = 30_000;

export type PreviewAnswer = { wanted: boolean; held: boolean } | undefined;

/**
 * Runs until `alive` says no.
 * @param wanted Ask the gateway whether someone looks (held there until
 * someone does); undefined when it couldn't be asked
 * @param snapshot Make the picture and send it
 * @param pause Wait, cut short when the stream ends
 */
export async function previewLoop(options: {
  alive: () => boolean;
  wanted: () => Promise<PreviewAnswer>;
  snapshot: () => Promise<void>;
  pause: (ms: number) => Promise<void>;
}) {
  const { alive, wanted, snapshot, pause } = options;
  await pause(PREVIEW_FIRST_MS);
  while (alive()) {
    const answer = await wanted();
    if (!alive()) return;
    if (!answer) await pause(PREVIEW_RETRY_MS);
    else if (answer.wanted) {
      await snapshot().catch(() => {});
      await pause(PREVIEW_EVERY_MS);
    } else if (!answer.held) await pause(PREVIEW_NOT_HELD_MS);
  }
}
