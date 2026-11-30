/**
 * Konkord: Stoat's "too fast" answer, waited for instead of failing.
 *
 * Stoat allows each account a few requests per 10 s in each group of routes.
 * A moderator of a big group kicking or
 * moving several people in a row got errors for a few seconds, and the
 * library threw the bare `{"retry_after":ms}` text to whoever called it. Here
 * every request to Stoat's API (direct or through our relay) that gets that
 * answer waits what Stoat asked, when it's short, and is sent again: a 429
 * means Stoat did nothing with it, so sending it again is safe.
 *
 * Stoat also counts the browser's own permission check before each request
 * (OPTIONS, one per address, cached 5 s; 5 per 10 s per internet address for
 * server members). Refused, it has no permission headers, and the request
 * fails as if the network were down ("Failed to fetch"). That can't be told
 * apart from a real network failure after the request went out, so it is
 * sent again once, after Stoat's 10 s window, and only when doing it twice
 * changes nothing: reading, and setting (PUT, PATCH, DELETE: kicking,
 * banning, editing); never POST (a message could go twice). A DELETE whose
 * first try did arrive answers 404 the second time: the thing is gone, as
 * asked, so that counts as done.
 *
 * Waits get up to 0.4 s added at random, so requests refused together don't
 * all come back in the same instant and get refused again.
 */

/** Longer than this, give the answer back (a button can't spin that long) */
const MAX_WAIT_MS = 15_000;
/** Sent at most this many times in all */
const TRIES = 3;
/** After a failure without an answer: the wait before the one more try
 * (Stoat's window is 10 s; earlier, the check is refused again) */
const NO_ANSWER_WAIT_MS = 10_500;
const JITTER_MS = 400;
const REPEATABLE = new Set(["GET", "HEAD", "PUT", "PATCH", "DELETE"]);
const API_ROOT = /^https:\/\/(api\.stoat\.chat|[^/]+\/stoat\/api)\/?(\?.*)?$/;

/** How long Stoat asked to wait (ms), from its answer's text */
export function waitAsked(text: string): number | undefined {
  try {
    const wait = (JSON.parse(text) as { retry_after?: unknown } | null)
      ?.retry_after;
    return typeof wait === "number" && wait >= 0 ? wait : undefined;
  } catch {
    return undefined;
  }
}

/** Whether this address is Stoat's API, directly or through our relay */
export function isStoatApi(url: string): boolean {
  return (
    url.startsWith("https://api.stoat.chat/") ||
    /^https:\/\/[^/]+\/stoat\/api\//.test(url)
  );
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * A fetch that waits out Stoat's "too fast" answers
 * @param fetchImpl the fetch underneath
 * @param sleep how to wait (tests)
 * @param random 0 to 1 (tests)
 */
export function withStoatPatience(
  fetchImpl: typeof fetch,
  sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  random = Math.random,
): typeof fetch {
  return async (input, init) => {
    const url = urlOf(input);
    // (Stoat's settings at the root are how the app tells a blocked network:
    // they must fail fast, so the relay is tried at once, instance/index.tsx)
    if (!isStoatApi(url) || API_ROOT.test(url)) return fetchImpl(input, init);
    // a Request's body can be read once: keep a copy for sending again
    const fresh = () =>
      typeof input === "object" && "clone" in input ? input.clone() : input;
    const method = (
      init?.method ??
      (typeof input === "object" && "method" in input ? input.method : "GET")
    ).toUpperCase();
    const signal =
      init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const jitter = () => Math.round(random() * JITTER_MS);
    let triedAfterNoAnswer = false;
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetchImpl(fresh(), init);
      } catch (error) {
        if (
          triedAfterNoAnswer ||
          attempt >= TRIES ||
          !(error instanceof TypeError) ||
          !REPEATABLE.has(method) ||
          signal?.aborted
        )
          throw error;
        triedAfterNoAnswer = true;
        await sleep(NO_ANSWER_WAIT_MS + jitter());
        continue;
      }
      if (triedAfterNoAnswer && method === "DELETE" && response.status === 404)
        return new Response(null, { status: 204 });
      if (response.status !== 429 || attempt >= TRIES) return response;
      const wait = waitAsked(await response.clone().text());
      if (wait === undefined || wait > MAX_WAIT_MS) return response;
      await sleep(wait + 150 + jitter());
    }
  };
}

/** Once, at start: every request of the page to Stoat's API waits it out */
export function installStoatPatience() {
  if (typeof window === "undefined" || !window.fetch) return;
  window.fetch = withStoatPatience(window.fetch.bind(window));
}
