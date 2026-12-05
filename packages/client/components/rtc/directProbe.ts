import { Accessor, createSignal } from "solid-js";

/**
 * Konkord: a light test of the direct link with each person
 * streaming in our call, made before anyone clicks Watch. Only the two networks
 * finding each other, no picture: a data-only
 * connection, a few small packets, closed at once. When it can't connect, a
 * click on Watch asks for the copy through Stoat right away instead of after
 * the direct link's 8 s (DirectStreams.unlikely); the direct link still
 * tries alongside and takes over if it does connect.
 *
 * The viewer makes the offer and the streamer only answers, outside the
 * stream's places and encoders. Addresses travel as in a real link: only
 * public ones (no home network), checked on arrival; and only with friends
 * (DirectStreams: shouldCheck), as before only someone clicking Watch sent
 * theirs. An older app that doesn't know the test never answers: unknown, as
 * before.
 */

export type ProbeMessage =
  | {
      t: "probe" | "probe-answer";
      sid: string;
      sdp: string;
      c: unknown[];
    }
  // the viewer gave up on its test: the streamer's side closes now
  | { t: "probe-bye"; sid: string };

export type ProbeResult = "ok" | "failed";

/** tests start spread over this, so a new stream isn't tested by all at once */
const SPREAD_MS = 1500;
/** time to find our network addresses */
const GATHER_MS = 3000;
/** the streamer's answer (an older app never answers) */
const ANSWER_WAIT_MS = 10_000;
/** after the answer, time to connect (as the direct link) */
const CONNECT_MS = 8000;
/** a result is tested again after this while they stream (network changes) */
const AGAIN_MS = 10 * 60_000;
/** unanswered: asked again after this, twice, then like a result */
const UNANSWERED_AGAIN_MS = 60_000;
/** streamer: tests answered at the same time */
const STREAMER_MAX = 8;
/** streamer: a test's connection is closed after this, whatever happened */
const STREAMER_HOLD_MS = 20_000;
/** streamer: tests answered per viewer in a minute */
const PER_VIEWER = 3;
const MAX_CANDIDATES = 12;
const MAX_SDP = 8000;

type Mine = {
  sid: string;
  pc?: RTCPeerConnection;
  sent?: boolean;
  answered?: boolean;
  timers: ReturnType<typeof setTimeout>[];
};

type Theirs = {
  sid: string;
  pc: RTCPeerConnection;
  timer: ReturnType<typeof setTimeout>;
};

export type DirectProbeOptions = {
  send: (identity: string, message: ProbeMessage) => void;
  makePc: () => RTCPeerConnection;
  /** viewer: whether this person streams and is worth testing now */
  shouldCheck: (identity: string) => boolean;
  /** streamer: whether we stream (tests are answered only then) */
  mayAnswer: () => boolean;
  /** our candidate as it may be sent (only public addresses) */
  shareable: (candidate: RTCIceCandidate) => RTCIceCandidateInit | undefined;
  /** theirs as we'd try it (only public addresses) */
  acceptable: (candidate: unknown) => RTCIceCandidateInit | undefined;
  /** a description without addresses in it */
  strip: (sdp: string) => string;
  /** a test's result, for the logs */
  onResult?: (identity: string, result: ProbeResult, ms: number) => void;
  spread?: () => number;
};

/** a test's description: data only (no picture, no sound), not too long */
function dataOnly(sdp: unknown): sdp is string {
  if (typeof sdp !== "string" || sdp.length > MAX_SDP) return false;
  const media = sdp.match(/^m=.*$/gm) ?? [];
  return media.length === 1 && media[0].startsWith("m=application ");
}

function newSid() {
  return Math.random().toString(36).slice(2, 12);
}

export class DirectProbes {
  #o: DirectProbeOptions;
  #mine = new Map<string, Mine>();
  #theirs = new Map<string, Theirs>();
  #asked = new Map<string, number[]>();
  #again = new Map<string, ReturnType<typeof setTimeout>>();
  #unanswered = new Map<string, number>();
  #results: Accessor<ReadonlyMap<string, ProbeResult>>;
  #setResults: (next: ReadonlyMap<string, ProbeResult>) => void;
  #closed = false;

