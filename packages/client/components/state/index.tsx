import {
  Accessor,
  JSX,
  Show,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onMount,
  useContext,
} from "solid-js";
import { SetStoreFunction, createStore, reconcile } from "solid-js/store";

import { createDateNow } from "@solid-primitives/date";
import equal from "fast-deep-equal";
import localforage from "localforage";

import { LoadingScreen } from "@revolt/ui";
import { SlideDrawer } from "@revolt/ui/components/navigation/SlideDrawer";

import {
  dropPendingWrite,
  dropStrayPendingWrites,
  keepPendingWrite,
  takePendingWrite,
} from "./pendingWrite";

import { AbstractStore, Store } from "./stores";
import { Auth, TypeAuth } from "./stores/Auth";
import { Draft } from "./stores/Draft";
import { Experiments } from "./stores/Experiments";
import { Favourites } from "./stores/Favourites";
import { Keybinds } from "./stores/Keybinds";
import { Layout } from "./stores/Layout";
import { LinkSafety } from "./stores/LinkSafety";
import { Locale } from "./stores/Locale";
import { NotificationOptions } from "./stores/NotificationOptions";
import { Ordering } from "./stores/Ordering";
import { ReleaseNotes } from "./stores/ReleaseNotes";
import { ServerFolders } from "./stores/ServerFolders";
import { Settings } from "./stores/Settings";
import { Sounds } from "./stores/Sounds";
import { Sync } from "./stores/Sync";
import { Theme } from "./stores/Theme";
import { Voice } from "./stores/Voice";

export { ALLOWED_IMAGE_TYPES } from "./stores/Draft";
export type { ResolvedEntry } from "./stores/Ordering";
export type { ServerFolder } from "./stores/ServerFolders";
export type { Sounds, TypeSounds } from "./stores/Sounds";
export { SyncWorker } from "./SyncWorker";

/**
 * Introduce some delay before writing state to disk
 */
const DISK_WRITE_WAIT_MS = 1200;

/**
 * Stores for which we don't want to wait to write to
 */
const IGNORE_WRITE_DELAY = ["auth"];

const LEGACY_STORE = "keyvaluepairs";

const WriteQueue = new Map<string, [NodeJS.Timeout, () => Promise<void>]>();

/**
 * Global application state
 */
export class State {
  // internal data management
  private store: Store;
  private setStore: SetStoreFunction<Store>;
  private db?: LocalForage;
  private dbGlobal: LocalForage;
  /**
   * Konkord: the table of the account that was signed in when this page
   * moved the old version's data to the new tables: it alone may take what
   * that version kept without a table name (see pendingWrite.ts)
   */
  private legacyPendingFor?: string;

  appDrawer;
  setAppDrawer;
  diagDrawer;
  setDiagDrawer;

  /** A reactive Date() that updates once per minute */
  datePerMinute: Accessor<Date> = createDateNow(6e4)[0];

  /** A reactive Date() that updates only when the day changes */
  datePerDay: Accessor<Date> = (() => {
    // Konkord: the clock that ticks once a minute, not one of its own
    // waking the page every second for something nobody reads
    const poll = this.datePerMinute;
    const [get, set] = createSignal();
    createEffect(() => set(poll().getDay()));
    const date = createMemo(() => (get(), new Date()));
    return date;
  })();

  // define all stores
  auth = new Auth(this);
  draft = new Draft(this);
  experiments = new Experiments(this);
  favourites = new Favourites(this);
  keybinds = new Keybinds(this);
  layout = new Layout(this);
  linkSafety = new LinkSafety(this);
  locale = new Locale(this);
  notifications = new NotificationOptions(this);
  ordering = new Ordering(this);
  "server-folders" = new ServerFolders(this);
  "release-notes" = new ReleaseNotes(this);
  settings = new Settings(this);
  sync = new Sync(this);
  theme = new Theme(this);
  voice = new Voice(this);
  sounds = new Sounds(this);

  /**
   * Iterate over all available stores
   * @returns Array of stores
   */
  private iterStores() {
    return (
      Object.keys(this).filter(
        (key) =>
          (this[key as keyof State] as unknown as { _storeHint: boolean })
            ?._storeHint,
      ) as (keyof Store)[]
    ).map((key) => this[key] as AbstractStore<typeof key, Store[typeof key]>);
  }

  /**
   * Generate all store defaults / initial store
   * @returns Defaults object
   */
  private defaults(localOnly = false) {
    const defaults: Partial<Store> = {};

    for (const store of this.iterStores())
      if (!localOnly || !store.global)
        defaults[store.getKey()] = store.default() as never;

    return defaults;
  }

