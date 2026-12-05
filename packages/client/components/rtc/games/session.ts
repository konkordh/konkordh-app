/**
 * Konkord: games inside a call, without a game server. The app of one player
 * (the host, normally whoever started the game) applies the moves and sends
 * the game to everyone in the call over LiveKit data messages; the others
 * watch, or ask the host to play when they may. Every player keeps a copy on
 * the device and on our server (games.mjs), so a game survives anyone
 * dropping out and can be continued later. (Until 02/12 the copy was in
 * their Stoat Saved Notes: Stoat's app showed it as notes, and Stoat's rules
 * don't allow its servers as storage. Those move to our server once.)
 */
import { type Accessor, batch, createSignal, untrack } from "solid-js";

import {
  type Participant,
  type Room,
  ConnectionState,
  RoomEvent,
} from "livekit-client";
import type { Client } from "@stoat/lib";
import { ulid } from "ulid";

import {
  type Difficulty,
  type Minesweeper,
  type MinesweeperMove,
  OPEN,
  newMinesweeper,
  play,
  playTime,
  setRunning,
} from "./minesweeper";
import {
  type GameMode,
  type GameRecord,
  MAX_QUEUE,
  SAVE_PREFIX,
  SEATS,
  canPlay,
  decodeGame,
  encodeGame,
} from "./record";

const TOPIC = "konkord.game";
const LOCAL_KEY = "konkord.games.v1";
/** games their owner ended: their states and saves are ignored from then on */
const CLOSED_KEY = "konkord.games.closed.v1";
const CLOSED_MAX = 200;
const LOCAL_SAVE_MS = 500;
/** Our server's copy is updated at most this often while playing */
const SERVER_SAVE_MS = 60_000;
/** accounts whose saves in the Saved Notes moved to our server already */
const MOVED_KEY = "konkord.games.movedFromNotes.v1";
/** Saved games nobody touched for this long are dropped */
const SAVED_MAX_AGE_MS = 30 * 24 * 60 * 60_000;
const SAVED_MAX = 30;
/** A player other than the owner may take over a game after its host left this long ago */
export const TAKE_OVER_AFTER_MS = 15_000;
/** "Someone started a game" stays this long */
const ANNOUNCE_MS = 8000;
/** A request to play can be sent again after this long */
export const REQUEST_AGAIN_MS = 30_000;
/** "Your request was declined" stays this long */
const DECLINED_MS = 6000;
const MAX_REQUESTS = 10;
/** Turns: a move takes at most this long, then the next player goes */
export const TURN_MS = 30_000;
/** A finished match with people waiting: the next one starts this long after */
export const NEXT_MS = 8000;
/** If the first player of the next match doesn't start it, the next one does after this */
const NEXT_BACKUP_MS = 3000;

const opened = (board: Minesweeper) =>
  board.cells.reduce((sum, cell) => sum + (cell & OPEN ? 1 : 0), 0);

/** Everyone who plays a game, the owner first */
export const playersOf = (game: GameRecord) => [game.owner, ...game.players];

/**
 * A game over without a mine (gave up, ended): the clock stops, mines show
 */
function endBoard(board: Minesweeper, now = Date.now()): Minesweeper {
  return {
    ...board,
    elapsed: playTime(board, now),
    since: undefined,
    status: "lost",
  };
}

export type GameAction =
  | { type: "move"; move: MinesweeperMove }
  | { type: "allow"; user: string; allow: boolean }
  | { type: "pause"; paused: boolean }
  /** a player gives up (back to watching); the others go on, alone it ends */
  | { type: "leave" }
  /** someone who played before plays again (only before the first click) */
  | { type: "rejoin" }
  /** wait for the next match, or stop waiting */
  | { type: "queue"; join: boolean }
  /** the owner ends the match for everyone */
  | { type: "end" };

/**
 * Who plays the next match once this one is over: the people at the table
 * and then the line; with the table full, whoever lost goes to the end of the line
 */
export type Lineup = { players: string[]; queue: string[]; out?: string };

type Envelope =
  | { t: "state"; game: string; now: number }
  | { t: "ask"; id: string; action: GameAction }
  | { t: "close"; id: string }
  | { t: "request"; id: string }
  | { t: "answer"; id: string; ok: boolean };

const finished = (game: GameRecord) =>
  game.board.status === "won" || game.board.status === "lost";

/**
 * Whether `game` replaces `known`: a later takeover, else a later change. Two
 * hosts at the same point (takeovers at once): the smaller id wins on both sides
 */
export function supersedes(game: GameRecord, known: GameRecord) {
  if (game.epoch !== known.epoch) return game.epoch > known.epoch;
  if (game.seq !== known.seq) return game.seq > known.seq;
  return game.host !== known.host && game.host < known.host;
}

/**
 * Stop the clock of a game whose host is gone, counting play time up to `at`
 */
function stopClock(game: GameRecord, at = game.updatedAt): GameRecord {
  const { board } = game;
  if (board.since === undefined) return game;
  return {
    ...game,
    board: {
      ...board,
      elapsed: board.elapsed + Math.max(0, at - board.since),
      since: undefined,
    },
  };
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return value !== null && typeof value === typeof fallback
      ? value
      : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the copy on our server still exists
  }
}

const readLocal = () => readStorage<Record<string, string>>(LOCAL_KEY, {});

/** Where each player's games are kept besides the device */
export type GameStore = {
  /** the account's games: id -> the game as `encodeGame` wrote it */
  list(user: string): Promise<Record<string, string>>;
  save(user: string, id: string, game: string): Promise<void>;
  remove(user: string, ids: string[]): Promise<void>;
};

// (loaded when first used: the game rules and their tests don't need it)
const gateway = async () => (await import("../konkordVoice")).konkordVoice;

/**
 * Our server, with the session signed in on this page; the account meant
 * goes along and the server refuses another's session (an account switched
 * in the page while a request waited)
 */
const serverStore: GameStore = {
  list: async (user) => (await gateway()).listGames(user),
  save: async (user, id, game) => (await gateway()).saveGame(user, id, game),
  remove: async (user, ids) => (await gateway()).removeGames(user, ids),
};

type Invitation = { id: string; from: string; next?: boolean };

export class CallGames {
  /** games running in this call, by id */
  games: Accessor<Record<string, GameRecord>>;
  #setGames: (games: Record<string, GameRecord>) => void;
  /** our saved games of this call's channel that nobody runs now */
  saved: Accessor<GameRecord[]>;
  #setSaved: (games: GameRecord[]) => void;
  /** people in the call (to know whose game is waiting for its host) */
  present: Accessor<ReadonlySet<string>>;
  #setPresent: (present: ReadonlySet<string>) => void;
  /** when the host of a game left the call */
  away: Accessor<Record<string, number>>;
  #setAway: (away: Record<string, number>) => void;

