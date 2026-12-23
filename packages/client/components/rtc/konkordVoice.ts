import { Accessor, createEffect, createSignal, onCleanup } from "solid-js";
import type { Channel } from "@stoat/lib";

import { CONFIGURATION } from "@revolt/common";
import {
  appOutdated,
  desktopVersion,
  webBuild,
} from "@revolt/common/buildInfo";
import {
  relayActive,
  relayPassDue,
  relayPassGot,
  reloadRefusedPictures,
} from "@revolt/common/lib/stoatRelay";

import { oldEnough } from "./ageCheck";
import {
  type CosmeticBundle,
  type CosmeticItem,
  type CosmeticKit,
  type CosmeticPack,
  type CosmeticSlot,
  type NameStyleItem,
  type Worn,
  bundlesFrom,
  catalogFrom,
  kitFrom,
  nameStylesFrom,
  packsFrom,
  wornFrom,
} from "./cosmeticItems";
import type { DirectResult } from "./directStream";
import {
  cleanLog,
  cleanMessage,
  errorReportsOn,
  noteReportSent,
  reportAllowed,
  usageReportsOn,
} from "./errorReports";

/**
 * Konkord: our own voice infrastructure for allowlisted Stoat servers.
 * Accounts and chat stay on Stoat; voice and screen share for these servers run on our LiveKit,
 * falling back to Stoat's voice whenever ours is unavailable.
 */

export type VoiceProvider = "stoat" | "konkord";

/**
 * Konkord: the same objects for calls and people that didn't change, so the
 * lists showing them keep their rows (each poll used to rebuild every row of
 * every call in the sidebar, avatars included, every 5 s)
 */
export function keepUnchanged(
  previous: Record<string, RoomInfo>,
  next: Record<string, RoomInfo>,
): Record<string, RoomInfo> {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  let changed = Object.keys(previous).length !== Object.keys(next).length;
  const result: Record<string, RoomInfo> = {};
  for (const [id, room] of Object.entries(next)) {
    const before = previous[id];
    if (before && same(before, room)) {
      result[id] = before;
      continue;
    }
    changed = true;
    const people = new Map(before?.participants.map((p) => [p.id, p]));
    result[id] = {
      ...room,
      participants: room.participants.map((person) => {
        const old = people.get(person.id);
        return old && same(old, person) ? old : person;
      }),
    };
  }
  return changed ? result : previous;
}

/**
 * Konkord: a game someone plays (found by the desktop app)
 */
/**
 * Konkord: a soundboard sound someone saved on our server
 */
export type SavedSound = { id: string; name: string; at: number };

/** Konkord: someone who came into a group by an invite */
export type InviteEntry = {
  user: string;
  /** the name they had when they came in (kept if they leave or delete the account) */
  name: string | null;
  /** who made the invite, when it was made in this app */
  inviter: string | null;
  /** the invite maker's username, as Stoat shows it */
  inviterName: string | null;
  code: string | null;
  at: number;
  /** times they left and came back since */
  again: number;
};

/** Konkord: a plan for sale (prices from our server only): the
 * Apoiador, whose amount is the buyer's (`open`), from `cents` up */
export type VipPlan = {
  id: string;
  days: number;
  cents: number;
  /** the amount is the buyer's, from `cents` (the lowest now) to `max` */
  open?: boolean;
  max?: number;
  /** boleto accepted (the year plan) */
  boleto?: boolean;
};

/** Konkord: one's own VIP order */
export type VipOrder = {
  order: string;
  plan: string;
  days: number;
  cents: number;
  created: number;
  status: string;
  paidAt?: number;
  refundable: boolean;
  /** within the 7 days, but the button was used this year: through us */
  refundBySupport?: boolean;
  /** this refund would be the account's second: it stops buying after it */
  refundLast?: boolean;
  /** Konkord: the shop of customizations: what was bought, and its name */
  goods?: ShopGoods;
  title?: string;
};

/** Konkord: a pack or a piece of the profile customizations */
export type ShopGoods =
  | { kind: "pack" | "item" | "bundle"; id: string }
  // (several at once, one payment)
  | { kind: "cart"; lines: { kind: "pack" | "item" | "bundle"; id: string }[] };

export type ActivityGame = {
  key: string;
  name: string;
  steamAppId?: number;
  /** small PNG data URL of the program's icon */
  icon?: string;
  /** Steam header art our gateway found (friends' activity only) */
  cover?: string;
};

/**
 * Konkord: friends' games, now and over the last 7 days
 */
export type FriendsActivity = {
  now: { user: string; game: ActivityGame; since: number }[];
  week: {
    game: ActivityGame;
    ms: number;
    players: { user: string; ms: number }[];
  }[];
  /**
   * Our own week (gateways that know it): playtime of each of the last 7
   * days of our clock, oldest first and today last, and our games
   */
  mine?: { days: number[]; games: { game: ActivityGame; ms: number }[] };
};

/**
 * Who is in a call on our voice server (Stoat doesn't know about these calls)
 */
/**
 * Konkord: someone who left one of our calls this long ago is still taken as
 * moving between calls (their Stoat side may come and go meanwhile)
 */
const JUST_LEFT_MS = 10_000;
/** someone we moved shows in the new call this long at most before their app does */
const MOVE_SHOWN_MS = 8_000;

export type RoomInfo = {
  /** When the call started (ms since epoch) */
  since: number;
  participants: {
    id: string;
    /** Konkord: when they joined (ms since epoch, newer gateways) */
    joinedAt?: number;
    streaming: boolean;
    camera: boolean;
    muted: boolean;
    /** Konkord: only sent by newer gateways */
    deafened?: boolean;
    /** Konkord: streamer ids this person watches (newer gateways) */
    watching?: string[];
  }[];
  /** Stream previews by streamer identity (JPEG data URLs) */
  thumbnails: Record<string, string>;
};

// Konkord: 5 s so someone who dropped leaves the preview quickly (the gateway
// shares a 3 s cache between clients)
const ROOMS_POLL_MS = 5_000;
/** the most channels the gateway looks at in one /rooms (server.mjs) */
const MAX_ROOM_CHANNELS = 50;

/** the rooms of the channels `keep` says yes to */
function only(rooms: Record<string, RoomInfo>, keep: (id: string) => boolean) {
  return Object.fromEntries(Object.entries(rooms).filter(([id]) => keep(id)));
}
/**
 * The same error report (name and text) leaves once in this long: a loop
 * reporting on every turn got its address blocked
 */
const SAME_REPORT_MS = 10 * 60_000;
const reportedAt = new Map<string, number>();
/**
 * Konkord: the gateway holds a /rooms request from an app that is up to date
 * until who is in call changes, for up to 25 s (ROOMS_WAIT_MS there); past
 * this the request is given up
 */
const ROOMS_WAIT_TIMEOUT_MS = 40_000;

/**
 * Konkord: a stream's picture is made only while someone looks at it. An app
 * showing one asks the gateway for that call's pictures (POST /previews),
 * and the asking is what tells the streamer's app to make them (the gateway
 * forgets a look after 30 s). Asked again this often while one is on screen
 * with the window visible
 */
const PREVIEWS_MS = 15_000;
/** A picture just asked for is on its way: the first asks come sooner */
const PREVIEWS_SOON_MS = 2_500;
const PREVIEWS_SOON_ASKS = 4;
/** Every stream of a call (the page of a voice channel), see watchPictures */
const ALL_STREAMS = "*";

/**
 * After leaving a call, hide ourselves from its preview for this long: the
 * gateway caches its room list and LiveKit drops us a moment later
 */
const LEFT_GRACE_MS = 15_000;

type GatewayStatus = "disabled" | "online" | "offline";

const POLL_MS = 15_000;
/** Konkord: a move Stoat asked to wait for: tries in all, longest wait */
const MOVE_TRIES = 3;
const MOVE_MAX_WAIT_MS = 10_000;
/**
 * Konkord: asking for an entry when Stoat asked the account to wait a moment
 * (our server says so with retryAfter): asked again after that wait, this
 * many times at most and for waits up to this long, before the call goes to
 * Stoat's voice server
 */