  /**
   * Construct the global application state
   */
  constructor() {
    this.dbGlobal = localforage.createInstance({ storeName: "global" });

    const [store, setStore] = createStore(this.defaults() as Store);
    this.store = store as never;
    this.setStore = setStore;

    // Konkord: a choice made in the last moment before the page goes away
    // (a reload right after a click, the reload into a new version) was
    // still waiting to be written and was lost
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", () => this.flushWrites());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.flushWrites();
      });
    }

    const [ad, setAd] = createSignal<SlideDrawer>();
    this.appDrawer = ad;
    this.setAppDrawer = setAd;

    const [dd, setDd] = createSignal<SlideDrawer>();
    this.diagDrawer = dd;
    this.setDiagDrawer = setDd;
  }

  /**
   * Write some data to the store and disk
   */
  private write = (key: string, global: boolean, ...args: unknown[]) => {
    // Konkord: (what the option was, for a change made before the account
    // said what it has)
    this.sync.aboutToChange(key, args[0]);

    // pass the data to the store
    (this.setStore as (...args: unknown[]) => void)(key, ...args);

    // touch the key if syncable
    this.sync.touchIfSyncable(key, args[0]);

    this.keep(key, global);
  };

  /**
   * Konkord: what the store has, written to disk (not a change: nothing to
   * date as new for the account)
   */
  private keep = (key: string, global: boolean) => {
    const dbLocal = this.db; //Cache in case it changes before timeout

    //Read-only before init
    if (!global && !dbLocal) return;
    const db = global ? this.dbGlobal : dbLocal!,
      qKey = (db.config().storeName || "") + "|" + key;

    const writeFn = async () => {
      // remove from write queue
      WriteQueue.delete(qKey);

      // write the entire key to storage
      const dataStr = JSON.stringify(
        (this.store as Record<string, unknown>)[key],
      );
      await db.setItem(key, JSON.parse(dataStr));
      //Backup for auth
      if (key === "auth") localStorage.setItem(key, dataStr);
      // Konkord: written for real: what was kept for the next page (by this
      // tab or another) is older than this
      if (!WriteQueue.has(qKey)) dropPendingWrite(qKey);

      if (import.meta.env.DEV) console.info(`[store] Wrote ${key} to disk`);
    };

    // remove existing queued task if it exists
    clearTimeout(WriteQueue.get(qKey)?.[0]);

    // queue for writing to disk
    WriteQueue.set(qKey, [
      setTimeout(
        writeFn,
        IGNORE_WRITE_DELAY.includes(key) ? 0 : DISK_WRITE_WAIT_MS,
      ),
      writeFn,
    ]);
  };

  /**
   * Konkord: the tables of the accounts on this device ("@<user id>")
   */
  private accountTables() {
    const { session, saved } = this.store.auth;
    return [...(session ? [session] : []), ...saved].map(
      (each) => `@${each.userId}`,
    );
  }

  /**
   * Konkord: the page is going away (or out of sight): everything still
   * waiting to be written is kept for the next page and written now
   */
  flushWrites() {
    for (const [name, [timer, writeFn]] of [...WriteQueue]) {
      clearTimeout(timer);
      keepPendingWrite(
        name,
        (this.store as Record<string, unknown>)[
          name.slice(name.lastIndexOf("|") + 1)
        ],
      );
      // (a failed write leaves what was kept for the next page)
      writeFn().catch(() => {});
    }
  }

  /**
   * Write data to store / disk and then synchronise it
   */
  set = (key: string, global: boolean, ...args: unknown[]) => {
    // write to store and storage
    this.write(key, global, ...args);

    // run side-effects
    if (import.meta.env.DEV) console.debug("[store] updated data", args[0]);
  };

  /**
   * Get a store's value by its key
   * @param key Store's key
   * @returns Store's value
   */
  get<T extends keyof Store>(key: T): Store[T] {
    return this.store[key];
  }

  /**
   * Hydrate the state from disk and run side-effects.
   * Global should only run on init; Local runs whenever session changes
   */
  async hydrate(global = false) {
    //Wait for write queue to finish
    // Konkord: until it is empty. A write queued while these were being
    // written still names the account before, and a write only reads the
    // data when it runs: left for later, it wrote the next account's data
    // into the table of the one before.
    while ((global || this.db) && WriteQueue.size) {
      const p = [];
      for (const w of [...WriteQueue.values()]) {
        clearTimeout(w[0]);
        p.push(w[1]());
      }
      await Promise.all(p);
    }

    let storeKeys: DOMStringList | undefined;
    if (global) {
      await this.dbGlobal.keys(); //Force localforage to init DB
      storeKeys = (this.dbGlobal as { _dbInfo?: { db?: IDBDatabase } })._dbInfo
        ?.db?.objectStoreNames;

      //Transfer legacy auth to new global store
      if (storeKeys?.contains(LEGACY_STORE)) {
        const oldStore = localforage.createInstance({
          storeName: LEGACY_STORE,
        });
        const oldAuth = (await oldStore.getItem("auth")) as TypeAuth;
        if (oldAuth) await this.dbGlobal.setItem("auth", oldAuth);

        //If session exists, transfer stores
        const ses = oldAuth?.session;
        if (ses) {
          // Konkord: (and what the old version kept for the next page is its)
          this.legacyPendingFor = `@${ses.userId}`;
          const db = localforage.createInstance({
            storeName: `@${ses.userId}`,
          });
          for (const store of this.iterStores())
            if (!store.global) {
              const key = store.getKey(),
                data = await oldStore.getItem(key);
              if (data) await db.setItem(key, data);
            }
        }
        await oldStore.dropInstance();
      }
    } else {
      // Konkord: nothing of the account before goes up as this one
      this.sync.accountChanged();

      //Reset defaults
      // Konkord: replaced, not merged: merged, what the account before had
      // and the defaults don't name (its home page, its optional voice
      // choices) stayed for the next account, and our sync then saved it there
      if (this.db)
        for (const [key, data] of Object.entries(this.defaults(true)))
          this.setStore(key as keyof Store, reconcile(data) as never);

      //If session exists, use session store
      const ses = this.store.auth.session;
      this.db =
        ses && localforage.createInstance({ storeName: `@${ses.userId}` });
    }

    // load all data first
    if (global || this.db)
      for (const store of this.iterStores())
        if (store.global === global) {
          const key = store.getKey();
          const db = store.global ? this.dbGlobal : this.db!;
          // Konkord: what the page before didn't get to write is newer than
          // what is in the database
          const table = db.config().storeName || "";
          const pending = takePendingWrite(
            table + "|" + key,
            table === this.legacyPendingFor ? key : undefined,
          );
          let data =
            (pending as typeof pending | null) ?? (await db.getItem(key));

          //Load auth from backup
          if (!data && key === "auth") {
            const authBack = localStorage.getItem(key);
            if (authBack) data = JSON.parse(authBack);
          }

          if (data) {
            // validate the incoming data
            const cleanData = store.clean(data);
            // write back to disk if it has changed
            // Konkord: compared as it is on disk (JSON: a date is text, a
            // field with nothing in it is left out). Stoat's compares the
            // objects: a store that cleans its dates into Date (favourites)
            // never matched, so every load wrote it again, stamped it as
            // changed now and sent it to the account, over what another
            // device had saved since
            // (and what the page before didn't get to write has its own date
            // on disk, when it was a change for the account)
            this.setStore(key, cleanData);
            if (
              pending !== undefined ||
              !equal(data, JSON.parse(JSON.stringify(cleanData)))
            )
              this.keep(key, store.global);
          }
        }

    // then run side-effects
    for (const store of this.iterStores())
      if (store.global === global) store.hydrate();

    // Konkord: an account's data is loaded: whatever the old version kept
    // was taken above or is nobody's (never the next account's)
    if (!global && this.db) {
      this.legacyPendingFor = undefined;
      dropStrayPendingWrites(this.accountTables(), false);
    }

    // Konkord: with the tables of the accounts that left go the choices kept
    // for them (asked apart from the tables: these are in localStorage)
    if (global)
      dropStrayPendingWrites(this.accountTables(), !!this.legacyPendingFor);

    //Clear old sessions via some hackery
    if (storeKeys) {
      const ses = this.store.auth.session,
        sesNames = [...(ses ? [ses] : []), ...this.store.auth.saved].map(
          (s) => `@${s.userId}`,
        );
      for (const key of storeKeys)
        if (key.indexOf("@") !== -1 && !sesNames.includes(key)) {
          console.warn(`[store] Deleted unused db ${key}`);
          await localforage.dropInstance({ storeName: key });
        }
    }
  }
}

/**
 * State context
 */
const stateContext = createContext<State>(null! as State);

/**
 * Mount state context
 */
export function StateContext(props: { children: JSX.Element }) {
  const state = new State();
  const [ready, setReady] = createSignal(false);

  onMount(async () => {
    try {
      await state.hydrate(true);
    } catch (e) {
      state.auth.globalError = e;
    }
    setReady(true);
  });

  return (
    <stateContext.Provider value={state}>
      <Show when={ready()} fallback={<LoadingScreen withBar />}>
        {props.children}
      </Show>
    </stateContext.Provider>
  );
}

/**
 * Use application state
 */
export function useState() {
  return useContext(stateContext);
}
