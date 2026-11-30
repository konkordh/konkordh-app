/**
 * Konkord: try the ways in order, starting the next one when the previous
 * hasn't answered within `staggerMs` (or failed), and keep the first that
 * answers. Stoat's API that swallows half the requests took two
 * 15 s waits per round, one way after the other; now the relay is on its way
 * 3 s in.
 * @param onFailure told about every way that failed (for the log)
 * @returns the first answer and the index of the way that gave it; rejects
 * with the first way's failure when every way failed
 */
export function firstThatAnswers<T>(
  ways: readonly string[],
  run: (way: string) => Promise<T>,
  staggerMs: number,
  onFailure?: (way: string, error: unknown) => void,
): Promise<{ value: T; index: number }> {
  return new Promise((resolve, reject) => {
    if (!ways.length) {
      reject(new Error("no way to try"));
      return;
    }
    const failures: unknown[] = [];
    let failed = 0;
    let started = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const startNext = () => {
      clearTimeout(timer);
      if (done || started >= ways.length) return;
      const index = started++;
      if (started < ways.length) timer = setTimeout(startNext, staggerMs);
      run(ways[index]).then(
        (value) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ value, index });
        },
        (error) => {
          failures[index] = error;
          onFailure?.(ways[index], error);
          if (done) return;
          if (++failed === ways.length) {
            done = true;
            reject(failures[0]);
          } else if (index === started - 1) {
            // the newest one failed: don't wait for the stagger
            startNext();
          }
        },
      );
    };
    startNext();
  });
}
