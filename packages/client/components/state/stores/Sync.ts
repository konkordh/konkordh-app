import isEqual from "lodash.isequal";
import { batch } from "solid-js";

import { ReactiveSet } from "@solid-primitives/set";
import { Client } from "@stoat/lib";

import { desktopLog } from "@revolt/common/lib/desktopLog";

import { State } from "..";

import { AbstractStore, SYNCED_KEYS, SyncedStore } from ".";
import { TypeNotificationOptions } from "./NotificationOptions";
import { TypeOrdering } from "./Ordering";
import { TypeReleaseNotes } from "./ReleaseNotes";

// Konkord: Stoat's synced stores (SYNCED_KEYS, each an AbstractSyncedStore)
// plus two of ours, which stay plain stores: they go to the account under
// names of our own (REMOTE_KEYS) and keep this device's keys (keepDeviceKeys),
// so this file does the cleaning and comparing itself
type SynchronisedStores = keyof SyncedStore | "theme" | "settings";

const STORE_KEYS: SynchronisedStores[] = [
  ...SYNCED_KEYS,
  // Konkord: the theme and the app's options follow the account, so a new
  // computer or a new address of the app (each keeps its own storage)
  // starts with them instead of the defaults
  "theme",
  "settings",
];

/**
 * Konkord: whether notifications are allowed is the browser's answer on this
 * device: following the account, a phone without notifications turned them off
 * on the PC, with no button to turn them back on
 */
const isDeviceKey = (key: string) => key.startsWith("notifications:");

export function withoutDeviceKeys(store: string, value: unknown) {
  if (store !== "settings" || !value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !isDeviceKey(key)),
  );
}

export function keepDeviceKeys(
  store: string,
  incoming: Record<string, unknown>,
  local: Record<string, unknown> | undefined,
) {
  if (store !== "settings" || !incoming || typeof incoming !== "object")
    return incoming;
  const kept = Object.fromEntries(
    Object.entries(local ?? {}).filter(([key]) => isDeviceKey(key)),
  );
  return { ...(withoutDeviceKeys(store, incoming) as object), ...kept };
}

/**
 * Konkord: our stores are saved on the account under names of our own, so
 * they never meet a key another Stoat client uses with another shape
 */
const REMOTE_KEYS: Partial<Record<SynchronisedStores, string>> = {
  theme: "konkord_theme",
  settings: "konkord_settings",
};

const remoteKey = (key: SynchronisedStores) => REMOTE_KEYS[key] ?? key;

const localKey = (remote: string) =>
  STORE_KEYS.find((key) => remoteKey(key) === remote);

export interface TypeSynchronisation {
  revision: Record<SynchronisedStores, number>;
}

/**
 * Synchronisation orchestration
 */
export class Sync extends AbstractStore<"sync", TypeSynchronisation> {
  /**
   * Block sync for remote updates
   */
  #blockSync: Set<SynchronisedStores>;

  /**
   * Keys that need to be synced out
   */
  #syncQueue: ReactiveSet<SynchronisedStores>;

  /**
   * Konkord: how many times an account's data was loaded in this page
   */
  #accountLoads = 0;

  /**
   * Construct store
   * @param state State
   */
  constructor(state: State) {
    super(state, "sync");
    this.#blockSync = new Set();
    this.#syncQueue = new ReactiveSet();
  }

  /**
   * Konkord: an account's data is about to be loaded in this page, in place
   * of another's (Stoat's account switching, with no reload). What waited to
   * go up was the account before's: sent now, it took this account's copy
   * (untouched, maybe old, maybe the defaults) and saved it as new over what
   * the account has. And an answer still on its way is the old account's.
   * (The change that waited is not lost: its date is on disk with the
   * account, newer than the account's copy or with nothing on the account
   * yet, so it goes up when the account is back: see initialSync.)
   */
  accountChanged() {
    this.#accountLoads++;
    this.#blockSync.clear();
    this.#syncQueue.clear();
  }

  /**
   * Hydrate external context
   */
  hydrate(): void {}

  /**
   * Generate default values
   */
  default(): TypeSynchronisation {
    return {
      revision: {
        favourites: 0,
        ordering: 0,
        notifications: 0,
        "release-notes": 0,
        "server-folders": 0,
        theme: 0,
        settings: 0,
      },
    };
  }

  /**
   * Validate the given data to see if it is compliant and return a compliant object
   */
  clean(input: Partial<TypeSynchronisation>): TypeSynchronisation {
    return {
      revision: Object.keys(input.revision ?? {})
        .filter((key) => STORE_KEYS.includes(key as SynchronisedStores))
        .filter((key) => input.revision?.[key as SynchronisedStores])
        .reduce(
          (d, k) => ({ ...d, [k]: input.revision?.[k as SynchronisedStores] }),
          {} as TypeSynchronisation["revision"],
        ),
    };
  }