  /** someone just started a game */
  announcement: Accessor<{ id: string; from: string } | undefined>;
  #setAnnouncement: (value: { id: string; from: string } | undefined) => void;
  #announceTimer?: ReturnType<typeof setTimeout>;
  /** people asking to play our games, by game */
  requests: Accessor<Record<string, string[]>>;
  #setRequests: (requests: Record<string, string[]>) => void;
  /** when we asked to play each game */
  requested: Accessor<Record<string, number>>;
  #setRequested: (requested: Record<string, number>) => void;
  /**
   * someone let us play a game we didn't ask for (an invitation), or the
   * line got us into the next match (`next`)
   */
  invitation: Accessor<Invitation | undefined>;
  #setInvitation: (value: Invitation | undefined) => void;
  /** when the owner declined our request, by game */
  declined: Accessor<Record<string, number>>;
  #setDeclined: (declined: Record<string, number>) => void;

  /** the games screen is shown in the call */
  open: Accessor<boolean>;
  setOpen: (open: boolean) => void;
  /** game shown on the games screen (none: the list) */
  selected: Accessor<string | undefined>;
  select: (id: string | undefined) => void;

  #room?: Room;
  #channel = "";
  #me = "";
  #client?: () => Client;
  #unbind?: () => void;
  #localTimer?: ReturnType<typeof setTimeout>;
  #serverTimer?: ReturnType<typeof setInterval>;
  #store: GameStore;
  /** games waiting to be written to the device */
  #pendingLocal = new Map<string, GameRecord>();
  /** games whose copy on our server is behind, as they were when marked */
  #dirty = new Map<string, GameRecord>();
  /** writes to our server run one after the other */
  #writing: Promise<void> = Promise.resolve();
  /** games whose saves were dropped (ended or finished) */
  #gone = new Set<string>();
  #closed = new Set<string>(readStorage<string[]>(CLOSED_KEY, []));
  /** games ended before their state reached us: id -> who ended it */
  #closedBefore = new Map<string, string>();
  /** "game:owner" of owners we heard give up a game someone else runs */
  #ownerLeft = new Set<string>();
  /** a state changing the owner that came before the owner's "I give up" */
  #pendingOwner = new Map<string, { payload: Uint8Array; from: string }>();
  /** turns: moves the game on when a player takes too long (we run it) */
  #turnTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** finished matches with people waiting: when we start the next one */
  #nextTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(store: GameStore = serverStore) {
    this.#store = store;
    const [games, setGames] = createSignal<Record<string, GameRecord>>({});
    this.games = games;
    this.#setGames = setGames;
    const [saved, setSaved] = createSignal<GameRecord[]>([]);
    this.saved = saved;
    this.#setSaved = setSaved;
    const [present, setPresent] = createSignal<ReadonlySet<string>>(new Set());
    this.present = present;
    this.#setPresent = setPresent;
    const [away, setAway] = createSignal<Record<string, number>>({});
    this.away = away;
    this.#setAway = setAway;
    const [announcement, setAnnouncement] = createSignal<{
      id: string;
      from: string;
    }>();
    this.announcement = announcement;
    this.#setAnnouncement = setAnnouncement;
    const [requests, setRequests] = createSignal<Record<string, string[]>>({});
    this.requests = requests;
    this.#setRequests = setRequests;
    const [requested, setRequested] = createSignal<Record<string, number>>({});
    this.requested = requested;
    this.#setRequested = setRequested;
    const [invitation, setInvitation] = createSignal<Invitation>();
    this.invitation = invitation;
    this.#setInvitation = setInvitation;
    const [declined, setDeclined] = createSignal<Record<string, number>>({});
    this.declined = declined;
    this.#setDeclined = setDeclined;
    const [open, setOpen] = createSignal(false);
    this.open = open;
    this.setOpen = setOpen;
    const [selected, select] = createSignal<string>();
    this.selected = selected;
    this.select = select;
  }

  get me() {
    return this.#me;
  }

  /**
   * The game this person is playing in the call now (theirs first), if any
   */
  playing(user: string) {
    const present = this.present();
    if (!present.has(user)) return;
    const games = Object.values(this.games()).filter(
      (game) =>
        !finished(game) && canPlay(game, user) && present.has(game.host),
    );
    return games.find((game) => game.owner === user) ?? games[0];
  }

  /**
   * The match going on in the call (one table per call), if any
   */
  table(except?: string) {
    return Object.values(this.games())
      .filter((game) => this.atTable(game) && game.id !== except)
      .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  }

  /**
   * A match that holds the table: going on, or over with the next one about
   * to start from it
   */
  atTable(game: GameRecord) {
    return !finished(game) || this.nextStarts(game);
  }

  /**
   * A seat is free and the match hasn't started: asking (or an invitation)
   * lets someone in; otherwise they wait in line
   */
  seatFree(game: GameRecord) {
    return game.board.status === "ready" && playersOf(game).length < SEATS;
  }

  /**
   * Who plays the next match after `game` (people not in the call are skipped)
   */
  lineup(game: GameRecord): Lineup {
    const present = this.present();
    const seated = playersOf(game).filter((user) => present.has(user));
    const waiting = (game.queue ?? []).filter(
      (user) => present.has(user) && !seated.includes(user),
    );
    if (!waiting.length) return { players: seated, queue: [] };
    let stay = seated;
    let out: string | undefined;
    const table = playersOf(game);
    if (table.length >= SEATS) {
      // the table was full: who opened the mine, else whoever opened fewer
      // cells (on a tie, the one who has been at the table longer: the owner)
      // gives up the seat, even if the other one left the call
      const loser =
        game.explodedBy && table.includes(game.explodedBy)
          ? game.explodedBy
          : [...table].sort(
              (a, b) =>
                (game.scores[a] ?? 0) - (game.scores[b] ?? 0) ||
                Number(b === game.owner) - Number(a === game.owner),
            )[0];
      stay = seated.filter((user) => user !== loser);
      if (seated.includes(loser)) out = loser;
    }
    // old games could have more people: someone waiting always sits down,
    // the extra ones wait after them
    const extra = stay.slice(SEATS - 1);
    stay = stay.slice(0, SEATS - 1);
    const players = [...stay, ...waiting].slice(0, SEATS);
    const queue = [
      ...waiting.filter((user) => !players.includes(user)),
      ...extra,
    ];
    if (out) queue.push(out);
    return { players, queue: queue.slice(0, MAX_QUEUE), out };
  }

  /**
   * Ask the owner of a game to let us play (only while a seat is free)
   */
  requestPlay(id: string) {
    const game = untrack(this.games)[id];
    if (
      !game ||
      canPlay(game, this.#me) ||
      !untrack(this.present).has(game.owner)
    )
      return;
    if (!this.seatFree(game)) return;
    const at = untrack(this.requested)[id];
    if (at && Date.now() - at < REQUEST_AGAIN_MS) return;
    this.#setRequested({ ...untrack(this.requested), [id]: Date.now() });
    void this.#publish({ t: "request", id }, [game.owner]);
  }

  /**
   * The owner lets someone who asked play, or not
   */
  answer(id: string, user: string, ok: boolean) {
    const game = untrack(this.games)[id];
    this.#dropRequest(id, user);
    if (!game || game.owner !== this.#me) return;
    if (ok) this.act(id, { type: "allow", user, allow: true });
    void this.#publish({ t: "answer", id, ok }, [user]);
  }

  /**
   * Answer an invitation: play (opens the game) or not now (back to watching)
   */
  answerInvitation(play: boolean) {
    const invitation = untrack(this.invitation);
    this.#setInvitation(undefined);
    if (!invitation) return;
    if (play) {
      this.select(invitation.id);
      this.setOpen(true);
    } else {
      this.act(invitation.id, { type: "leave" });
    }
  }

  #dropRequest(id: string, user: string) {
    const requests = untrack(this.requests);
    if (!requests[id]?.includes(user)) return;
    const rest = { ...requests, [id]: requests[id].filter((u) => u !== user) };
    if (!rest[id].length) delete rest[id];
    this.#setRequests(rest);
  }

  /**
   * Follow the call we're in (undefined when we left it)
   */
  bind(
    room: Room | undefined,
    channel: string | undefined,
    client: () => Client,
  ) {
    this.#unbind?.();
    this.#unbind = undefined;
    if (!room || !channel) return;

    this.#room = room;
    this.#channel = channel;
    this.#client = client;
    this.#me = client().user?.id ?? "";

    const updatePresence = () =>
      this.#setPresent(
        new Set([
          this.#me,
          ...[...room.remoteParticipants.values()].map((p) => p.identity),
        ]),
      );
    const onData = (
      payload: Uint8Array,
      participant?: Participant,
      _kind?: unknown,
      topic?: string,
    ) => {
      if (topic === TOPIC && participant)
        this.#receive(payload, participant.identity);
    };
    // who plays next depends on who is in the call
    const rescheduleNext = () => {
      for (const game of Object.values(untrack(this.games))) {
        if (finished(game)) this.#scheduleNext(game);
      }
    };
    const onJoin = (participant: Participant) => {
      updatePresence();
      rescheduleNext();
      // newcomers get the games we run
      for (const game of Object.values(untrack(this.games))) {
        if (game.host === this.#me)
          this.#sendState(game, [participant.identity]);
      }
    };
    const onLeave = (participant: Participant) => {
      updatePresence();
      rescheduleNext();
      for (const id of Object.keys(untrack(this.requests))) {
        this.#dropRequest(id, participant.identity);
      }
      // their turn goes to the next player
      for (const game of Object.values(untrack(this.games))) {
        if (
          game.host === this.#me &&
          game.mode === "turns" &&
          game.turn === participant.identity &&
          !finished(game)
        ) {
          this.#commit(game, {
            ...game,
            turn: this.#nextTurn(game, participant.identity),
            turnAt: Date.now(),
          });
        }
      }
      // whoever leaves the call leaves the line too, and the seat of a match
      // that hasn't started (the first in line sits down)
      for (const game of Object.values(untrack(this.games))) {
        if (game.host !== this.#me) continue;
        const who = participant.identity;
        const seat =
          game.board.status === "ready" && game.players.includes(who);
        if (!seat && !game.queue?.includes(who)) continue;
        let queue = (game.queue ?? []).filter((user) => user !== who);
        let players = game.players;
        if (seat) {
          const next = queue.find((user) => untrack(this.present).has(user));
          players = [
            ...game.players.filter((user) => user !== who),
            ...(next ? [next] : []),
          ];
          queue = queue.filter((user) => user !== next);
        }
        this.#commit(game, { ...game, players, queue });
      }
      const left = Object.values(untrack(this.games)).filter(
        (game) => game.host === participant.identity && !finished(game),
      );
      if (!left.length) return;
      const now = Date.now();
      const away = { ...untrack(this.away) };
      const games = { ...untrack(this.games) };
      for (const game of left) {
        away[game.id] = now;
        // nobody runs it: the clock stops where its host left
        const stopped = stopClock(game, now);
        games[game.id] = stopped;
        // keep what we know: it may be the last copy
        if (canPlay(game, this.#me)) this.#persist(stopped, true);
      }
      batch(() => {
        this.#setGames(games);
        this.#setAway(away);
      });
    };

    room.on(RoomEvent.DataReceived, onData);
    room.on(RoomEvent.ParticipantConnected, onJoin);
    room.on(RoomEvent.ParticipantDisconnected, onLeave);
    room.on(RoomEvent.Connected, updatePresence);
    updatePresence();
    this.#serverTimer = setInterval(
      () => void this.#flushServer(),
      SERVER_SAVE_MS,
    );
    void this.#loadSaved();

    this.#unbind = () => {
      room.off(RoomEvent.DataReceived, onData);
      room.off(RoomEvent.ParticipantConnected, onJoin);
      room.off(RoomEvent.ParticipantDisconnected, onLeave);
      room.off(RoomEvent.Connected, updatePresence);
      clearInterval(this.#serverTimer);
      for (const timer of this.#turnTimers.values()) clearTimeout(timer);
      this.#turnTimers.clear();
      for (const timer of this.#nextTimers.values()) clearTimeout(timer);
      this.#nextTimers.clear();
      // our games stop with us: save them as they are now
      for (const game of Object.values(untrack(this.games))) {
        if (!canPlay(game, this.#me) || finished(game)) continue;
        this.#persist(
          game.host === this.#me
            ? { ...game, board: setRunning(game.board, false) }
            : stopClock(game),
          true,
        );
      }
      batch(() => {
        this.#setGames({});
        this.#setSaved([]);
        this.#setAway({});
        this.#setPresent(new Set());
        this.#setAnnouncement(undefined);
        this.#setRequests({});
        this.#setRequested({});
        this.#setDeclined({});
        this.#setInvitation(undefined);
        this.setOpen(false);
        this.select(undefined);
      });
      this.#room = undefined;
      this.#channel = "";
    };
  }

  /**
   * Moves only while connected: a host cut off from the call would play alone
   */
  #connected() {
    const state = this.#room?.state;
    return (
      !!this.#room &&
      (state === undefined || state === ConnectionState.Connected)
    );
  }

  /**
   * Start a new game run by us
   */
  create(
    difficulty: Difficulty,
    mode: GameMode = "free",
    players: string[] = [],
    rematchOf?: string,
    queue: string[] = [],
  ) {
    if (!this.#room || !this.#me) return;
    // one table per call: a match already going on is opened instead
    const table = untrack(() => this.table());
    if (table && !rematchOf) {
      this.select(table.id);
      return table.id;
    }
    const now = Date.now();
    const game: GameRecord = {
      id: ulid(),
      kind: "minesweeper",
      channel: this.#channel,
      owner: this.#me,
      players: players.filter((user) => user !== this.#me).slice(0, SEATS - 1),
      queue: queue.filter((user) => user !== this.#me).slice(0, MAX_QUEUE),
      host: this.#me,
      epoch: 0,
      seq: 1,
      paused: false,
      seed: crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
      mode,
      scores: {},
      turn: mode === "turns" ? this.#me : undefined,
      turnAt: mode === "turns" ? now : undefined,
      rematchOf,
      updatedAt: now,
      board: newMinesweeper(difficulty),
    };
    this.#upsert(game);
    this.#sendState(game);
    this.select(game.id);
    return game.id;
  }

  /**
   * The next match after a finished one, same size: the people at the table,
   * or with people waiting, the lineup (`lineup`); anyone who plays the next
   * match may start it. Everyone watching moves to it
   */
  rematch(id: string) {
    const old = untrack(this.games)[id];
    if (!old || !finished(old)) return;
    const lineup = untrack(() => this.lineup(old));
    if (!lineup.players.includes(this.#me)) return;
    clearTimeout(this.#nextTimers.get(id));
    this.#nextTimers.delete(id);
    const next = this.create(
      old.board.difficulty,
      // turns are gone from the lobby: old games replay as free
      "free",
      lineup.players,
      old.id,
      lineup.queue,
    );
    if (old.owner === this.#me) this.close(id);
    else this.#remove(id, false);
    return next;
  }

  /**
   * A finished match with people waiting: the first player of the next one
   * starts it after NEXT_MS (the others a bit later, in case they can't)
   */
  #scheduleNext(game: GameRecord) {
    clearTimeout(this.#nextTimers.get(game.id));
    this.#nextTimers.delete(game.id);
    // nobody new: the same people replay when they want ("Play again")
    if (!untrack(() => this.nextStarts(game))) return;
    const place = untrack(() => this.lineup(game)).players.indexOf(this.#me);
    if (place < 0) return;
    this.#nextTimers.set(
      game.id,
      setTimeout(
        () => {
          this.#nextTimers.delete(game.id);
          const current = untrack(this.games)[game.id];
          if (current && finished(current)) this.rematch(game.id);
        },
        Math.max(
          0,
          (game.endedAt ?? game.updatedAt) +
            NEXT_MS +
            place * NEXT_BACKUP_MS -
            Date.now(),
        ),
      ),
    );
  }

  /**
   * The next match starts by itself: someone new is at the table
   */
  nextStarts(game: GameRecord) {
    if (!finished(game)) return false;
    const present = this.present();
    const seated = playersOf(game).filter((user) => present.has(user));
    return this.lineup(game).players.some((user) => !seated.includes(user));
  }

  /**
   * Turns: who plays after `after` (in order, skipping people not in the call)
   */
  #nextTurn(game: GameRecord, after: string) {
    const order = [game.owner, ...game.players];
    const present = untrack(this.present);
    const start = order.indexOf(after);
    for (let i = 1; i <= order.length; i++) {
      const user = order[(start + i + order.length) % order.length];
      if (present.has(user)) return user;
    }
    return after;
  }

  /**
   * Apply a change to a game we run and send it to the call
   */
  #commit(game: GameRecord, next: GameRecord, saveNow = false) {
    const now = Date.now();
    const committed = {
      ...next,
      seq: game.seq + 1,
      updatedAt: now,
      // the next match counts from when this one was over, whatever happens after
      endedAt: next.endedAt ?? (finished(next) ? now : undefined),
    };
    this.#upsert(committed, saveNow);
    this.#sendState(committed);
  }

  /**
   * Turns: in a game we run, the player on turn has TURN_MS to move
   */
  #scheduleTurn(game: GameRecord) {
    clearTimeout(this.#turnTimers.get(game.id));
    this.#turnTimers.delete(game.id);
    if (
      game.host !== this.#me ||
      game.mode !== "turns" ||
      !game.turn ||
      game.paused ||
      finished(game) ||
      game.turnAt === undefined
    ) {
      return;
    }
    const { turn, turnAt } = game;
    this.#turnTimers.set(
      game.id,
      setTimeout(
        () => {
          const current = untrack(this.games)[game.id];
          if (!current || current.turn !== turn || current.turnAt !== turnAt)
            return;
          if (current.host !== this.#me || current.paused || finished(current))
            return;
          this.#commit(current, {
            ...current,
            turn: this.#nextTurn(current, turn),
            turnAt: Date.now(),
          });
        },
        Math.max(0, turnAt + TURN_MS - Date.now()),
      ),
    );
  }

  /**
   * Do something in a game: right away when we run it, else asked to its host
   */
  act(id: string, action: GameAction) {
    const game = untrack(this.games)[id];
    if (!game || !this.#connected()) return;
    if (game.host === this.#me) {
      this.#handle(game, action, this.#me);
    } else if (untrack(this.present).has(game.host)) {
      // the owner giving up a game someone else runs: everyone hears it, so
      // they accept the new owner (see `ownerGone`)
      const everyone = action.type === "leave" && game.owner === this.#me;
      if (everyone) this.#ownerLeft.add(`${id}:${this.#me}`);
      void this.#publish(
        { t: "ask", id, action },
        everyone ? undefined : [game.host],
      );
    }
  }

  /**
   * Run a game whose host is gone (or one of our saved games) from now on
   */
  takeOver(id: string) {
    const live = untrack(this.games)[id];
    const game = live ?? untrack(this.saved).find((g) => g.id === id);
    if (
      !game ||
      !canPlay(game, this.#me) ||
      finished(game) ||
      !this.#connected()
    )
      return;
    // a saved game's host may be here without running it (other device)
    if (live && live.host !== this.#me && untrack(this.present).has(live.host))
      return;
    // one table per call
    if (!live && untrack(() => this.table(id))) return;

    const present = untrack(this.present);
    let stopped = stopClock(game);
    if (!live) {
      // a saved game goes on with whoever of its players is here now (the
      // others aren't shown nor waited for), as a free game: turns are gone
      // the owner, if not here, gives way to us (see `ownerGone` in #receive)
      const owner = present.has(stopped.owner) ? stopped.owner : this.#me;
      const players = [
        ...new Set([
          this.#me,
          ...stopped.players.filter((user) => present.has(user)),
        ]),
      ]
        .filter((user) => user !== owner)
        .slice(0, SEATS - 1);
      const seated = [owner, ...players];
      stopped = {
        ...stopped,
        owner,
        players,
        scores: Object.fromEntries(
          Object.entries(stopped.scores).filter(([user]) =>
            seated.includes(user),
          ),
        ),
        queue: [],
        mode: "free",
        turn: undefined,
        turnAt: undefined,
      };
    }
    const next: GameRecord = {
      ...stopped,
      host: this.#me,
      epoch: game.epoch + 1,
      seq: game.seq + 1,
      paused: false,
      updatedAt: Date.now(),
      board: setRunning(stopped.board, true),
    };
    if (next.mode === "turns") {
      if (!next.turn || !untrack(this.present).has(next.turn)) {
        next.turn = this.#nextTurn(next, next.turn ?? next.owner);
      }
      next.turnAt = Date.now();
    }
    const away = { ...untrack(this.away) };
    delete away[id];
    this.#setAway(away);
    this.#upsert(next, true);
    this.#sendState(next);
    this.select(id);
  }

  /**
   * End a game for everyone (owner only) and forget its saves
   */
  close(id: string) {
    const game =
      untrack(this.games)[id] ?? untrack(this.saved).find((g) => g.id === id);
    if (!game || game.owner !== this.#me) return;
    this.#markClosed(id);
    void this.#publish({ t: "close", id });
    this.#remove(id, true);
  }

  #markClosed(id: string) {
    this.#closed.add(id);
    writeStorage(CLOSED_KEY, [...this.#closed].slice(-CLOSED_MAX));
  }

  #handle(game: GameRecord, action: GameAction, from: string) {
    let next = game;
    if (action.type === "move") {
      if (!canPlay(game, from) || game.paused) return;
      // turns: only the player on turn moves (marks too)
      if (game.mode === "turns" && game.turn && from !== game.turn) return;
      const board = play(game.board, action.move, game.seed);
      if (board === game.board) return;
      const gained = opened(board) - opened(game.board);
      next = {
        ...game,
        board,
        scores:
          gained > 0
            ? { ...game.scores, [from]: (game.scores[from] ?? 0) + gained }
            : game.scores,
        explodedBy: board.status === "lost" ? from : game.explodedBy,
      };
      // turns: opening (not marking) passes the turn
      if (
        game.mode === "turns" &&
        action.move.action !== "flag" &&
        !finished(next)
      ) {
        next = {
          ...next,
          turn: this.#nextTurn(next, from),
          turnAt: Date.now(),
        };
      }
    } else if (action.type === "allow") {
      if (from !== game.owner || action.user === game.owner) return;
      // whoever runs the game keeps playing (else nobody would accept its states)
      if (!action.allow && action.user === game.host) return;
      const queue = (game.queue ?? []).filter((user) => user !== action.user);
      if (action.allow && !this.seatFree(game)) {
        // the table is full or the match started: they wait for the next one
        if (
          finished(game) ||
          canPlay(game, action.user) ||
          queue.length >= MAX_QUEUE
        )
          return;
        next = { ...game, queue: [...queue, action.user] };
      } else {
        const players = action.allow
          ? [...new Set([...game.players, action.user])]
          : game.players.filter((p) => p !== action.user);
        next = { ...game, players, queue };
        if (
          game.mode === "turns" &&
          !action.allow &&
          game.turn === action.user
        ) {
          next = {
            ...next,
            turn: this.#nextTurn(game, action.user),
            turnAt: Date.now(),
          };
        }
      }
    } else if (action.type === "leave") {
      // giving up: back to watching; the others go on, alone the match ends
      if (!canPlay(game, from) || finished(game)) return;
      const scores = { ...game.scores, [from]: game.scores[from] ?? 0 };
      const present = untrack(this.present);
      // whoever runs the game keeps it if they can (old games had more people)
      const heir =
        from !== game.host && present.has(game.host)
          ? game.host
          : playersOf(game).find((p) => p !== from && present.has(p));
      if (!heir) {
        next = {
          ...game,
          board: endBoard(game.board),
          ending: "gaveup",
          endedBy: from,
          scores,
        };
      } else if (from === game.owner || from === game.host) {
        // the game goes on run (and, if they owned it, owned) by someone else
        // in the call (see `handoff` in #receive)
        const owner = from === game.owner ? heir : game.owner;
        next = {
          ...game,
          owner,
          host: heir,
          epoch: game.epoch + 1,
          players: game.players.filter((p) => p !== from && p !== owner),
          scores,
        };
      } else {
        next = {
          ...game,
          players: game.players.filter((p) => p !== from),
          scores,
        };
      }
      if (game.mode === "turns" && game.turn === from && heir) {
        next = {
          ...next,
          turn: this.#nextTurn(game, from),
          turnAt: Date.now(),
        };
      }
    } else if (action.type === "rejoin") {
      // only while the match hasn't started and a seat is free
      if (
        canPlay(game, from) ||
        game.scores[from] === undefined ||
        !this.seatFree(game)
      ) {
        return;
      }
      next = {
        ...game,
        players: [...game.players, from],
        queue: (game.queue ?? []).filter((user) => user !== from),
      };
    } else if (action.type === "queue") {
      const queue = game.queue ?? [];
      if (action.join) {
        if (canPlay(game, from) && !finished(game)) return;
        if (queue.includes(from) || queue.length >= MAX_QUEUE) return;
        if (!untrack(this.present).has(from)) return;
        next = { ...game, queue: [...queue, from] };
      } else {
        if (!queue.includes(from)) return;
        next = { ...game, queue: queue.filter((user) => user !== from) };
      }
    } else if (action.type === "end") {
      if (from !== game.owner || finished(game)) return;
      next = {
        ...game,
        board: endBoard(game.board),
        ending: "ended",
        endedBy: from,
      };
    } else if (action.type === "pause") {
      if (
        !canPlay(game, from) ||
        finished(game) ||
        game.paused === action.paused
      )
        return;
      next = {
        ...game,
        paused: action.paused,
        board: setRunning(game.board, !action.paused),
        // the turn starts over after a pause
        turnAt:
          game.mode === "turns" && !action.paused ? Date.now() : game.turnAt,
      };
    }

    this.#commit(game, next, action.type === "pause" || finished(next));
  }

  #receive(payload: Uint8Array, from: string) {
    let message: Envelope;
    try {
      message = JSON.parse(new TextDecoder().decode(payload));
    } catch {
      return;
    }

    if (message?.t === "state" && typeof message.game === "string") {
      const game = decodeGame(message.game);
      if (!game || game.channel !== this.#channel) return;
      if (this.#closed.has(game.id)) return;
      // its owner ended it before we heard of it
      if (this.#closedBefore.get(game.id) === game.owner) {
        this.#markClosed(game.id);
        return;
      }
      const known =
        untrack(this.games)[game.id] ??
        untrack(this.saved).find((g) => g.id === game.id);
      // whoever ran the game gave up and handed it to another player (the
      // owner hands ownership too)
      const handoff =
        !!known &&
        from === known.host &&
        game.host !== from &&
        !canPlay(game, from) &&
        canPlay(known, game.host) &&
        game.epoch > known.epoch &&
        (game.owner === known.owner ||
          (from === known.owner && game.owner === game.host));
      // the owner gave up while someone else ran the game (we saw them ask),
      // or isn't in the call, or we only knew it from our saves (we weren't
      // there): the player who runs it owns it now. Never on the host's word
      // alone while the owner is here
      const ownerGone =
        !!known &&
        game.host === from &&
        game.owner === from &&
        known.owner !== from &&
        canPlay(known, from) &&
        !canPlay(game, known.owner) &&
        game.epoch > known.epoch &&
        (!untrack(this.present).has(known.owner) ||
          this.#ownerLeft.has(`${game.id}:${known.owner}`) ||
          !untrack(this.games)[game.id]);
      if (game.host !== from && !handoff) return;
      // only someone allowed to play may run a game, and not change what it is
      if (!canPlay(known ?? game, from)) return;
      if (
        known &&
        (game.seed !== known.seed ||
          game.board.difficulty !== known.board.difficulty ||
          !supersedes(game, known))
      ) {
        return;
      }
      if (known && game.owner !== known.owner && !handoff && !ownerGone) {
        // the owner's "I give up" may still be on its way: try again then
        if (game.host === from)
          this.#pendingOwner.set(game.id, { payload, from });
        return;
      }
      this.#pendingOwner.delete(game.id);
      // their clock to ours
      const offset = finiteOffset(message.now);
      const local: GameRecord = {
        ...game,
        updatedAt: game.updatedAt + offset,
        turnAt: game.turnAt === undefined ? undefined : game.turnAt + offset,
        endedAt: game.endedAt === undefined ? undefined : game.endedAt + offset,
        board: {
          ...game.board,
          since:
            game.board.since === undefined
              ? undefined
              : game.board.since + offset,
        },
      };
      // a replay of a finished game: everyone on the old one moves to it
      if (game.rematchOf && !known) {
        const games = untrack(this.games);
        // two replays started at once: the smaller id stays
        const ours = Object.values(games).find(
          (g) =>
            g.rematchOf === game.rematchOf &&
            g.id !== game.id &&
            g.owner === this.#me,
        );
        if (ours && ours.id < game.id) return;
        const selected = untrack(this.selected);
        if (ours) this.close(ours.id);
        const old = games[game.rematchOf];
        if (old && finished(old)) this.#remove(old.id, false);
        const looking =
          untrack(this.open) &&
          (selected === game.rematchOf || (!!ours && selected === ours.id));
        if (selected === game.rematchOf || (ours && selected === ours.id)) {
          this.select(game.id);
        }
        // we waited in line and play now: say so if we aren't looking
        if (
          !looking &&
          canPlay(game, this.#me) &&
          !(old && canPlay(old, this.#me))
        ) {
          this.#setInvitation({ id: game.id, from: game.owner, next: true });
        }
      }
      // two tables started at once: the older one stays, ours (not started) goes
      if (!known && !game.rematchOf && game.epoch === 0) {
        const ours = Object.values(untrack(this.games)).find(
          (g) =>
            g.id !== game.id &&
            g.owner === this.#me &&
            g.host === this.#me &&
            g.board.status === "ready" &&
            !g.rematchOf,
        );
        if (ours && game.id < ours.id) {
          const selected = untrack(this.selected);
          this.close(ours.id);
          if (selected === ours.id) this.select(game.id);
        }
      }
      const away = untrack(this.away);
      if (away[game.id]) {
        const rest = { ...away };
        delete rest[game.id];
        this.#setAway(rest);
      }
      this.#upsert(
        local,
        game.paused !== known?.paused ||
          game.host !== known?.host ||
          finished(game),
      );
      // a new game, just started by its owner
      if (
        !known &&
        !game.rematchOf &&
        game.owner === from &&
        game.epoch === 0 &&
        game.seq <= 3
      ) {
        clearTimeout(this.#announceTimer);
        this.#setAnnouncement({ id: game.id, from });
        this.#announceTimer = setTimeout(
          () => this.#setAnnouncement(undefined),
          ANNOUNCE_MS,
        );
      }
      // let in without asking (and not a replay with the same people): invited
      if (
        known &&
        !canPlay(known, this.#me) &&
        canPlay(game, this.#me) &&
        !untrack(this.requested)[game.id] &&
        !finished(game)
      ) {
        // from the line: our turn to play, not an invitation (nothing to say
        // if we are looking at the game)
        const next = known.queue?.includes(this.#me);
        const looking =
          untrack(this.open) && untrack(this.selected) === game.id;
        if (!next || !looking) {
          this.#setInvitation({
            id: game.id,
            from: game.owner,
            next: next || undefined,
          });
        }
      }
      if (
        untrack(this.invitation)?.id === game.id &&
        !canPlay(game, this.#me)
      ) {
        this.#setInvitation(undefined);
      }
      // allowed now: the request is answered
      if (canPlay(game, this.#me) && untrack(this.requested)[game.id]) {
        const rest = { ...untrack(this.requested) };
        delete rest[game.id];
        this.#setRequested(rest);
      }
    } else if (message?.t === "ask" && typeof message.id === "string") {
      const game = untrack(this.games)[message.id];
      const action = message.action;
      if (!game || !validAction(action)) return;
      if (
        action.type === "leave" &&
        from === game.owner &&
        game.host !== from
      ) {
        this.#ownerLeft.add(`${game.id}:${from}`);
        // the new owner's state got here first
        const pending = this.#pendingOwner.get(game.id);
        if (pending && game.host !== this.#me) {
          this.#pendingOwner.delete(game.id);
          this.#receive(pending.payload, pending.from);
        }
      }
      if (game.host !== this.#me) return;
      this.#handle(game, action, from);
    } else if (message?.t === "request" && typeof message.id === "string") {
      const game = untrack(this.games)[message.id];
      if (
        !game ||
        game.owner !== this.#me ||
        finished(game) ||
        canPlay(game, from)
      )
        return;
      if (!untrack(this.present).has(from)) return;
      const requests = untrack(this.requests);
      const list = requests[game.id] ?? [];
      if (list.includes(from) || list.length >= MAX_REQUESTS) return;
      this.#setRequests({ ...requests, [game.id]: [...list, from] });
    } else if (
      message?.t === "answer" &&
      typeof message.id === "string" &&
      typeof message.ok === "boolean"
    ) {
      const game = untrack(this.games)[message.id];
      if (!game || game.owner !== from) return;
      const rest = { ...untrack(this.requested) };
      delete rest[game.id];
      this.#setRequested(rest);
      if (!message.ok) {
        const at = Date.now();
        this.#setDeclined({ ...untrack(this.declined), [game.id]: at });
        setTimeout(() => {
          const declined = { ...untrack(this.declined) };
          if (declined[game.id] === at) delete declined[game.id];
          this.#setDeclined(declined);
        }, DECLINED_MS);
      }
    } else if (message?.t === "close" && typeof message.id === "string") {
      const game =
        untrack(this.games)[message.id] ??
        untrack(this.saved).find((g) => g.id === message.id);
      if (!game) {
        // its state may still be on the way (ended right after it started)
        if (/^[0-9A-HJKMNP-TV-Z]{26}$/.test(message.id)) {
          this.#closedBefore.set(message.id, from);
          if (this.#closedBefore.size > 100) {
            this.#closedBefore.delete(this.#closedBefore.keys().next().value!);
          }
        }
        return;
      }
      if (game.owner !== from) return;
      this.#markClosed(game.id);
      this.#remove(game.id, canPlay(game, this.#me));
    }
  }

  #upsert(game: GameRecord, saveNow = false) {
    const before =
      untrack(this.games)[game.id] ??
      untrack(this.saved).find((g) => g.id === game.id);
    // taken out of a game (gave up, a saved game went on without us): our
    // saves of it would bring back a game we no longer play
    if (before && canPlay(before, this.#me) && !canPlay(game, this.#me))
      this.#forget(game.id);
    batch(() => {
      this.#setGames({ ...untrack(this.games), [game.id]: game });
      // people let in some other way don't need to ask any more
      for (const user of untrack(this.requests)[game.id] ?? []) {
        if (canPlay(game, user)) this.#dropRequest(game.id, user);
      }
      const saved = untrack(this.saved);
      if (saved.some((g) => g.id === game.id)) {
        this.#setSaved(saved.filter((g) => g.id !== game.id));
      }
    });
    if (canPlay(game, this.#me)) this.#persist(game, saveNow);
    this.#scheduleTurn(game);
    this.#scheduleNext(game);
  }

  #remove(id: string, forgetSaves: boolean) {
    clearTimeout(this.#turnTimers.get(id));
    this.#turnTimers.delete(id);
    clearTimeout(this.#nextTimers.get(id));
    this.#nextTimers.delete(id);
    batch(() => {
      const games = { ...untrack(this.games) };
      delete games[id];
      this.#setGames(games);
      this.#setSaved(untrack(this.saved).filter((g) => g.id !== id));
      if (untrack(this.selected) === id) this.select(undefined);
      const requests = { ...untrack(this.requests) };
      delete requests[id];
      this.#setRequests(requests);
      if (untrack(this.announcement)?.id === id)
        this.#setAnnouncement(undefined);
      if (untrack(this.invitation)?.id === id) this.#setInvitation(undefined);
    });
    if (forgetSaves) this.#forget(id);
  }

  async #publish(message: Envelope, to?: string[]) {
    const room = this.#room;
    if (!room) return;
    try {
      await room.localParticipant.publishData(
        new TextEncoder().encode(JSON.stringify(message)),
        { reliable: true, topic: TOPIC, destinationIdentities: to },
      );
    } catch (err) {
      console.error("[konkord] game message not sent", err);
    }
  }

  #sendState(game: GameRecord, to?: string[]) {
    void this.#publish(
      { t: "state", game: encodeGame(game), now: Date.now() },
      to,
    );
  }

  // ---- saves: device + our server ----

  #persist(game: GameRecord, serverNow: boolean) {
    if (finished(game)) {
      // nothing to continue: drop the saves
      this.#forget(game.id);
      return;
    }
    // back in a game we were taken out of
    this.#gone.delete(game.id);
    this.#pendingLocal.set(game.id, game);
    clearTimeout(this.#localTimer);
    this.#localTimer = setTimeout(() => this.#flushLocal(), LOCAL_SAVE_MS);
    this.#dirty.set(game.id, game);
    if (serverNow) {
      this.#flushLocal();
      void this.#flushServer();
    }
  }

  #flushLocal() {
    clearTimeout(this.#localTimer);
    if (!this.#pendingLocal.size) return;
    const saves = readLocal();
    for (const [id, game] of this.#pendingLocal) saves[id] = encodeGame(game);
    this.#pendingLocal.clear();
    writeStorage(LOCAL_KEY, prune(saves));
  }

  #forget(id: string) {
    this.#gone.add(id);
    this.#pendingLocal.delete(id);
    this.#dirty.delete(id);
    const saves = readLocal();
    if (id in saves) {
      delete saves[id];
      writeStorage(LOCAL_KEY, saves);
    }
    void this.#removeFromServer([id]);
  }

  /** the account signed in on this page right now */
  #account() {
    return this.#client?.()?.user?.id;
  }

  async #removeFromServer(ids: string[]) {
    const user = this.#account();
    if (!user || !ids.length) return;
    await this.#store.remove(user, ids).catch(() => {});
  }

  #flushServer() {
    this.#writing = this.#writing
      .then(() => this.#writeServer())
      .catch(() => {});
    return this.#writing;
  }

  async #writeServer() {
    if (!this.#dirty.size) return;
    const user = this.#account();
    if (!user) return;
    // the games as they were when marked: the call may be gone by now
    const games = [...this.#dirty.values()];
    this.#dirty.clear();
    for (const game of games) {
      if (this.#gone.has(game.id)) continue;
      // marked under the account before this one: not this account's to keep
      if (!canPlay(game, user)) continue;
      // the account changed between two writes (Stoat's account switching,
      // no reload): the rest waits for its own
      if (this.#account() !== user) {
        if (!this.#dirty.has(game.id)) this.#dirty.set(game.id, game);
        continue;
      }
      try {
        await this.#store.save(user, game.id, encodeGame(game));
        // ended while we were writing
        if (this.#gone.has(game.id)) void this.#removeFromServer([game.id]);
      } catch (err) {
        console.error("[konkord] game not saved", err);
        if (!this.#dirty.has(game.id)) this.#dirty.set(game.id, game);
      }
    }
  }

  /** a saved game not worth keeping: unreadable, ended or too old */
  #stale(game: GameRecord | undefined): game is undefined {
    return (
      !game ||
      this.#closed.has(game.id) ||
      finished(game) ||
      Date.now() - game.updatedAt > SAVED_MAX_AGE_MS
    );
  }

  /**
   * Our saved games of this channel, from the device and our server
   */
  async #loadSaved() {
    const channel = this.#channel;
    const found = new Map<string, GameRecord>();
    const consider = (game?: GameRecord) => {
      if (!game || game.channel !== channel || finished(game)) return;
      if (this.#closed.has(game.id) || !canPlay(game, this.#me)) return;
      const known = found.get(game.id);
      if (!known || supersedes(game, known)) found.set(game.id, game);
    };

    for (const text of Object.values(readLocal())) {
      if (typeof text === "string") consider(decodeGame(text));
    }
    this.#publishSaved(found, channel);

    const user = this.#account();
    if (!user) return;
    // (in the line of writes: a game saved meanwhile isn't overwritten by an
    // older copy from the notes; a failure doesn't keep the list away)
    this.#writing = this.#writing
      .then(() => this.#moveFromNotes(user))
      .catch((err) =>
        console.error("[konkord] saved games not moved from the notes", err),
      );
    await this.#writing;
    try {
      const kept = await this.#store.list(user);
      if (this.#channel !== channel || this.#account() !== user) return;
      const stale: string[] = [];
      for (const [id, text] of Object.entries(kept)) {
        const game = decodeGame(text);
        if (this.#stale(game) || game.id !== id) stale.push(id);
        else consider(game);
      }
      void this.#removeFromServer(stale);
    } catch (err) {
      console.error("[konkord] could not read saved games", err);
    }
    this.#publishSaved(found, channel);
  }

  /**
   * Saves written to the Saved Notes before Copied to our server and
   * deleted from the notes, once per account (a failure tries again on the
   * next game screen). Notes that aren't game saves stay.
   */
  async #moveFromNotes(user: string) {
    if (readStorage<string[]>(MOVED_KEY, []).includes(user)) return;
    const client = this.#client?.();
    if (client?.user?.id !== user) return;
    // (no Saved Notes yet: the games were never written there)
    const notes = [...client.channels.values()].find(
      (c) => c.type === "SavedMessages",
    );
    if (notes) {
      // Stoat gives at most 100 per request: enough for the saves (one per game)
      const messages = await notes.fetchMessages({ limit: 100 });
      const saves = messages.filter(
        (m) => m.authorId === user && m.content?.startsWith(SAVE_PREFIX),
      );
      const newest = new Map<string, GameRecord>();
      for (const message of saves) {
        const game = decodeGame(message.content!.slice(SAVE_PREFIX.length));
        if (this.#stale(game) || !canPlay(game, user)) continue;
        const known = newest.get(game.id);
        if (!known || supersedes(game, known)) newest.set(game.id, game);
      }
      if (saves.length) {
        // only what is newer than our server's copy (another device moved
        // it already and kept playing; an old app still writes notes)
        const kept = await this.#store.list(user);
        for (const game of newest.values()) {
          if (this.#account() !== user) return;
          const there = decodeGame(kept[game.id] ?? "");
          if (there && !supersedes(game, there)) continue;
          await this.#store.save(user, game.id, encodeGame(game));
        }
        if (this.#account() !== user) return;
        let left = 0;
        for (const message of saves)
          await client.api
            .delete(`/channels/${notes.id as ""}/messages/${message.id as ""}`)
            .catch(() => left++);
        // tried again next time: Stoat's app would keep showing them
        if (left) return;
      }
    }
    writeStorage(
      MOVED_KEY,
      [...readStorage<string[]>(MOVED_KEY, []), user].slice(-20),
    );
  }

  #publishSaved(found: Map<string, GameRecord>, channel: string) {
    if (this.#channel !== channel) return;
    const live = untrack(this.games);
    this.#setSaved(
      [...found.values()]
        .filter((game) => !live[game.id] && !this.#gone.has(game.id))
        .map((game) => stopClock(game))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    );
  }
}

function finiteOffset(now: unknown) {
  if (typeof now !== "number" || !Number.isFinite(now)) return 0;
  const offset = Date.now() - now;
  // far off clocks: trust ours
  return Math.abs(offset) > 24 * 60 * 60_000 ? 0 : offset;
}

function validAction(action: unknown): action is GameAction {
  if (typeof action !== "object" || action === null) return false;
  const a = action as Record<string, unknown>;
  if (a.type === "move") {
    const move = a.move as Record<string, unknown> | null;
    return (
      typeof move === "object" &&
      move !== null &&
      ["open", "flag", "chord"].includes(move.action as string) &&
      Number.isInteger(move.cell)
    );
  }
  if (a.type === "allow")
    return typeof a.user === "string" && typeof a.allow === "boolean";
  if (a.type === "pause") return typeof a.paused === "boolean";
  if (a.type === "queue") return typeof a.join === "boolean";
  if (a.type === "leave" || a.type === "rejoin" || a.type === "end")
    return true;
  return false;
}

/**
 * Keep the newest saves, drop old and finished ones
 */
function prune(saves: Record<string, string>) {
  const entries = Object.entries(saves)
    .map(([id, text]) => [id, text, decodeGame(text)] as const)
    .filter(
      ([, , game]) =>
        game &&
        !finished(game) &&
        Date.now() - game.updatedAt < SAVED_MAX_AGE_MS,
    )
    .sort((a, b) => b[2]!.updatedAt - a[2]!.updatedAt)
    .slice(0, SAVED_MAX);
  return Object.fromEntries(entries.map(([id, text]) => [id, text]));
}

export const callGames = new CallGames();