  constructor(options: DirectProbeOptions) {
    this.#o = options;
    [this.#results, this.#setResults] = createSignal<
      ReadonlyMap<string, ProbeResult>
    >(new Map());
  }

  /** how the last test with this streamer went (reactive) */
  result(identity: string) {
    return this.#results().get(identity);
  }

  /** a real link connected: the test's "failed" no longer holds */
  connected(identity: string) {
    if (this.result(identity) === "failed") this.#setResult(identity, "ok");
  }

  #setResult(identity: string, result?: ProbeResult) {
    if (this.#results().get(identity) === result) return;
    const next = new Map(this.#results());
    if (result) next.set(identity, result);
    else next.delete(identity);
    this.#setResults(next);
  }

  // --- viewer side ---

  /** test the link to this streamer (nothing if being tested or waiting) */
  check(identity: string) {
    if (this.#closed || this.#mine.has(identity) || this.#again.has(identity))
      return;
    if (!this.#o.shouldCheck(identity)) return;
    const entry: Mine = { sid: newSid(), timers: [] };
    this.#mine.set(identity, entry);
    const wait = this.#o.spread?.() ?? Math.random() * SPREAD_MS;
    entry.timers.push(setTimeout(() => void this.#start(identity, entry), wait));
  }

  async #start(identity: string, entry: Mine) {
    if (this.#mine.get(identity) !== entry) return;
    if (!this.#o.shouldCheck(identity)) return this.#end(identity, entry);
    const started = Date.now();
    try {
      const pc = this.#o.makePc();
      entry.pc = pc;
      pc.createDataChannel("probe");
      pc.onconnectionstatechange = () => {
        if (!entry.answered) return;
        if (pc.connectionState === "connected")
          this.#done(identity, entry, "ok", started);
        else if (pc.connectionState === "failed")
          this.#done(identity, entry, "failed", started);
      };
      const found = this.#gather(pc);
      await pc.setLocalDescription(await pc.createOffer());
      const c = await found;
      if (this.#mine.get(identity) !== entry) return;
      const sdp = pc.localDescription?.sdp;
      if (!sdp) return this.#end(identity, entry, true);
      const message = {
        t: "probe" as const,
        sid: entry.sid,
        sdp: this.#o.strip(sdp),
        c,
      };
      if (message.sdp.length > MAX_SDP) return this.#end(identity, entry, true);
      this.#o.send(identity, message);
      entry.sent = true;
      entry.timers.push(
        setTimeout(() => this.#end(identity, entry, true), ANSWER_WAIT_MS),
      );
    } catch {
      this.#end(identity, entry, true);
    }
  }

  /** viewer: the streamer answered our test */
  async onAnswer(from: string, message: ProbeMessage) {
    const entry = this.#mine.get(from);
    if (!entry?.pc || entry.sid !== message.sid || entry.answered) return;
    if (message.t !== "probe-answer" || !dataOnly(message.sdp)) return;
    entry.answered = true;
    entry.timers.forEach(clearTimeout);
    entry.timers = [];
    this.#unanswered.delete(from);
    const started = Date.now();
    const pc = entry.pc;
    try {
      await pc.setRemoteDescription({
        type: "answer",
        sdp: this.#o.strip(message.sdp),
      });
      for (const candidate of this.#candidates(message.c))
        await pc.addIceCandidate(candidate).catch(() => {});
    } catch {
      return this.#end(from, entry, true);
    }
    if (this.#mine.get(from) !== entry) return;
    if (pc.connectionState === "connected")
      return this.#done(from, entry, "ok", started);
    entry.timers.push(
      setTimeout(() => this.#done(from, entry, "failed", started), CONNECT_MS),
    );
  }

  #done(identity: string, entry: Mine, result: ProbeResult, started: number) {
    if (this.#mine.get(identity) !== entry) return;
    this.#setResult(identity, result);
    this.#o.onResult?.(identity, result, Date.now() - started);
    this.#end(identity, entry, false, result === "ok");
  }

  /** end our test; again later while they stream */
  #end(identity: string, entry: Mine, unanswered = false, connected = false) {
    if (this.#mine.get(identity) !== entry) return;
    this.#mine.delete(identity);
    this.#stop(identity, entry, !connected);
    if (this.#closed) return;
    let wait = AGAIN_MS;
    if (unanswered) {
      const times = (this.#unanswered.get(identity) ?? 0) + 1;
      this.#unanswered.set(identity, times);
      if (times <= 2) wait = UNANSWERED_AGAIN_MS;
    }
    // (only after a test that ran: one that found them not streaming waits
    // for the next stream)
    if (!entry.pc) return;
    this.#later(identity, wait);
  }

  /** close a test of ours (the streamer told, so its side closes too) */
  #stop(identity: string, entry: Mine, tell: boolean) {
    entry.timers.forEach(clearTimeout);
    entry.pc?.close();
    if (tell && entry.sent && !this.#closed)
      this.#o.send(identity, { t: "probe-bye", sid: entry.sid });
  }

  #later(identity: string, wait: number) {
    clearTimeout(this.#again.get(identity));
    this.#again.set(
      identity,
      setTimeout(() => {
        this.#again.delete(identity);
        this.check(identity);
      }, wait),
    );
  }

  // --- streamer side ---

  /** streamer: someone tests the link to us */
  async onProbe(from: string, message: ProbeMessage) {
    if (this.#closed || !this.#o.mayAnswer()) return;
    if (message.t !== "probe" || !dataOnly(message.sdp)) return;
    const now = Date.now();
    const asked = (this.#asked.get(from) ?? []).filter(
      (at) => now - at < 60_000,
    );
    if (asked.length >= PER_VIEWER) return;
    asked.push(now);
    this.#asked.set(from, asked);
    this.#dropTheirs(from);
    if (this.#theirs.size >= STREAMER_MAX) return;

    let pc: RTCPeerConnection;
    try {
      pc = this.#o.makePc();
    } catch {
      return;
    }
    const entry: Theirs = {
      sid: message.sid,
      pc,
      timer: setTimeout(() => this.#dropTheirs(from, entry), STREAMER_HOLD_MS),
    };
    this.#theirs.set(from, entry);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        // (the viewer saw it too: closed a moment later)
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => this.#dropTheirs(from, entry), 2000);
      } else if (pc.connectionState === "failed") this.#dropTheirs(from, entry);
    };
    try {
      await pc.setRemoteDescription({
        type: "offer",
        sdp: this.#o.strip(message.sdp),
      });
      for (const candidate of this.#candidates(message.c))
        await pc.addIceCandidate(candidate).catch(() => {});
      const found = this.#gather(pc);
      await pc.setLocalDescription(await pc.createAnswer());
      const c = await found;
      if (this.#theirs.get(from) !== entry) return;
      const sdp = pc.localDescription?.sdp;
      if (!sdp) return this.#dropTheirs(from, entry);
      this.#o.send(from, {
        t: "probe-answer",
        sid: message.sid,
        sdp: this.#o.strip(sdp),
        c,
      });
    } catch {
      this.#dropTheirs(from, entry);
    }
  }

  /** streamer: the viewer gave up on its test */
  onBye(from: string, sid: string) {
    const entry = this.#theirs.get(from);
    if (entry?.sid === sid) this.#dropTheirs(from, entry);
  }

  #dropTheirs(identity: string, entry?: Theirs) {
    const now = this.#theirs.get(identity);
    if (!now || (entry && now !== entry)) return;
    this.#theirs.delete(identity);
    clearTimeout(now.timer);
    now.pc.close();
  }

  // --- both ---

  /**
   * our public addresses, once found (or after GATHER_MS): over UDP only, the
   * ones the STUN servers saw first (the address that works across homes)
   */
  #gather(pc: RTCPeerConnection) {
    return new Promise<RTCIceCandidateInit[]>((resolve) => {
      const found: RTCIceCandidateInit[] = [];
      const finish = () => {
        clearTimeout(timer);
        pc.onicecandidate = null;
        const seen = (c: RTCIceCandidateInit) =>
          / typ srflx/.test(c.candidate ?? "") ? 0 : 1;
        resolve(
          found
            .sort((a, b) => seen(a) - seen(b))
            .slice(0, MAX_CANDIDATES),
        );
      };
      const timer = setTimeout(finish, GATHER_MS);
      pc.onicecandidate = (event) => {
        if (!event.candidate) return finish();
        const init = this.#o.shareable(event.candidate);
        if (init && !/ tcp /i.test(init.candidate ?? "") && found.length < 50)
          found.push(init);
      };
    });
  }

  #candidates(list: unknown) {
    if (!Array.isArray(list)) return [];
    return list
      .slice(0, MAX_CANDIDATES)
      .map((c) => this.#o.acceptable(c))
      .filter((c): c is RTCIceCandidateInit => !!c);
  }

  /**
   * our network may have changed (the link to the voice server came back):
   * results and waits are dropped, everyone is tested again
   */
  restart() {
    this.#again.forEach(clearTimeout);
    this.#again.clear();
    this.#unanswered.clear();
    this.#setResults(new Map());
  }

  /** they left or stopped streaming: their test and result go */
  forget(identity: string) {
    const entry = this.#mine.get(identity);
    if (entry) {
      this.#mine.delete(identity);
      this.#stop(identity, entry, true);
    }
    clearTimeout(this.#again.get(identity));
    this.#again.delete(identity);
    this.#unanswered.delete(identity);
    this.#setResult(identity);
  }

  /** they left the call (also tests they made of us) */
  left(identity: string) {
    this.forget(identity);
    this.#dropTheirs(identity);
    this.#asked.delete(identity);
  }

  close() {
    this.#closed = true;
    for (const identity of [...this.#mine.keys()]) this.forget(identity);
    for (const identity of [...this.#theirs.keys()]) this.#dropTheirs(identity);
    this.#again.forEach(clearTimeout);
    this.#again.clear();
    this.#asked.clear();
  }
}