  /**
   * Synchronise data into store
   * @param client Client
   */
  async initialSync(client: Client) {
    const account = this.#accountLoads;
    const response = await client.api.post("/sync/settings/fetch", {
      keys: STORE_KEYS.map(remoteKey),
    });
    // Konkord: the account was switched while we waited (see accountChanged)
    if (account !== this.#accountLoads) return;

    for (const remote in response) {
      const key = localKey(remote);
      if (!key) continue;
      const [ts, data] = response[remote];
      this.merge(ts, key, data);
    }

    // Konkord: choices made before they followed the account (or while
    // offline) go up once, unless they are just the defaults. (Also one
    // already dated here that the account doesn't have: changed for the
    // first time and the account switched, or the page closed, before it
    // went up. Skipped for having a date, it never went up.)
    for (const key of STORE_KEYS) {
      if (
        !(remoteKey(key) in response) &&
        !isEqual(this.state.get(key), this.state[key].default())
      ) {
        this.touch(key);
      }
    }

    // Konkord: the volume, mute and such chosen per person on
    // this device join the account's (they follow it from now on)
    this.state.voice.adoptLegacyPeople();
  }

  /**
   * Send data to remote
   * @param client Client
   */
  async save(client: Client) {
    // find all keys for sync
    // Konkord: spread (no iterator helpers before Safari 18.4)
    const keys = [...this.#syncQueue.keys()];

    // due to API constraints, merge ts down
    const ts = +new Date();

    // generate payload
    const payload = keys.reduce(
      (d, k) => ({
        ...d,
        [remoteKey(k)]: JSON.stringify(withoutDeviceKeys(k, this.state.get(k))),
      }),
      {
        timestamp: ts,
      },
    );

    // apply new ts and remove all of the keys
    batch(() =>
      keys.forEach((key) => {
        this.set("revision", key, ts);
        this.#syncQueue.delete(key);
      }),
    );

    if (keys.includes("theme")) desktopLog("theme sent to the account");

    // send data to the server
    await client.api.post("/sync/settings/set", payload);
  }

  /**
   * Get revision for key
   * @param key Key
   * @returns Revision timestamp
   */
  private ts(key: SynchronisedStores) {
    return this.get().revision[key];
  }

  /**
   * Update timestamp for key
   * @param key Key
   */
  touch(key: SynchronisedStores) {
    if (this.#blockSync.has(key)) {
      this.#blockSync.delete(key);
      return;
    }

    this.set("revision", key, +new Date());
    this.#syncQueue.add(key);
  }

  /**
   * Update timestamp for key
   * @param key Key
   */
  touchIfSyncable(key: string) {
    if (STORE_KEYS.includes(key as SynchronisedStores)) {
      this.touch(key as SynchronisedStores);
    }
  }

  /**
   * Merge data
   * @param ts Timestamp
   * @param key Store key
   * @param data Data to merge
   */
  merge(ts: number, key: SynchronisedStores, data: string) {
    if (import.meta.env.DEV)
      console.info(`[sync] merge ${key} at ${ts} with`, data);

    const parsed = this.state[key].clean(
      keepDeviceKeys(
        key,
        JSON.parse(data),
        this.state.get(key) as Record<string, unknown>,
      ),
    );
    if (!this.ts(key) || ts > this.ts(key)) {
      // if ts is newer or this value does not exist on the local store, hydrate the store with it
      // Konkord: the look changing by itself shows in the desktop log
      if (key === "theme" && !isEqual(this.state.get(key), parsed))
        desktopLog(
          `theme from the account (saved ${new Date(ts).toISOString()}, ours ${this.ts(key) ? new Date(this.ts(key)).toISOString() : "none"})`,
        );
      this.set("revision", key, ts);
      this.#blockSync.add(key);
      this.state.set(key, this.state[key].global, parsed);
    } else if (ts !== this.ts(key)) {
      // if ts is old, trigger write to synchronise to remote, but only if the data has been updated
      if (
        !isEqual(
          this.state.get(key),
          parsed as TypeOrdering & TypeNotificationOptions & TypeReleaseNotes,
        )
      ) {
        this.touch(key);
      }
    }
  }

  /**
   * Consume client events
   * @param event Update event
   */
  consumeEvent(event: Record<string, [number, string]>) {
    for (const remote in event) {
      const key = localKey(remote);
      if (key) {
        const [ts, data] = event[remote];
        this.merge(ts, key, data);
      }
    }
  }

  /**
   * Whether there are items in queue to sync
   */
  get shouldSync() {
    return this.#syncQueue.values().next().done === false;
  }
}
