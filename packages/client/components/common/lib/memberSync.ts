/**
 * Konkord: a server's member list, fetched once per connection.
 *
 * stoat.js `Server.syncMembers` never records that it finished (its `#synced`
 * is only ever cleared), so every text channel opened in a server fetched the
 * whole member list again. Going through channels quickly got Stoat's "too
 * fast" answer, and nothing caught it: the `{"retry_after":...}` errors the
 * apps reported.
 *
 * The list stays current through the live connection's events once fetched;
 * after a reconnect (events may have been missed) it is fetched again, as the
 * library meant to.
 */

type Server = {
  id: string;
  syncMembers(excludeOffline?: boolean): Promise<void>;
};

type Client = {
  on(event: "connected", listener: () => void): unknown;
  disposed?: boolean;
};

type State = {
  /** the connection it was fetched on */
  connection: number;
  /** "full" with offline members, "partial" without */
  done?: "full" | "partial";
  running?: Promise<void>;
  /** told to wait: not before this time */
  retryAt?: number;
  /** failures in a row */
  failures: number;
};

/**
 * Per client: logging out and in again (or as another account) makes a new
 * client without reloading the page, with an empty member list. Kept for the
 * whole page, "already fetched" stayed true and the list on the right was
 * missing people until the next reconnect
 */
type Known = { connection: number; states: Map<string, State> };
let clients = new WeakMap<object, Known>();

/** How long Stoat asked to wait (ms), when this error is its "too fast" answer */
function retryAfter(error: unknown): number | undefined {
  let body = error;
  if (typeof error === "string") {
    try {
      body = JSON.parse(error);
    } catch {
      return undefined;
    }
  }
  const wait = (body as { retry_after?: unknown } | null)?.retry_after;
  return typeof wait === "number" && wait >= 0 ? wait : undefined;
}

/** After a failure that wasn't "too fast": try again after this, not at once */
const FAILED_WAIT_MS = 10_000;
/**
 * Tried again by itself this many times: someone staying in the channel kept
 * a list without who is offline
 */
const RETRIES = 5;

/**
 * Fetch the server's members unless this connection already has them
 * @param excludeOffline online members only (large servers)
 * @returns when done; never rejects (a failure is tried again in a while)
 */
export function syncMembersOnce(
  client: Client,
  server: Server,
  excludeOffline: boolean,
  now: () => number = Date.now,
): Promise<void> {
  let known = clients.get(client);
  if (!known) {
    const fresh: Known = { connection: 0, states: new Map() };
    known = fresh;
    clients.set(client, fresh);
    client.on("connected", () => fresh.connection++);
  }
  const { connection, states } = known;

  let state = states.get(server.id);
  if (!state || state.connection !== connection) {
    state = { connection, failures: 0 };
    states.set(server.id, state);
  }
  if (state.done === "full" || (state.done && excludeOffline))
    return Promise.resolve();
  if (state.running) return state.running;
  if (state.retryAt !== undefined && now() < state.retryAt)
    return Promise.resolve();

  const current = state;
  current.running = server
    .syncMembers(excludeOffline)
    .then(() => {
      current.done = excludeOffline ? "partial" : "full";
      current.retryAt = undefined;
      current.failures = 0;
    })
    .catch((error: unknown) => {
      const wait = retryAfter(error) ?? FAILED_WAIT_MS;
      current.retryAt = now() + wait;
      if (++current.failures > RETRIES) return;
      setTimeout(() => {
        if (known.connection === connection && !client.disposed)
          void syncMembersOnce(client, server, excludeOffline, now);
      }, wait + 50);
    })
    .finally(() => {
      current.running = undefined;
    });
  return current.running;
}

/** Tests only */
export function forgetMemberSyncs() {
  clients = new WeakMap();
}