const TOKEN_TRIES = 3;
const TOKEN_MAX_WAIT_MS = 5_000;
/** Konkord: pause before asking again after a 502 that told no wait */
const TOKEN_HICCUP_WAIT_MS = 1_500;
/**
 * Konkord: pause before asking again when our server says "too many
 * requests" (moved between calls over and over): it is up, going to Stoat's
 * voice server would only take the person away from the others
 */
const TOKEN_LIMITED_WAIT_MS = 4_000;
const REQUEST_TIMEOUT_MS = 5000;

/** Konkord: see answersNow */
const ANSWERS_NOW_MS = 3000;

/**
 * Healthy checks in a row before the gateway counts as online again after an outage,
 * so a flapping server doesn't bounce everyone between providers
 */
const ONLINE_AFTER = 2;

/**
 * Client side backoff after this client failed to use our voice server
 * (e.g. its network blocks our ports while the gateway still reports healthy)
 */
const BACKOFF_START_MS = 30_000;
const BACKOFF_MAX_MS = 10 * 60_000;

/**
 * The gateway receives the Stoat session token, only talk to it over HTTPS (or locally)
 */
function gatewayUrl(raw?: string) {
  if (!raw) return;
  try {
    const url = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) {
      return url.href.replace(/\/+$/, "");
    }
  } catch {
    // fall through
  }
  console.error("[konkord] VITE_KONKORD_VOICE_URL must be an https URL");
}

/** Konkord: this app is older than our voice server takes */
export class UpdateRequiredError extends Error {}

class KonkordVoiceGateway {
  readonly url = gatewayUrl(CONFIGURATION.KONKORD_VOICE_URL);

  /** Konkord: too old for this server, see ForceUpdate */
  updateRequired: Accessor<"site" | "desktop" | undefined>;
  #setUpdateRequired: (value: "site" | "desktop" | undefined) => void;

  status: Accessor<GatewayStatus>;
  #setStatus: (status: GatewayStatus) => void;

  #healthyChecks = 0;
  #everOnline = false;
  #pollGen = 0;
  #polling?: Promise<void>;
  /**
   * Konkord: resolves once the first /status answered (or failed)
   */
  #firstPoll?: Promise<void>;
  /**
   * Konkord: channels where the gateway refused us a token (no permission,
   * not a voice channel): their calls stay on Stoat for this session
   */
  #denied: Accessor<ReadonlySet<string>>;
  #setDenied: (denied: ReadonlySet<string>) => void;

  cooling: Accessor<boolean>;
  #setCooling: (cooling: boolean) => void;
  #backoff = BACKOFF_START_MS;
  #cooldownTimer?: ReturnType<typeof setTimeout>;

