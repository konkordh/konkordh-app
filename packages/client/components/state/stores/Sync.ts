import isEqual from "lodash.isequal";
import { batch, createSignal, untrack } from "solid-js";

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

/** Konkord: a save that failed is sent again this long after */
export const SAVE_AGAIN_MS = 30_000;

/** a plain copy, apart from the store */
const copy = (value: unknown) =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

/** the options that hold an entry per person */
const PEOPLE_LISTS = ["konkord:people_audio", "konkord:cameras_seen"];

const isList = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Konkord: the account's value of an option with what changed here over it: a
 * list by person (muted, volumes) takes only the people that changed
 * @param account The account's value
 * @param before Ours before the change
 * @param now Ours
 */
export function withChange(account: unknown, before: unknown, now: unknown) {
  if (!isList(account) || !isList(now)) return copy(now);
  const was = isList(before) ? before : {};
  const next = { ...account };
  for (const id of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (isEqual(was[id], now[id])) continue;
    if (id in now) next[id] = copy(now[id]);
    else delete next[id];
  }
  return next;
}

export interface TypeSynchronisation {
  revision: Record<SynchronisedStores, number>;
  /**
   * Konkord: options changed here while the account hadn't answered, as they
   * were before, and the date of the copy they were changed on: only these
   * changes win over the account's (on disk: the page may be opened again
   * before the answer)
   */
  early?: { since: number; before: Record<string, unknown> };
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
   * Konkord: which connection (and account) this is: an answer that comes
   * after the next one began is not for it
   */
  #connection = 0;

  /**
   * Konkord: whether the account said what it has since we connected. Until
   * then nothing goes up: Stoat slow to answer, the first click on the page
   * sent this device's old copy over what was chosen on another one (people
   * muted, volumes, people hidden: all gone)
   */
  #answered = createSignal(false);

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
    this.#blockSync.clear();
    this.#syncQueue.clear();
    this.disconnected();
  }

  /**
   * Konkord: another device may change the account's settings from now on
   * without us knowing: wait for its answer again (see #answered)
   */
  disconnected() {
    this.#connection++;
    this.#answered[1](false);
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
      early: undefined,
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
      early:
        typeof input.early?.since === "number" && isList(input.early.before)
          ? { since: input.early.since, before: input.early.before }
          : undefined,
    };
  }

  /**
   * Synchronise data into store
   * @param client Client
   */
  async initialSync(client: Client) {
    const connection = this.#connection;
    const response = await client.api.post("/sync/settings/fetch", {
      keys: STORE_KEYS.map(remoteKey),
    });
    // Konkord: the account was switched, or the connection lost, while we
    // waited
    if (connection !== this.#connection) return;

    for (const remote in response) {
      const key = localKey(remote);
      if (!key) continue;
      const [ts, data] = response[remote];
      // Konkord: one that can't be read doesn't hold the others
      try {
        this.merge(ts, key, data);
      } catch (error) {
        console.warn("[konkord] settings:", key, error);
      }
    }
    if (this.get().early) this.set("early", undefined);
    this.#answered[1](true);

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
    const connection = this.#connection;
    try {
      await client.api.post("/sync/settings/set", payload);
    } catch (error) {
      // Konkord: refused or lost with the connection up, the change stayed
      // only on this device: it goes back to the queue in a while. (Changed
      // again since, or a newer one came from the account: that one counts.
      // Connected again since: initialSync compares both)
      console.warn("[konkord] settings not saved", error);
      setTimeout(() => {
        if (connection !== this.#connection) return;
        for (const key of keys)
          if (this.ts(key) === ts) this.#syncQueue.add(key);
      }, SAVE_AGAIN_MS);
    }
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
   * Konkord: one option is about to change (see #early)
   * @param key Store key
   * @param part The option (anything else: the whole store, not a choice)
   */
  aboutToChange(key: string, part: unknown) {
    if (key !== "settings" || typeof part !== "string" || isDeviceKey(part))
      return;
    untrack(() => {
      if (this.#answered[0]()) return;
      const early = this.get().early;
      if (early && part in early.before) return;
      const settings = this.state.get("settings") as Record<string, unknown>;
      // (null: nothing chosen; undefined wouldn't stay on disk)
      const before = copy(settings[part]) ?? null;
      if (early) this.set("early", "before", part, before as never);
      else
        this.set("early", {
          since: this.ts("settings") ?? 0,
          before: { [part]: before },
        });
    });
  }

  /**
   * Update timestamp for key
   * @param key Key
   * @param part What changed in it (nothing: all of it)
   */
  touchIfSyncable(key: string, part?: unknown) {
    if (STORE_KEYS.includes(key as SynchronisedStores)) {
      // Konkord: this device's own answer isn't a change for the account (it
      // dated the whole old copy as new)
      if (key === "settings" && typeof part === "string" && isDeviceKey(part))
        return;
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

    // Konkord: an empty list of people isn't saved: gone from a newer copy,
    // everyone in it is back to normal
    const theirs = parsed as Record<string, unknown>;
    const local = this.state.get(key) as Record<string, unknown>;
    const early = key === "settings" ? this.get().early : undefined;
    if (key === "settings" && ts > (early?.since ?? this.ts(key) ?? 0))
      for (const list of PEOPLE_LISTS) if (local[list]) theirs[list] ??= {};

    // Konkord: the account's copy is newer than the one changed here before
    // it answered: the account's, with just those changes over it
    if (early && ts > early.since) {
      const changes = Object.fromEntries(
        Object.entries(early.before).map(([name, before]) => [
          name,
          withChange(theirs[name], before, local[name]),
        ]),
      );
      this.set("early", {
        since: ts,
        before: Object.fromEntries(
          Object.keys(early.before).map((name) => [
            name,
            copy(theirs[name]) ?? null,
          ]),
        ),
      });
      this.#blockSync.add(key);
      this.state.set(key, this.state[key].global, { ...theirs, ...changes });
      this.touch(key);
      return;
    }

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
   * Konkord: whether what is in the queue may go up now (see #answered)
   */
  get canSave() {
    return this.#answered[0]() && this.shouldSync;
  }

  /**
   * Whether there are items in queue to sync
   */
  get shouldSync() {
    return this.#syncQueue.values().next().done === false;
  }
}