  rooms: Accessor<Record<string, RoomInfo>>;
  #setRooms: (rooms: Record<string, RoomInfo>) => void;
  /** the calls as last given, before #withMoves */
  #told: Record<string, RoomInfo> = {};
  /** people moved by us, on their way (see #expectMove) */
  #moving = new Map<
    string,
    { to: string; until: number; person: RoomInfo["participants"][number] }
  >();
  /** who left one of our calls lately, until when (see inOurCalls) */
  #justLeft: Accessor<ReadonlyMap<string, number>>;
  #setJustLeft: (left: ReadonlyMap<string, number>) => void;
  #watchedRooms = new Map<string, number>();
  /**
   * Konkord: our conversations
   * (DMs, group conversations) whose calls are watched so a call starting
   * there rings at once (IncomingCall.tsx), asked even with the app out of
   * sight; `calls` has each answer about them
   */
  #callRooms: string[] = [];
  calls: Accessor<{
    channels: string[];
    rooms: Record<string, RoomInfo>;
  }>;
  #setCalls: (calls: {
    channels: string[];
    rooms: Record<string, RoomInfo>;
  }) => void;
  #roomsSoon?: ReturnType<typeof setTimeout>;
  /** The /rooms request on its way, held by the gateway until something changes */
  #roomsRequest?: AbortController;
  /** The gateway's name for the answer we have (its `state`) */
  #roomsKnown = "";
  /**
   * Konkord: the stream pictures, by call then streamer, of the calls whose
   * previews are on screen (see PREVIEWS_MS)
   */
  #previews: Accessor<Record<string, Record<string, string>>>;
  #setPictures: (previews: Record<string, Record<string, string>>) => void;
  /** How many things show each stream's picture, by call then streamer */
  #shownPictures = new Map<string, Map<string, number>>();
  #previewsTimer?: ReturnType<typeof setTimeout>;
  #previewsSoon = 0;
  #previewsAsking = false;
  #previewsAgain = false;
  /** Who streams in the calls whose previews are on screen, as last seen */
  #previewStreams = "";
  /** A gateway from before The pictures come inside /rooms */
  #previewsInRooms = false;
  #left = new Map<string, { identity: string; until: number }>();
  #getAuthHeader?: () => [string, string];

  /**
   * Konkord: the age check (birth date told once, calls from 14), undefined
   * until our server answered
   */
  age: Accessor<AgeInfo | undefined>;
  #setAge: (age: AgeInfo | undefined) => void;
  /** Konkord: something asked for the birth date (e.g. joining a call) */
  askAge: Accessor<boolean>;
  setAskAge: (ask: boolean) => void;

  constructor() {
    const [updateRequired, setUpdateRequired] = createSignal<
      "site" | "desktop" | undefined
    >();
    this.updateRequired = updateRequired;
    this.#setUpdateRequired = setUpdateRequired;
    const [age, setAge] = createSignal<AgeInfo>();
    this.age = age;
    this.#setAge = setAge;
    const [askAge, setAskAge] = createSignal(false);
    this.askAge = askAge;
    this.setAskAge = setAskAge;
    const [status, setStatus] = createSignal<GatewayStatus>(
      this.url ? "offline" : "disabled",
    );
    this.status = status;
    this.#setStatus = setStatus;

    const [cooling, setCooling] = createSignal(false);
    this.cooling = cooling;
    this.#setCooling = setCooling;

    const [denied, setDenied] = createSignal<ReadonlySet<string>>(new Set());
    this.#denied = denied;
    this.#setDenied = setDenied;

    const [rooms, setRooms] = createSignal<Record<string, RoomInfo>>({});
    this.rooms = rooms;
    this.#setRooms = (next) => {
      this.#told = next;
      const shown = this.#withMoves(next);
      this.#noteLeft(rooms(), shown);
      setRooms(shown);
    };
    const [justLeft, setJustLeft] = createSignal<ReadonlyMap<string, number>>(
      new Map(),
    );
    this.#justLeft = justLeft;
    this.#setJustLeft = setJustLeft;
    const [calls, setCalls] = createSignal<{
      channels: string[];
      rooms: Record<string, RoomInfo>;
    }>({ channels: [], rooms: {} });
    this.calls = calls;
    this.#setCalls = setCalls;
    const [previews, setPictures] = createSignal<
      Record<string, Record<string, string>>
    >({});
    this.#previews = previews;
    this.#setPictures = setPictures;

    if (this.url && typeof window !== "undefined") {
      this.#firstPoll = this.poll();
      setInterval(() => void this.poll(), POLL_MS);
      // Konkord: with a request already held by the gateway this does nothing
      setInterval(() => void this.pollRooms(false), ROOMS_POLL_MS);
      window.addEventListener("online", () => void this.poll());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        void this.pollRooms();
        if (this.#shownPictures.size) this.#askPicturesSoon();
      });
    }
  }

  private poll(immediate = false): Promise<void> {
    if (this.#polling) return this.#polling;
    this.#polling = this.#poll(immediate).finally(() => {
      this.#polling = undefined;
    });
    return this.#polling;
  }

  /**
   * @param immediate online after one healthy check (the user asked to retry)
   */
  async #poll(immediate: boolean) {
    const gen = this.#pollGen;
    void this.keepRelayPass();

    try {
      const response = await fetch(`${this.url}/status`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);

      const body = (await response.json()) as {
        online?: unknown;
        minBuild?: unknown;
        minDesktop?: unknown;
      };

      // Results from before a markOffline() don't count as healthy checks
      if (gen !== this.#pollGen) return;

      // Konkord: too old for this server, see ForceUpdate
      this.#setUpdateRequired(appOutdated(body));

      if (body.online !== true) {
        this.markOffline();
        return;
      }

      this.#healthyChecks++;
      if (
        immediate ||
        !this.#everOnline ||
        this.#healthyChecks >= ONLINE_AFTER
      ) {
        this.#everOnline = true;
        // Konkord: failures during an outage (e.g. a gateway update) say
        // nothing about now: come back right away, not after a long backoff
        if (this.status() === "offline") {
          clearTimeout(this.#cooldownTimer);
          this.#setCooling(false);
          this.#backoff = BACKOFF_START_MS;
        }
        this.#setStatus("online");
      }
    } catch {
      this.markOffline();
    }
  }

  /**
   * Konkord: wait (briefly) for the first status, so a call joined right after
   * opening the app doesn't land on Stoat while ours is up
   */
  async ready(timeoutMs = 1500) {
    if (!this.#firstPoll) return;
    await Promise.race([
      this.#firstPoll,
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  /**
   * Konkord: whether the gateway hasn't refused us this channel
   */
  allowed(channelId?: string) {
    return !!channelId && !this.#denied().has(channelId);
  }

  /**
   * Konkord: whether our voice server answers right now, without changing
   * what the app thinks of it (a call that lost its link asks before moving
   * to Stoat's: answering, the trouble was on the way here)
   */
  async answersNow(timeoutMs = ANSWERS_NOW_MS) {
    if (!this.url) return false;
    try {
      const response = await fetch(`${this.url}/status`, {
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { online?: unknown };
      return body.online === true;
    } catch {
      return false;
    }
  }

  /**
   * Konkord: our voice server just answered (answersNow): online again now,
   * without the checks in a row or the wait after a failure
   */
  confirmOnline() {
    if (!this.url) return;
    clearTimeout(this.#cooldownTimer);
    this.#setCooling(false);
    this.#backoff = BACKOFF_START_MS;
    this.#healthyChecks = ONLINE_AFTER;
    this.#everOnline = true;
    this.#setStatus("online");
  }

  /**
   * Mark our voice server as unavailable until it passes health checks again
   */
  markOffline() {
    if (!this.url) return;
    this.#pollGen++;
    this.#healthyChecks = 0;
    this.#setStatus("offline");
  }

  /**
   * This client failed to use our voice server, avoid it for a while (exponential backoff)
   */
  reportFailure() {
    if (!this.url) return;
    clearTimeout(this.#cooldownTimer);
    this.#setCooling(true);
    this.#cooldownTimer = setTimeout(
      () => this.#setCooling(false),
      this.#backoff,
    );
    this.#backoff = Math.min(this.#backoff * 2, BACKOFF_MAX_MS);
  }

  /**
   * Konkord: our voice server is full: not a failure (no growing wait), but the
   * call that went to Stoat isn't moved straight back, which only left and
   * joined over and over while it stayed full
   */
  reportFull() {
    if (!this.url) return;
    clearTimeout(this.#cooldownTimer);
    this.#setCooling(true);
    this.#cooldownTimer = setTimeout(
      () => this.#setCooling(false),
      FULL_WAIT_MS,
    );
  }

  /**
   * The user asked to try our voice server again: forget earlier failures and
   * check it right away
   */
  async retryNow() {
    if (!this.url) return;
    clearTimeout(this.#cooldownTimer);
    this.#setCooling(false);
    this.#backoff = BACKOFF_START_MS;
    this.#setDenied(new Set());
    // a poll already running may predate the server coming back, check again
    await this.#polling;
    await this.poll(true);
  }

  /**
   * This client has been in a stable call on our voice server
   */
  reportSuccess() {
    this.#backoff = BACKOFF_START_MS;
  }

  /**
   * Session used for room previews and thumbnails
   */
  setAuth(getAuthHeader: () => [string, string]) {
    this.#getAuthHeader = getAuthHeader;
  }

  #session() {
    const [header, token] = this.#getAuthHeader?.() ?? [];
    return header === "X-Session-Token" && token ? token : undefined;
  }

  /**
   * Konkord: another account takes over this page with no reload (Stoat's
   * account switching, or signing out and in): what was known about the one
   * before is forgotten: its age answer, the channels our server refused it,
   * its Konkord role, the session passes were asked for. Answers still on
   * their way for the account before are left out (see the session checks).
   */
  accountChanged() {
    this.#setAge(undefined);
    this.#setDenied(new Set());
    this.#passSession = undefined;
    this.#setPictures({});
  }

  #askingPass = false;
  /** The session the client controller asked a pass for (it has an account) */
  #passSession?: string;

  /**
   * Konkord: going through our server to reach Stoat, the pictures and files
   * need a pass (see relayPassDue); asked on each opening (the client
   * controller, before connecting), then on the regular check twice a day
   * @param session the session being logged in with, else the current one
   * @param now on opening: even with one asked recently (the cookie may be
   *   gone, or our server's key changed)
   */
  async keepRelayPass(session?: string, now = false) {
    const token = session || this.#session();
    if (!this.url || !token) return;
    // the regular check only renews for a session the controller asked one
    // for: while signing up there's no account yet, Stoat refuses the session
    // and our server would then refuse it for a minute, right as the new
    // account connects
    // (noted before the "already asking" check: with the account changing
    // while one is asked, the renewals must follow the new session)
    if (now) this.#passSession = token;
    else if (token !== this.#passSession) return;
    if (this.#askingPass) return;
    if (now ? !relayActive() : !relayPassDue()) return;
    this.#askingPass = true;
    try {
      const response = await fetch(`${this.url}/relay-pass`, {
        method: "POST",
        redirect: "error",
        credentials: "same-origin",
        headers: { "X-Session-Token": token },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) {
        relayPassGot();
        // the saved messages may have shown before it came (the first time
        // through us): their pictures were refused, and a picture doesn't try
        // again by itself
        reloadRefusedPictures();
      }
    } catch {
      // asked again on the next check
    } finally {
      this.#askingPass = false;
    }
  }

  /**
   * Konkord: ask our server for the user's birth date and whether they may
   * join calls
   */
  async loadAge() {
    const token = this.#session();
    if (!this.url || !token) return;
    try {
      const response = await fetch(`${this.url}/age`, {
        redirect: "error",
        headers: { "X-Session-Token": token },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return;
      const age = parseAge(await response.json());
      // (the account changed while asking: not this one's answer)
      if (this.#session() === token) this.#setAge(age);
    } catch {
      // unknown for now: our server checks again when joining a call
    }
  }

  /**
   * Konkord: answer the age question from the birth date ("YYYY-MM-DD"). The
   * date stays on this device: our server only hears yes or no
   */
  async saveBirthdate(birthdate: string) {
    const allowed = oldEnough(birthdate, this.age()?.minimum ?? 14);
    if (allowed === undefined) throw new Error("invalid date");
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/age`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ allowed }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 409) {
      await this.loadAge();
      throw new Error("no corrections left");
    }
    if (!response.ok) throw new Error(`age ${response.status}`);
    const age = parseAge(await response.json());
    if (this.#session() === token) this.#setAge(age);
    return age;
  }

  /**
   * Konkord: a screen share that didn't start, as an error report
   */
  reportCapture(details: {
    name?: string;
    message?: string;
    surface?: string;
    audio: boolean;
    appAudio: boolean;
  }) {
    if (!errorReportsOn()) return;
    this.reportError({
      ...details,
      kind: details.surface === "stream" ? "encode" : "capture",
      message: cleanMessage(details.message),
    });
  }

  /**
   * Konkord: the app's log, sent by hand from the settings (cleaned here and
   * again on the server)
   * @returns the code to pass on to whoever asked for it; "limit" when
   * enough were sent for a day; undefined when it didn't go
   */
  async sendLog(text: string): Promise<string | undefined> {
    const token = this.#session();
    if (!this.url || !token) return undefined;
    try {
      const response = await fetch(`${this.url}/stats/log`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": token,
        },
        body: JSON.stringify({
          text: cleanLog(text),
          app: desktopVersion() ?? "web",
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.status === 429) return "limit";
      if (!response.ok) return undefined;
      const code = (await response.json())?.code;
      return typeof code === "string" && /^[A-Z2-9]{6}$/.test(code)
        ? code
        : undefined;
    } catch {
      return undefined;
    }
  }

  /** Konkord: whether a report can leave now (our server, signed in) */
  canReport() {
    return !!this.url && !!this.#session();
  }

  /**
   * Konkord: an error report (see errorReports.ts): nothing about the person
   */
  reportError(details: { kind?: unknown; name?: unknown; message?: unknown }) {
    // the person's choice: everything, only what broke, or nothing
    if (!reportAllowed(typeof details.name === "string" ? details.name : ""))
      return;
    const token = this.#session();
    if (!this.url || !token) return;
    // (a stream's health is counted every time: how often each kind shows)
    if (!/^Stream(Health|Stuck)$/.test(String(details.name))) {
      const same = `${String(details.name)}|${String(details.message)}`;
      const last = reportedAt.get(same);
      if (last !== undefined && Date.now() - last < SAME_REPORT_MS) return;
      reportedAt.set(same, Date.now());
    }
    const sent = JSON.stringify({
      ...details,
      app: desktopVersion() ?? "web",
      build: webBuild.commit,
    });
    noteReportSent(sent);
    void fetch(`${this.url}/stats/error`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: sent,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {});
  }

  /**
   * Konkord: anonymous counts (no address, nothing about who): a direct
   * stream link that worked or failed, or a network test verdict
   */
  async #count(kind: "direct" | "network", body: object) {
    if (!usageReportsOn()) return;
    const token = this.#session();
    if (!this.url || !token) return;
    const sent = JSON.stringify(body);
    noteReportSent(`${kind} ${sent}`);
    await fetch(`${this.url}/stats/${kind}`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: sent,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {});
  }

  /**
   * Konkord: soundboard sounds saved by these users (people in the call)
   */
  async listSounds(users: string[]): Promise<Record<string, SavedSound[]>> {
    const token = this.#session();
    if (!this.url || !token || !users.length) return {};
    const response = await fetch(`${this.url}/sounds/list`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ users: users.slice(0, 50) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`sounds ${response.status}`);
    const body = await response.json();
    const result: Record<string, SavedSound[]> = {};
    for (const user of users) {
      const list = body?.sounds?.[user];
      if (!Array.isArray(list)) continue;
      result[user] = list.filter(
        (s): s is SavedSound =>
          typeof s?.id === "string" &&
          /^[A-Za-z0-9_-]{16}$/.test(s.id) &&
          typeof s?.name === "string",
      );
    }
    return result;
  }

  /**
   * Konkord: profile customizations these people wear (cosmetics.ts asks in
   * batches); people wearing nothing are left out
   */
  async listCosmetics(users: string[]): Promise<Record<string, Worn>> {
    const token = this.#session();
    if (!this.url || !token || !users.length) return {};
    const response = await fetch(`${this.url}/cosmetics/list`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ users: users.slice(0, 100) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`cosmetics ${response.status}`);
    const body = await response.json();
    const result: Record<string, Worn> = {};
    for (const user of users) {
      const worn = wornFrom(body?.cosmetics?.[user]);
      if (worn) result[user] = worn;
    }
    // Konkord: who is VIP now, for the star after the name
    const vip = new Set(Array.isArray(body?.vip) ? body.vip : []);
    for (const user of users)
      if (vip.has(user)) result[user] = { ...result[user], vip: true };
    return result;
  }

  /**
   * Konkord: who changed what they wear after `since` (the server's clock,
   * from its last answer; 0 the first time). reset: forget everything known
   */
  async cosmeticsChanges(
    since: number,
  ): Promise<{ now: number; users: string[]; reset: boolean }> {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/cosmetics/changes`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ since }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`cosmetics changes ${response.status}`);
    const body = await response.json();
    const users = Array.isArray(body?.users)
      ? (body.users as unknown[]).filter(
          (id): id is string => typeof id === "string" && id.length <= 40,
        )
      : [];
    return {
      now: Number.isFinite(body?.now) ? Number(body.now) : 0,
      users,
      reset: body?.reset === true,
    };
  }

  /** Konkord: what there is (and what I may use), what I wear, am I VIP */
  async cosmeticsCatalog(): Promise<{
    items: CosmeticItem[];
    /** the name in an animated colour (no picture) */
    nameStyles: NameStyleItem[];
    /** each theme a pack with all its pieces (none from an older server) */
    packs: CosmeticPack[];
    mine: Worn;
    vip: boolean;
    /** free for now: anything goes on; what I wear when charging starts stays mine */
    free: boolean;
    /** packs and pieces can be bought here by this account (the shop is open) */
    selling: boolean;
    /** a category, everything (none from an older server) */
    bundles: CosmeticBundle[];
    /** pieces of my choice at one price (none from an older server) */
    kit?: CosmeticKit;
    /** the VIP's discount in the shop, in percent (0: none) */
    discount: number;
    /** this account pays the VIP's price now */
    discounted: boolean;
  }> {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/cosmetics/catalog`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: "{}",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`cosmetics ${response.status}`);
    const body = await response.json();
    const items = catalogFrom(body?.items);
    return {
      items,
      nameStyles: nameStylesFrom(body?.items),
      packs: packsFrom(body?.packs),
      mine: wornFrom(body?.mine) ?? {},
      vip: !!body?.vip,
      free: body?.free === true,
      selling: body?.selling === true,
      bundles: bundlesFrom(body?.bundles),
      kit: kitFrom(body?.kit),
      discount:
        Number.isInteger(body?.discount) &&
        body.discount > 0 &&
        body.discount <= 90
          ? body.discount
          : 0,
      discounted: body?.discounted === true,
    };
  }

  /**
   * Konkord: put on (an item id; for the card, its colour) or take off
   * (null) what goes in a slot
   */
  async wearCosmetic(
    slot: CosmeticSlot | "namestyle" | "cardcolor",
    item: string | null,
  ): Promise<Worn> {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/cosmetics/wear`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ slot, item }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`cosmetics ${response.status}`);
    return wornFrom((await response.json())?.mine) ?? {};
  }

  /**
   * Konkord: save a soundboard sound (audio file as base64)
   */
  async addSound(name: string, audio: string): Promise<SavedSound> {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/sounds/add`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ name, audio }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 3),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(body?.error ?? `sounds ${response.status}`);
    return body.sound as SavedSound;
  }

  /**
   * Konkord: the call games this account keeps on our server (game id ->
   * the game as the app wrote it). `user`: the account meant (the server
   * refuses if the session is of another)
   */
  async listGames(user: string): Promise<Record<string, string>> {
    const games = (await this.#games("list", { user })).games;
    if (typeof games !== "object" || games === null)
      throw new Error("games: no list");
    return Object.fromEntries(
      Object.entries(games).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  }

  /** Konkord: keep a call game on our server */
  async saveGame(user: string, id: string, game: string) {
    await this.#games("save", { user, id, game });
  }

  /** Konkord: forget call games on our server (ended, or taken out of them) */
  async removeGames(user: string, ids: string[]) {
    await this.#games("remove", { user, ids });
  }

  async #games(path: string, body: object) {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/games/${path}`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`games ${response.status}`);
    return (await response.json().catch(() => ({}))) as {
      games?: Record<string, unknown>;
    };
  }

  /**
   * Konkord: delete one of your soundboard sounds
   */
  async removeSound(id: string) {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/sounds/remove`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`sounds ${response.status}`);
  }

  /**
   * Konkord: buying VIP. Everything goes through our server, which asks
   * Mercado Pago itself; the app only ever opens Mercado Pago's page
   */
  async #pay<T>(path: string, body: object = {}): Promise<T> {
    const token = this.#session();
    if (!this.url || !token) throw new Error("not signed in");
    const response = await fetch(`${this.url}/pay/${path}`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(answer?.error ?? `pay ${response.status}`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return answer as T;
  }

  /** Plans for sale; none while buying is off (or not open to this account) */
  async vipPlans(): Promise<VipPlan[]> {
    try {
      const { plans } = await this.#pay<{ plans?: VipPlan[] }>("plans");
      return (plans ?? []).filter(
        (p) =>
          typeof p?.id === "string" &&
          Number.isInteger(p.days) &&
          Number.isInteger(p.cents),
      );
    } catch {
      return [];
    }
  }

  /** A new order: the Mercado Pago page to pay it */
  async vipOrder(plan: string, cents?: number) {
    const answer = await this.#pay<{ order: string; url: string }>("order", {
      plan,
      // (the Apoiador: the amount chosen; our server checks it)
      ...(cents === undefined ? {} : { cents }),
    });
    // (only Mercado Pago's own page is ever opened)
    if (
      !/^https:\/\/(www|sandbox)\.mercadopago\.com\.br\//.test(
        answer?.url ?? "",
      )
    )
      throw new Error("unexpected payment page");
    return answer;
  }

  /**
   * Konkord: a new order for a pack or a piece of the profile
   * customizations (the price is our server's): the Mercado Pago page to pay
   */
  async shopOrder(goods: ShopGoods) {
    const answer = await this.#pay<{
      order: string;
      url: string;
      /** what our server charges (a server before 27/11 doesn't say) */
      cents?: number;
    }>("order", {
      goods:
        goods.kind === "cart"
          ? {
              kind: "cart",
              lines: goods.lines.map((line) => ({
                kind: line.kind,
                id: line.id,
              })),
            }
          : { kind: goods.kind, id: goods.id },
    });
    // (only Mercado Pago's own page is ever opened)
    if (
      !/^https:\/\/(www|sandbox)\.mercadopago\.com\.br\//.test(
        answer?.url ?? "",
      )
    )
      throw new Error("unexpected payment page");
    return answer;
  }

  vipOrderStatus(order: string) {
    return this.#pay<VipOrder>("status", { order });
  }

  vipHistory() {
    return this.#pay<{ orders: VipOrder[]; until: number }>("history");
  }

  vipRefund(order: string) {
    return this.#pay<VipOrder>("refund", { order });
  }

  /**
   * Konkord: where a saved soundboard sound is played from
   */
  soundUrl(user: string, id: string) {
    return this.url
      ? `${this.url}/sounds/file/${encodeURIComponent(user)}/${encodeURIComponent(id)}`
      : undefined;
  }

  /**
   * Konkord: get the Konkord role in the Konkord servers we are in (their
   * channels show only to it); true once our server answered
   */
  async claimMember(): Promise<{ ok: boolean; starter?: string }> {
    const token = this.#session();
    if (!this.url || !token) return { ok: false };
    try {
      const response = await fetch(`${this.url}/member`, {
        method: "POST",
        redirect: "error",
        headers: { "X-Session-Token": token },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return { ok: false };
      const body = (await response.json().catch(() => ({}))) as {
        starter?: unknown;
      };
      // the starter group's invite, handed out once per account
      const starter =
        typeof body.starter === "string" &&
        /^[A-Za-z0-9]{4,32}$/.test(body.starter)
          ? body.starter
          : undefined;
      return { ok: true, starter };
    } catch {
      return { ok: false };
    }
  }

  reportDirect(result: DirectResult & { kind: "stream" | "camera" }) {
    return this.#count("direct", result);
  }

  reportNetwork(verdict: string) {
    return this.#count("network", { verdict });
  }

  /**
   * Konkord: the age check before joining a call: asked now if not known
   * yet (right after opening the app), at most a few seconds
   */
  async ensureAge() {
    if (!this.url || this.age()) return;
    await Promise.race([
      this.loadAge(),
      new Promise((resolve) => setTimeout(resolve, REQUEST_TIMEOUT_MS)),
    ]);
  }

  /**
   * Konkord: whether this user may join calls: yes while our server can't
   * be asked (it checks again on its own calls), no without a birth date
   */
  callsAllowed() {
    if (!this.url) return true;
    const age = this.age();
    return !age || age.allowed;
  }

  /**
   * Keep a call preview up to date while something shows it; returns a release function
   */
  watchRoom(channelId: string) {
    // (a conversation already asked about for its ring (#callRooms) makes
    // the same question: the gateway would hold it with no change and the
    // screen wait up to 25 s for that call)
    if (!this.#watchedRooms.has(channelId)) this.#roomsKnown = "";
    this.#watchedRooms.set(
      channelId,
      (this.#watchedRooms.get(channelId) ?? 0) + 1,
    );
    clearTimeout(this.#roomsSoon);
    this.#roomsSoon = setTimeout(() => void this.pollRooms(), 300);

    return () => {
      const count = (this.#watchedRooms.get(channelId) ?? 1) - 1;
      if (count > 0) this.#watchedRooms.set(channelId, count);
      else this.#watchedRooms.delete(channelId);
    };
  }

  /**
   * Konkord: the pictures of a call's streams are on screen (the page of a
   * voice channel: all of them; a stream not being watched in the call: that
   * one, by its streamer): they are asked for while this lasts, which is
   * what makes those streamers' apps make them, and no other's; returns a
   * release function
   */
  watchPictures(channelId: string, streamerId = ALL_STREAMS) {
    let streams = this.#shownPictures.get(channelId);
    if (!streams) this.#shownPictures.set(channelId, (streams = new Map()));
    streams.set(streamerId, (streams.get(streamerId) ?? 0) + 1);
    this.#askPicturesSoon();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const streams = this.#shownPictures.get(channelId);
      if (!streams) return;
      const count = (streams.get(streamerId) ?? 1) - 1;
      if (count > 0) streams.set(streamerId, count);
      else streams.delete(streamerId);
      if (!streams.size) this.#shownPictures.delete(channelId);
      // (the next round forgets the pictures nothing shows any more; not
      // now, something else may be about to show them)
      if (!this.#shownPictures.size) this.#askPicturesIn(PREVIEWS_MS);
    };
  }

  /**
   * Konkord: the latest picture of each stream in a call, by streamer; only
   * of who is streaming right now. Empty unless something asked for them
   * (see watchPictures)
   */
  previewsOf(channelId: string): Record<string, string> {
    const room = this.room(channelId);
    const pictures: Record<string, string> = {};
    if (!room) return pictures;
    const asked = this.#previews()[channelId];
    for (const participant of room.participants) {
      if (!participant.streaming) continue;
      // (a gateway from before sends them with the call)
      const picture =
        asked?.[participant.id] ?? room.thumbnails?.[participant.id];
      if (picture) pictures[participant.id] = picture;
    }
    return pictures;
  }

  #streamersOf(channelId: string) {
    return (
      this.room(channelId)
        ?.participants.filter((participant) => participant.streaming)
        .map((participant) => participant.id) ?? []
    );
  }

  #askPicturesIn(ms: number) {
    clearTimeout(this.#previewsTimer);
    this.#previewsTimer = setTimeout(() => void this.#askPictures(), ms);
  }

  #askPicturesSoon() {
    this.#previewsSoon = PREVIEWS_SOON_ASKS;
    this.#askPicturesIn(300);
  }

  /** Someone started or stopped streaming in a call whose previews show */
  #checkPreviewStreams() {
    if (!this.#shownPictures.size) return;
    // (of the streams shown: someone else starting one is no news here)
    const streams = [...this.#shownPictures]
      .map(
        ([channelId, shown]) =>
          `${channelId}:${this.#streamersOf(channelId).filter(
            (id) => shown.has(ALL_STREAMS) || shown.has(id),
          )}`,
      )
      .join(";");
    if (streams === this.#previewStreams) return;
    this.#previewStreams = streams;
    this.#askPicturesSoon();
  }

  /**
   * Konkord: one round of asking for the pictures on screen, then the next
   * (see PREVIEWS_MS). Stops with nothing showing them or the window out of
   * sight (minimized, another tab): a stream nobody looks at makes none
   */
  async #askPictures() {
    // (one round at a time: asked for during one, the next comes right
    // after it, e.g. another call's page opened meanwhile)
    if (this.#previewsAsking) {
      this.#previewsAgain = true;
      return;
    }
    this.#previewsAgain = false;
    const shown = [...this.#shownPictures];
    if (!shown.length) {
      this.#previewStreams = "";
      if (Object.keys(this.#previews()).length) this.#setPictures({});
      return;
    }
    const token = this.#session();
    // (back on screen starts it again, see the constructor)
    if (!this.url || document.hidden || this.#previewsInRooms) return;
    if (!token) return this.#askPicturesIn(PREVIEWS_MS);

    const before = this.#previews();
    const next: Record<string, Record<string, string>> = {};
    let missing = false;
    this.#previewsAsking = true;
    try {
      await Promise.all(
        shown.map(async ([channelId, streams]) => {
          const every = streams.has(ALL_STREAMS);
          const streamers = this.#streamersOf(channelId).filter(
            (id) => every || streams.has(id),
          );
          if (!streamers.length) return;
          const kept = before[channelId];
          try {
            const response = await fetch(`${this.url}/previews`, {
              method: "POST",
              redirect: "error",
              headers: {
                "Content-Type": "application/json",
                "X-Session-Token": token,
              },
              // (a gateway from before 24/11/2026 afternoon takes no
              // names: it answers with every stream of the call)
              body: JSON.stringify(
                every
                  ? { channel: channelId }
                  : { channel: channelId, streams: streamers },
              ),
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (response.status === 404) this.#previewsInRooms = true;
            if (!response.ok) {
              if (kept) next[channelId] = kept;
              return;
            }
            const body = (await response.json()) as {
              thumbnails?: Record<string, unknown>;
            };
            const pictures: Record<string, string> = {};
            for (const id of streamers) {
              const picture = body.thumbnails?.[id];
              if (typeof picture === "string") pictures[id] = picture;
              else missing = true;
            }
            const same =
              kept &&
              Object.keys(kept).length === Object.keys(pictures).length &&
              Object.keys(pictures).every((id) => kept[id] === pictures[id]);
            next[channelId] = same ? kept : pictures;
          } catch {
            // the pictures we have stay
            if (kept) next[channelId] = kept;
          }
        }),
      );
    } finally {
      this.#previewsAsking = false;
    }
    // (another account took over meanwhile: not its pictures)
    if (this.#session() !== token) return this.#askPicturesIn(300);

    const changed =
      Object.keys(before).length !== Object.keys(next).length ||
      Object.keys(next).some((id) => before[id] !== next[id]);
    if (changed) this.#setPictures(next);

    if (this.#previewsAgain) this.#askPicturesIn(300);
    else if (missing && this.#previewsSoon > 0) {
      this.#previewsSoon--;
      this.#askPicturesIn(PREVIEWS_SOON_MS);
    } else this.#askPicturesIn(PREVIEWS_MS);
  }

  /**
   * Konkord: whether someone is looking at the pictures of this call's
   * streams, for the app of someone streaming. The gateway holds the
   * question until someone is (25 s at most)
   * @returns undefined when it couldn't be asked
   */
  async previewWanted(
    channelId: string,
    signal?: AbortSignal,
  ): Promise<{ wanted: boolean; held: boolean } | undefined> {
    const token = this.#session();
    if (!this.url || !token || signal?.aborted) return;
    // (asked once: each refused request counts against this address there)
    if (this.#previewsInRooms) return { wanted: true, held: false };

    const request = new AbortController();
    const giveUp = () => request.abort();
    const timeout = setTimeout(giveUp, ROOMS_WAIT_TIMEOUT_MS);
    signal?.addEventListener("abort", giveUp, { once: true });
    try {
      const response = await fetch(`${this.url}/thumbnail/wanted`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": token,
        },
        body: JSON.stringify({ channel: channelId }),
        signal: request.signal,
      });
      // a gateway from before Every picture is wanted, as it was
      if (response.status === 404) {
        this.#previewsInRooms = true;
        return { wanted: true, held: false };
      }
      if (!response.ok) return;
      const body = (await response.json()) as {
        wanted?: unknown;
        held?: unknown;
      };
      return { wanted: body.wanted === true, held: body.held === true };
    } catch {
      return;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", giveUp);
    }
  }

  /**
   * Konkord: the conversations whose calls ring when they
   * start (see #callRooms); the same ones again change nothing
   */
  watchCalls(channelIds: string[]) {
    const same =
      channelIds.length === this.#callRooms.length &&
      channelIds.every((id) => this.#callRooms.includes(id));
    if (same) return;
    this.#callRooms = [...channelIds];
    clearTimeout(this.#roomsSoon);
    this.#roomsSoon = setTimeout(() => void this.pollRooms(), 300);
  }

  /**
   * Fetch call previews again soon (after joining or leaving a call)
   */
  refreshRooms() {
    clearTimeout(this.#roomsSoon);
    this.#roomsSoon = setTimeout(() => void this.pollRooms(), 500);
  }

  /**
   * We just left the call in this channel: drop ourselves from its preview now
   * and keep doing so until the gateway catches up
   */
  markLeft(channelId: string, identity: string) {
    this.#left.set(channelId, { identity, until: Date.now() + LEFT_GRACE_MS });
    this.#setRooms(this.#withoutLeft(this.rooms()));
    // once more after the gateway's cache expired
    setTimeout(() => void this.pollRooms(), 4000);
  }

  #withoutLeft(rooms: Record<string, RoomInfo>) {
    const now = Date.now();
    let result = rooms;
    for (const [channelId, { identity, until }] of this.#left) {
      if (until < now) {
        this.#left.delete(channelId);
        continue;
      }
      const room = result[channelId];
      if (!room?.participants.some((p) => p.id === identity)) continue;
      const participants = room.participants.filter((p) => p.id !== identity);
      result = { ...result };
      if (participants.length) {
        result[channelId] = { ...room, participants };
      } else {
        delete result[channelId];
      }
    }
    return result;
  }

  /**
   * Preview of the call in a channel on our voice server, if any
   */
  room(channelId: string): RoomInfo | undefined {
    return this.rooms()[channelId];
  }

  /**
   * Konkord (someone moved to another call showed for a while
   * with the "on another voice server" mark): every Konkordh app in a call
   * is also in that channel's call on Stoat's server (stoatBridge.ts), and
   * that side leaves and arrives at its own pace. Someone in one of our
   * calls, or in one a moment ago (moving, switching), is no one "only on
   * Stoat": their Stoat side is that copy
   */
  inOurCalls(userId: string) {
    return (
      Object.values(this.rooms()).some((room) =>
        room.participants.some((p) => p.id === userId),
      ) || (this.#justLeft().get(userId) ?? 0) > Date.now()
    );
  }

  /** who left our calls in this change: in transit for JUST_LEFT_MS */
  #noteLeft(before: Record<string, RoomInfo>, after: Record<string, RoomInfo>) {
    const still = new Set(
      Object.values(after).flatMap((room) => room.participants.map((p) => p.id)),
    );
    const gone = Object.values(before)
      .flatMap((room) => room.participants.map((p) => p.id))
      .filter((id) => !still.has(id));
    if (!gone.length) return;
    const now = Date.now();
    const next = new Map(
      [...this.#justLeft()].filter(([, until]) => until > now),
    );
    for (const id of gone) next.set(id, now + JUST_LEFT_MS);
    this.#setJustLeft(next);
    // (after it, whoever is still only on Stoat's side shows, marked)
    setTimeout(
      () =>
        this.#setJustLeft(
          new Map(
            [...this.#justLeft()].filter(([, until]) => until > Date.now()),
          ),
        ),
      JUST_LEFT_MS + 50,
    );
  }

  /**
   * Konkord: who brought whom (the voice server keeps it for the group's
   * moderators): an invite made in this app, its page opened, or an entry
   * into a group by one. Never in the way: a failure only loses the note
   */
  inviteNote(
    action: "created" | "opened" | "joined",
    body: { code: string; group?: string },
  ) {
    const token = this.#session();
    if (!this.url || !token || !body.code) return;
    fetch(`${this.url}/invites/${action}`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {});
  }

  /**
   * Konkord: a group's entries by invite, newest first (only for whoever may
   * see its audit log); null when the voice server can't say
   */
  async inviteLog(group: string): Promise<InviteEntry[] | null> {
    const token = this.#session();
    if (!this.url || !token) return null;
    try {
      const response = await fetch(`${this.url}/invites/log`, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-Session-Token": token },
        body: JSON.stringify({ group }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const { entries } = (await response.json()) as { entries?: InviteEntry[] };
      return Array.isArray(entries) ? entries : null;
    } catch {
      return null;
    }
  }

  /**
   * Konkord: send someone in a call on our voice server to another call of
   * the same group (whoever asks needs Move Members, like on Stoat); their
   * app is told and switches by itself
   * @returns "ok", "denied" (no permission, or they can't join that call)
   * or "error" (network, not in a call any more)
   */
  async moveMember(
    userId: string,
    channelId: string,
  ): Promise<"ok" | "denied" | "error"> {
    const result = await this.#memberAction("move", userId, channelId);
    if (result === "ok") this.#expectMove(userId, channelId);
    return result;
  }

  /**
   * Konkord: the gateway took the
   * move; the person's app switches calls in a second or two, and only then
   * would the list show it. Shown in the new call now, until the gateway
   * says so too (or MOVE_SHOWN_MS passed: their app never went)
   */
  #expectMove(userId: string, channelId: string) {
    const person = Object.values(this.rooms())
      .flatMap((room) => room.participants)
      .find((p) => p.id === userId);
    if (!person) return;
    this.#moving.set(userId, {
      to: channelId,
      until: Date.now() + MOVE_SHOWN_MS,
      person,
    });
    this.#setRooms(this.rooms());
    // (not a new question: the gateway may hold it 25 s while nothing changed;
    // back to what it said last)
    setTimeout(() => this.#setRooms(this.#told), MOVE_SHOWN_MS + 50);
  }

  /**
   * Someone we moved out of this call, while their app is still in it (the
   * call we are in lists them from the call itself: shown in the new one only)
   */
  movingAway(channelId: string, userId: string) {
    // (read for the change: #expectMove sets the rooms again)
    this.rooms();
    const move = this.#moving.get(userId);
    return !!move && move.to !== channelId && move.until > Date.now();
  }

  /** Someone we moved into this call, before their app is in it */
  movingInto(channelId: string) {
    const now = Date.now();
    return (this.rooms()[channelId]?.participants ?? []).filter((p) => {
      const move = this.#moving.get(p.id);
      return move?.to === channelId && move.until > now;
    });
  }

  /** the people being moved, shown where they are going */
  #withMoves(rooms: Record<string, RoomInfo>) {
    let result = rooms;
    const now = Date.now();
    for (const [userId, { to, until, person: before }] of this.#moving) {
      const there = result[to]?.participants.some((p) => p.id === userId);
      const elsewhere = Object.entries(result).filter(
        ([id, room]) =>
          id !== to && room.participants.some((p) => p.id === userId),
      );
      // (the gateway shows them there and nowhere else: done)
      if (until < now || (there && !elsewhere.length)) {
        this.#moving.delete(userId);
        if (until < now) continue;
      }
      if (!elsewhere.length && there) continue;
      // (between the two calls the gateway lists them nowhere: as they were)
      const person =
        result[to]?.participants.find((p) => p.id === userId) ??
        elsewhere[0]?.[1].participants.find((p) => p.id === userId) ??
        before;
      result = { ...result };
      for (const [id, room] of elsewhere) {
        const participants = room.participants.filter((p) => p.id !== userId);
        if (participants.length) result[id] = { ...room, participants };
        else delete result[id];
      }
      if (!there) {
        const room = result[to];
        result[to] = room
          ? { ...room, participants: [...room.participants, person] }
          : { since: now, participants: [person], thumbnails: {} };
      }
    }
    return result;
  }

  /**
   * Konkord: take
   * someone out of a call on our voice server (whoever asks needs Move
   * Members on that call, like on Stoat); their app doesn't rejoin by itself
   * @returns "ok", "denied" (no permission) or "error" (network, not in that
   * call any more)
   */
  async disconnectMember(
    userId: string,
    channelId: string,
  ): Promise<"ok" | "denied" | "error"> {
    return this.#memberAction("disconnect", userId, channelId);
  }

  async #memberAction(
    path: "move" | "disconnect",
    userId: string,
    channelId: string,
  ): Promise<"ok" | "denied" | "error"> {
    const token = this.#session();
    if (!this.url || !token) return "error";
    // Konkord: Stoat allows each account 5 member lookups per 10 s; the
    // gateway passes on how long it asked to wait, and a moderator moving
    // people in a row waits instead of seeing an error
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(`${this.url}/${path}`, {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            "X-Session-Token": token,
          },
          body: JSON.stringify({ user: userId, channel: channelId }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.ok) return "ok";
        if (response.status === 403) return "denied";
        const wait = (
          (await response.json().catch(() => undefined)) as
            | { retryAfter?: unknown }
            | undefined
        )?.retryAfter;
        if (
          attempt >= MOVE_TRIES ||
          typeof wait !== "number" ||
          wait > MOVE_MAX_WAIT_MS
        )
          return "error";
        await new Promise((done) => setTimeout(done, wait + 150));
      } catch {
        return "error";
      }
    }
  }

  /**
   * Konkord: who is in the calls on screen. The gateway answers when that
   * changes (see ROOMS_WAIT_TIMEOUT_MS), so one request stays open instead of
   * one every 5 s; each answer starts the next. The 5 s timer only starts one
   * when none is on its way (first time, after an error, back on screen) and
   * is the whole mechanism against a gateway that doesn't hold.
   * @param restart Ask again now, dropping the request on its way (the
   * channels on screen changed, we joined or left a call)
   */
  private async pollRooms(restart = true) {
    const token = this.#session();
    if (!this.url || !token) return;
    // (out of sight only the conversations' calls, which ring: the rest is
    // what the screen shows)
    const shown = !document.hidden;
    const watched = shown ? [...this.#watchedRooms.keys()] : [];
    const calls = this.#callRooms.filter((id) => !watched.includes(id));
    const channels = [...watched, ...calls].slice(0, MAX_ROOM_CHANNELS);
    if (!channels.length) return;

    if (this.#roomsRequest) {
      if (!restart) return;
      this.#roomsRequest.abort();
    }
    const request = (this.#roomsRequest = new AbortController());
    const timeout = setTimeout(() => request.abort(), ROOMS_WAIT_TIMEOUT_MS);
    const known = this.#roomsKnown;
    let again = false;

    try {
      const response = await fetch(`${this.url}/rooms`, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": token,
        },
        // Konkord: `previews: false`: the stream pictures stay out of this
        // answer (asked for by themselves while on screen, see
        // watchPictures), and a new picture is no change in who is in call
        // (not said to a gateway from before, see #previewsInRooms: should
        // the new one come while this page is open, it goes on sending the
        // pictures here, as to an app from before)
        body: JSON.stringify(
          this.#previewsInRooms
            ? { channels, known }
            : { channels, known, previews: false },
        ),
        signal: request.signal,
      });
      if (!response.ok) return;
      const body = (await response.json()) as {
        rooms?: Record<string, RoomInfo>;
        state?: string;
        held?: boolean;
      };
      if (this.#roomsRequest !== request) return;
      const answer = body.rooms ?? {};
      if (shown)
        this.#setRooms(
          keepUnchanged(
            this.rooms(),
            this.#withoutLeft(only(answer, (id) => watched.includes(id))),
          ),
        );
      const asked = channels.filter((id) => this.#callRooms.includes(id));
      if (asked.length)
        this.#setCalls({
          channels: asked,
          rooms: only(answer, (id) => asked.includes(id)),
        });
      this.#roomsKnown = body.state ?? "";
      this.#checkPreviewStreams();
      // something new, or the gateway held us: straight to the next one.
      // An old or full gateway answers at once: the 5 s timer asks again
      again = !!body.state && (body.state !== known || body.held === true);
    } catch {
      // keep the last known previews
    } finally {
      clearTimeout(timeout);
      if (this.#roomsRequest === request) this.#roomsRequest = undefined;
    }
    if (again) void this.pollRooms(false);
  }

  /**
   * Share a small preview of our screen share with people who can see the channel
   */
  async uploadThumbnail(channelId: string, image: string) {
    const token = this.#session();
    if (!this.url || !token) return;

    await fetch(`${this.url}/thumbnail`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify({ channel: channelId, image }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }

  /**
   * Whether the given Stoat server's calls use Konkord voice (every
   * group's, wherever it was created: one call with Stoat's app, see
   * stoatBridge.ts)
   */
  enabled(serverId?: string) {
    return !!this.url && !!serverId;
  }

  /**
   * Konkord: whether this channel's calls are ours. A call between people
   * (a DM, a group conversation) is, like a Konkord group's
   */
  enabledFor(channel?: { type?: string; serverId?: string }) {
    if (!channel) return false;
    return channel.type === "DirectMessage" || channel.type === "Group"
      ? !!this.url
      : this.enabled(channel.serverId);
  }

  /**
   * Whether this channel's calls currently run on Konkord voice
   */
  activeFor(channel?: { type?: string; serverId?: string }) {
    return (
      this.enabledFor(channel) && this.status() === "online" && !this.cooling()
    );
  }

  /**
   * Whether calls in the given Stoat server currently run on Konkord voice
   */
  active(serverId?: string) {
    return (
      this.enabled(serverId) && this.status() === "online" && !this.cooling()
    );
  }

  /**
   * Ask the gateway for a LiveKit token, proving who we are with the Stoat session
   */
  async token(
    channelId: string,
    [header, sessionToken]: [string, string],
    renew = false,
    /** Konkord: false once this entry is no longer wanted (another call) */
    stillWanted: () => boolean = () => true,
  ): Promise<{ url: string; token: string }> {
    if (header !== "X-Session-Token" || !sessionToken) {
      throw new Error("Konkord voice requires a user session");
    }

    const ask = () =>
      fetch(`${this.url}/token`, {
        method: "POST",
        // Never replay the session token to another host
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Session-Token": sessionToken,
          // Konkord: the voice server takes apps down to a minimum version
          ...(webBuild.date ? { "X-Konkord-Build": webBuild.date } : {}),
          ...(desktopVersion()
            ? { "X-Konkord-Desktop": desktopVersion()! }
            : {}),
        },
        // Konkord: a renewal (see state.tsx) takes us out of no other call
        body: JSON.stringify({
          channel: channelId,
          ...(renew ? { renew: true } : {}),
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    let response = await ask();
    for (
      let attempt = 1;
      (response.status === 502 || response.status === 429) &&
      attempt < TOKEN_TRIES;
      attempt++
    ) {
      const wait = // (neither is read again below)
        (
          (await response.json().catch(() => undefined)) as
            | { retryAfter?: unknown }
            | undefined
        )?.retryAfter;
      // Konkord: Stoat slow or failing for a moment (no wait told): asked
      // once more after a short pause before the call goes to Stoat's voice
      // server
      const pause =
        wait === undefined && response.status === 429
          ? TOKEN_LIMITED_WAIT_MS
          : wait === undefined && attempt === 1
            ? TOKEN_HICCUP_WAIT_MS
            : typeof wait === "number" && wait >= 0 && wait <= TOKEN_MAX_WAIT_MS
              ? wait + 150
              : undefined;
      if (pause === undefined) break;
      await new Promise((done) => setTimeout(done, pause));
      // (the account changed meanwhile: not asked for the other one)
      if (this.#session() !== sessionToken) break;
      // (another call picked meanwhile: an entry asked now would take the
      // person out of that one, our server leaves the other calls)
      if (!stillWanted()) throw new Error("Entry no longer wanted");
      response = await ask();
    }

    // Konkord: our server is full: this new call starts on Stoat's (calls
    // already running here still take people), not a server failure
    if (response.status === 503) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (body.error === "Voice server full") throw new VoiceServerFullError();
    }

    // Konkord: this app is too old (the next /status says what to do)
    if (response.status === 426) {
      void this.#poll(true);
      throw new UpdateRequiredError();
    }

    // Konkord: no birth date told, or under the minimum age
    if (response.status === 428) {
      void this.loadAge();
      throw new AgeRequiredError();
    }

    if (!response.ok) {
      // refused for good (permissions, not a voice channel, session): don't
      // keep moving a working Stoat call back here after every cooldown
      // (not when the account changed while asking: refused to the other one)
      if (
        (response.status === 401 || response.status === 403) &&
        this.#session() === sessionToken
      ) {
        this.#setDenied(new Set([...this.#denied(), channelId]));
      }
      throw new Error(`Konkord voice gateway returned ${response.status}`);
    }

    const body = (await response.json()) as { url?: unknown; token?: unknown };
    if (typeof body.url !== "string" || typeof body.token !== "string") {
      throw new Error("Konkord voice gateway returned an invalid response");
    }

    return { url: body.url, token: body.token };
  }

  /**
   * Konkord: tell friends what we're playing (null when nothing)
   * @param forget Also delete our past games (sharing turned off)
   */
  async postActivity(game: ActivityGame | null, forget = false) {
    const token = this.#session();
    if (!this.url || !token) return;

    const response = await fetch(`${this.url}/activity`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      body: JSON.stringify(forget ? { game, forget } : { game }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`activity: ${response.status}`);
  }

  /**
   * Konkord: what these friends play now and played in the last 7 days (the
   * gateway only answers for real friends)
   */
  async friendsActivity(friends: string[]) {
    const token = this.#session();
    if (!this.url || !token) return;

    const response = await fetch(`${this.url}/activity/friends`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Session-Token": token },
      // tz: minutes our clock is ahead of UTC, for our own week day by day
      body: JSON.stringify({
        friends,
        tz: -new Date().getTimezoneOffset(),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return;
    return (await response.json()) as FriendsActivity;
  }
}

export const konkordVoice = new KonkordVoiceGateway();

export type AgeInfo = {
  /** answered the age question (our server doesn't keep the date) */
  told: boolean;
  minimum: number;
  allowed: boolean;
  /** Corrections of a wrong date still allowed */
  correctionsLeft: number;
};

function parseAge(body: unknown): AgeInfo | undefined {
  const value = body as Partial<AgeInfo> | null;
  if (!value || typeof value.allowed !== "boolean") return;
  return {
    told: value.told === true,
    minimum: typeof value.minimum === "number" ? value.minimum : 14,
    allowed: value.allowed,
    correctionsLeft:
      typeof value.correctionsLeft === "number" ? value.correctionsLeft : 0,
  };
}

/**
 * Konkord: the voice server refused a call until the birth date is told
 * (or the person is under the minimum age)
 */
const FULL_WAIT_MS = 60_000;

export class VoiceServerFullError extends Error {
  constructor() {
    super("Konkord voice server full");
  }
}

export class AgeRequiredError extends Error {
  constructor() {
    super("Birth date needed to join calls");
  }
}

/**
 * Konkord: preview of the call in a channel (who is there, streams, since when),
 * kept up to date while the calling component is mounted
 */
export function useKonkordRoom(channel: () => Channel) {
  createEffect(() => {
    const target = channel();
    if (!konkordVoice.enabledFor(target)) return;
    onCleanup(konkordVoice.watchRoom(target.id));
  });

  return () => {
    const target = channel();
    return konkordVoice.enabledFor(target)
      ? konkordVoice.room(target.id)
      : undefined;
  };
}

/**
 * Konkord: the latest picture of each stream in a channel's call (by
 * streamer), asked for while the calling component is mounted: looking is
 * what makes the streamers' apps make them. Use with useKonkordRoom (who
 * streams comes from the call's preview)
 * @param streamer Only this person's stream is shown (none given: every
 * stream of the call), so the other streamers' apps make no picture for it
 */
export function useStreamPictures(
  channel: () => Channel,
  streamer?: () => string,
) {
  createEffect(() => {
    const target = channel();
    if (!konkordVoice.enabledFor(target)) return;
    onCleanup(konkordVoice.watchPictures(target.id, streamer?.()));
  });

  return () => konkordVoice.previewsOf(channel().id);
}
