import {
  LocalAudioTrack,
  type RemoteParticipant,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { type Accessor, createSignal } from "solid-js";

/**
 * Konkord: voice straight between two people when the way to the voice server
 * is long.
 *
 * Some operators reach our voice server the long way
 * round: 200 to 400 ms of round trip instead of 60, while the way between two
 * homes stays short. The microphone keeps going to the server for everyone,
 * but whoever measures a long round trip for a while asks the others in the
 * call for a direct link (like the screen share has), sends their voice over
 * it, and plays the voice that arrives on it instead of the server's copy.
 * Measured with +200 ms each way to the server: 363 ms through the
 * server, 72 ms direct; with nothing added, 170 against 81.
 *
 * Nothing changes on the server. An app without this ignores the messages and
 * keeps hearing everyone through the server. A link that fails, or turns out
 * slower than the server, is left aside and the server's copy is heard again.
 */

const TOPIC = "konkord.voice";

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
];

/** Round trip to the server from which direct links are asked for */
export const ASK_RTT_MS = 150;
/** ...once it has stayed that high this long (a moment changes nothing) */
export const ASK_AFTER_MS = 10_000;
/** A direct link is used when it beats the server by this much */
export const USE_MARGIN_MS = 40;
/** A direct link worse than this helps nobody */
export const MAX_DIRECT_RTT_MS = 300;

/** A link's sound is switched to or away from at most this often: the switch
 * itself is audible (a word cut or repeated) */
export const MIN_SWITCH_MS = 30_000;
/** Packets lost over the last check that make a link not worth hearing */
export const MAX_LOSS = 0.05;
/** No packets for this many checks: the link is dead (the server's copy is
 * heard again at once, whatever the time since the last switch) */
export const DEAD_TICKS = 2;
const TICK_MS = 2000;
const CONNECT_TIMEOUT_MS = 15_000;
const DISCONNECTED_MS = 5000;
const RETRY_MS = 60_000;
const MAX_LINKS = 7;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_SDP_BYTES = 48 * 1024;

/**
 * Pure: whether the way to the server has been long enough, for long enough,
 * to ask the others for direct links
 */
export class AskPolicy {
  #badSince: number | undefined;

  update(serverRtt: number | undefined, now: number): boolean {
    if (serverRtt === undefined || serverRtt < ASK_RTT_MS) {
      this.#badSince = undefined;
      return false;
    }
    this.#badSince ??= now;
    return now - this.#badSince >= ASK_AFTER_MS;
  }
}

/**
 * Pure: whether a link's sound should be heard instead of the server's copy.
 * With hysteresis: it starts when clearly better and stays until clearly
 * worse, so the sound doesn't jump between the two every check.
 * @param current heard directly right now
 * @param directRtt round trip of the link, undefined before it is measured
 * @param serverRtt our round trip to the server
 * @param askedByPeer the other side asked: their way to the server is long,
 * so their voice through the server is late whatever ours is
 */
export function directUsable(
  current: boolean,
  directRtt: number | undefined,
  serverRtt: number | undefined,
  askedByPeer: boolean,
): boolean {
  if (directRtt === undefined || directRtt > MAX_DIRECT_RTT_MS) return false;
  if (askedByPeer) return true;
  if (serverRtt === undefined) return current;
  return current
    ? directRtt < serverRtt + USE_MARGIN_MS
    : directRtt + USE_MARGIN_MS < serverRtt;
}

/**
 * Pure: the sound of a link may only be switched to or away from now and
 * then, so unstable internet doesn't make the voice jump between the two ways
 * every check; a dead or lossy link is left at once
 */
export class SwitchPolicy {
  #switchedAt = -Infinity;

  /**
   * @param current heard directly right now
   * @param wanted what the measures say
   * @param urgent the link is dead or lossy: no waiting
   * @returns what to hear now
   */
  decide(current: boolean, wanted: boolean, now: number, urgent = false): boolean {
    if (wanted === current) return current;
    if (!urgent && now - this.#switchedAt < MIN_SWITCH_MS) return current;
    this.#switchedAt = now;
    return wanted;
  }
}

/**
 * Pure: whether packets keep arriving on a link and how many are lost, from
 * the inbound counters read every check
 */
export class LinkHealth {
  #received: number | undefined;
  #lost = 0;
  #still = 0;

  update(packetsReceived: number | undefined, packetsLost: number | undefined) {
    if (packetsReceived === undefined) return { dead: false, lossy: false };
    const gotMore = this.#received === undefined || packetsReceived > this.#received;
    this.#still = gotMore ? 0 : this.#still + 1;
    const newLost = Math.max(0, (packetsLost ?? 0) - this.#lost);
    const newGot = this.#received === undefined ? packetsReceived : packetsReceived - this.#received;
    this.#received = packetsReceived;
    this.#lost = packetsLost ?? 0;
    const total = newGot + newLost;
    return {
      dead: this.#still >= DEAD_TICKS,
      lossy: total > 0 && newLost / total > MAX_LOSS,
    };
  }
}

/**
 * Pure: two people offering each other at once: the one whose identity sorts
 * first keeps its offer, the other answers it instead
 */
export function keepsOwnOffer(mine: string, theirs: string) {
  return mine < theirs;
}

type Message =
  | { t: "offer"; sid: string; sdp: string; asked: boolean }
  | { t: "answer"; sid: string; sdp: string }
  | { t: "ice"; sid: string; c: RTCIceCandidateInit }
  | { t: "no"; sid: string }
  | { t: "bye"; sid: string };

export type DirectVoiceTrack = { identity: string; track: MediaStreamTrack };

export type DirectVoiceInfo = {
  identity: string;
  connected: boolean;
  directRtt?: number;
  /** bytes sent on the link so far */
  bytesSent?: number;
  /** heard directly (otherwise the server's copy) */
  usable: boolean;
  asked: boolean;
  askedByPeer: boolean;
};

type Link = {
  identity: string;
  sid: string;
  pc: RTCPeerConnection;
  /** we started it: our way to the server is long */
  asked: boolean;
  /** they started it: theirs is */
  askedByPeer: boolean;
  sender?: RTCRtpSender;
  track?: MediaStreamTrack;
  remoteSet: boolean;
  queued: RTCIceCandidateInit[];
  connected: boolean;
  directRtt?: number;
  bytesSent?: number;
  usable: boolean;
  since: number;
  timers: ReturnType<typeof setTimeout>[];
  switching: SwitchPolicy;
  health: LinkHealth;
};

export type DirectVoiceOptions = {
  /** on our voice server only */
  enabled: () => boolean;
  /** the microphone as the server gets it (after noise suppression) */
  track: () => MediaStreamTrack | undefined;
  /** our round trip to the server; the default reads the microphone's stats */
  serverRtt?: () => Promise<number | undefined>;
  now?: () => number;
  /** for the log and the tests */
  onEvent?: (event: string, identity: string, detail?: string) => void;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const VOICE_BITRATE = 48_000;

/**
 * Pure: an SDP asking the other side to send next to nothing during silence
 * (Opus DTX): a copy per person shouldn't go up all the time
 */
export function withDtx(sdp: string) {
  return sdp.replace(/^(a=fmtp:\d+ .*useinbandfec=1)(?!.*usedtx)(.*)$/gm, "$1;usedtx=1$2");
}

let sidCounter = 0;
const newSid = () => `${Date.now().toString(36)}-${(sidCounter++).toString(36)}`;

function acceptableCandidate(value: unknown): RTCIceCandidateInit | undefined {
  const c = value as RTCIceCandidateInit | null;
  if (!c || typeof c !== "object") return;
  if (typeof c.candidate !== "string" || c.candidate.length > 512) return;
  if (c.sdpMid !== undefined && c.sdpMid !== null && (typeof c.sdpMid !== "string" || c.sdpMid.length > 16)) return;
  if (
    c.sdpMLineIndex !== undefined &&
    c.sdpMLineIndex !== null &&
    (typeof c.sdpMLineIndex !== "number" || c.sdpMLineIndex < 0 || c.sdpMLineIndex > 16)
  )
    return;
  return { candidate: c.candidate, sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null };
}

export class DirectVoice {
  #room: Room;
  #options: DirectVoiceOptions;
  #links = new Map<string, Link>();
  #retryAt = new Map<string, number>();
  #ask = new AskPolicy();
  #ticking = false;
  #closed = false;
  #lastTrack: MediaStreamTrack | undefined;
  #timer: ReturnType<typeof setInterval>;
  #voices: Accessor<DirectVoiceTrack[]>;
  #setVoices: (voices: DirectVoiceTrack[]) => void;
  #asking: Accessor<boolean>;
  #setAsking: (asking: boolean) => void;
  #serverRttValue: Accessor<number | undefined>;
  #setServerRttValue: (rtt: number | undefined) => void;

  constructor(room: Room, options: DirectVoiceOptions) {
    this.#room = room;
    this.#options = options;
    [this.#voices, this.#setVoices] = createSignal<DirectVoiceTrack[]>([]);
    [this.#asking, this.#setAsking] = createSignal(false);
    [this.#serverRttValue, this.#setServerRttValue] = createSignal<number | undefined>();
    room.on(RoomEvent.DataReceived, this.#onData);
    room.on(RoomEvent.ParticipantDisconnected, this.#onLeft);
    room.on(RoomEvent.Disconnected, this.#onRoomGone);
    this.#timer = setInterval(() => void this.#tick(), TICK_MS);
  }

  /** The voices arriving directly that should be heard instead of the server's */
  voices() {
    return this.#voices();
  }

  /** Whether we are asking the others for direct links (our way is long) */
  asking() {
    return this.#asking();
  }

  /** Our last measured round trip to the server */
  serverRtt() {
    return this.#serverRttValue();
  }

  /** Heard directly from this person right now */
  hears(identity: string) {
    return this.#voices().some((voice) => voice.identity === identity);
  }

  info(): DirectVoiceInfo[] {
    return [...this.#links.values()].map((link) => ({
      identity: link.identity,
      connected: link.connected,
      directRtt: link.directRtt,
      bytesSent: link.bytesSent,
      usable: link.usable,
      asked: link.asked,
      askedByPeer: link.askedByPeer,
    }));
  }

  /** The microphone changed (device, noise suppression): every link sends the new one */
  setTrack(track: MediaStreamTrack | undefined) {
    this.#lastTrack = track;
    for (const link of this.#links.values()) {
      void link.sender?.replaceTrack(track ?? null).catch(() => {});
    }
  }

  /** Every link goes (without a word when `tell` is false: for the tests, a link that died) */
  dropAll(tell = true) {
    for (const link of [...this.#links.values()]) {
      if (tell) this.#send(link.identity, { t: "bye", sid: link.sid });
      this.#drop(link, false);
    }
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    clearInterval(this.#timer);
    this.#room.off(RoomEvent.DataReceived, this.#onData);
    this.#room.off(RoomEvent.ParticipantDisconnected, this.#onLeft);
    this.#room.off(RoomEvent.Disconnected, this.#onRoomGone);
    for (const link of [...this.#links.values()]) {
      this.#send(link.identity, { t: "bye", sid: link.sid });
      this.#drop(link, false);
    }
    this.#setVoices([]);
    this.#setAsking(false);
  }

  // --- deciding ---

  async #tick() {
    if (this.#closed || this.#ticking || !this.#options.enabled()) return;
    this.#ticking = true;
    try {
      const now = this.#now();
      // the microphone can change under us (another device picked)
      const track = this.#options.track();
      if (track !== this.#lastTrack) this.setTrack(track);
      const serverRtt = await (this.#options.serverRtt ?? this.#defaultServerRtt)();
      if (this.#closed) return;
      this.#setServerRttValue(serverRtt);
      const ask = this.#ask.update(serverRtt, now);
      if (ask !== this.#asking()) {
        this.#setAsking(ask);
        this.#options.onEvent?.(ask ? "asking" : "not asking", "", `${Math.round(serverRtt ?? 0)} ms`);
      }
      if (ask) {
        for (const participant of this.#room.remoteParticipants.values()) {
          if (this.#links.size >= MAX_LINKS) break;
          const identity = participant.identity;
          if (this.#links.has(identity)) continue;
          if ((this.#retryAt.get(identity) ?? 0) > now) continue;
          void this.#offer(identity);
        }
      }
      let changed = false;
      for (const link of [...this.#links.values()]) {
        if (!link.connected) continue;
        const measured = await this.#measure(link.pc);
        if (this.#links.get(link.identity) !== link) continue;
        link.directRtt = measured.rtt;
        link.bytesSent = measured.bytesSent;
        const { dead, lossy } = link.health.update(measured.packetsReceived, measured.packetsLost);
        // nothing arriving: the server's copy until it comes back. The link
        // stays (someone without a microphone sends nothing at all); a link
        // really gone ends through its connection state
        const wanted = !dead && !lossy && directUsable(link.usable, link.directRtt, serverRtt, link.askedByPeer);
        const usable = link.switching.decide(link.usable, wanted, now, dead || lossy);
        if (usable !== link.usable) {
          link.usable = usable;
          changed = true;
          this.#options.onEvent?.(usable ? "direct" : "server", link.identity, `direct ${Math.round(link.directRtt ?? 0)} ms, server ${Math.round(serverRtt ?? 0)} ms${lossy ? ", lossy" : ""}`);
        }
      }
      if (changed) this.#publish();
    } finally {
      this.#ticking = false;
    }
  }

  #now() {
    return this.#options.now?.() ?? Date.now();
  }

  /** Our round trip to the server: what it reports back about our microphone,
   * or the subscriber connection's pair when we send nothing */
  #defaultServerRtt = async (): Promise<number | undefined> => {
    const mic = this.#room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (mic instanceof LocalAudioTrack && mic.sender) {
      const report = await mic.sender.getStats().catch(() => undefined);
      let rtt: number | undefined;
      report?.forEach((entry) => {
        if (entry.type === "remote-inbound-rtp" && typeof entry.roundTripTime === "number")
          rtt = entry.roundTripTime * 1000;
      });
      if (rtt !== undefined) return rtt;
    }
    const engine = (this.#room as unknown as { engine?: { pcManager?: { subscriber?: { pc?: RTCPeerConnection } } } }).engine;
    const pc = engine?.pcManager?.subscriber?.pc;
    return pc ? this.#pairRtt(pc) : undefined;
  };

  async #pairRtt(pc: RTCPeerConnection): Promise<number | undefined> {
    return (await this.#measure(pc)).rtt;
  }

  /** A link's round trip and what arrived on it */
  async #measure(pc: RTCPeerConnection) {
    const report = await pc.getStats().catch(() => undefined);
    const out: { rtt?: number; packetsReceived?: number; packetsLost?: number; bytesSent?: number } = {};
    report?.forEach((entry) => {
      if (entry.type === "candidate-pair" && entry.nominated && typeof entry.currentRoundTripTime === "number")
        out.rtt = entry.currentRoundTripTime * 1000;
      if (entry.type === "outbound-rtp" && entry.kind === "audio" && typeof entry.bytesSent === "number")
        out.bytesSent = entry.bytesSent;
      if (entry.type === "inbound-rtp" && entry.kind === "audio") {
        if (typeof entry.packetsReceived === "number") out.packetsReceived = entry.packetsReceived;
        if (typeof entry.packetsLost === "number") out.packetsLost = entry.packetsLost;
      }
    });
    return out;
  }

  #publish() {
    this.#setVoices(
      [...this.#links.values()].flatMap((link) =>
        link.usable && link.track ? [{ identity: link.identity, track: link.track }] : [],
      ),
    );
  }

  // --- links ---

  #newLink(identity: string, sid: string, asked: boolean, askedByPeer: boolean): Link {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const link: Link = {
      identity,
      sid,
      pc,
      asked,
      askedByPeer,
      remoteSet: false,
      queued: [],
      connected: false,
      usable: false,
      since: this.#now(),
      timers: [],
      switching: new SwitchPolicy(),
      health: new LinkHealth(),
    };
    this.#links.set(identity, link);
    pc.onicecandidate = (event) => {
      if (event.candidate?.candidate) this.#send(identity, { t: "ice", sid, c: event.candidate.toJSON() });
    };
    pc.ontrack = (event) => {
      if (event.track.kind !== "audio") return;
      link.track = event.track;
      if (link.usable) this.#publish();
    };
    pc.onconnectionstatechange = () => {
      if (this.#links.get(identity) !== link) return;
      if (pc.connectionState === "connected" && !link.connected) {
        link.connected = true;
        this.#options.onEvent?.("connected", identity, `${this.#now() - link.since} ms`);
      } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.#options.onEvent?.("failed", identity, pc.connectionState);
        this.#drop(link, true);
      } else if (pc.connectionState === "disconnected") {
        link.timers.push(
          setTimeout(() => {
            if (this.#links.get(identity) === link && pc.connectionState === "disconnected") {
              this.#options.onEvent?.("failed", identity, "disconnected");
              this.#drop(link, true);
            }
          }, DISCONNECTED_MS),
        );
      }
    };
    link.timers.push(
      setTimeout(() => {
        if (this.#links.get(identity) === link && !link.connected) {
          this.#options.onEvent?.("failed", identity, "timeout");
          this.#drop(link, true);
        }
      }, CONNECT_TIMEOUT_MS),
    );
    return link;
  }

  async #offer(identity: string) {
    const sid = newSid();
    const link = this.#newLink(identity, sid, true, false);
    try {
      const transceiver = link.pc.addTransceiver(this.#options.track() ?? "audio", {
        direction: "sendrecv",
        sendEncodings: [{ maxBitrate: VOICE_BITRATE }],
      });
      link.sender = transceiver.sender;
      const offer = await link.pc.createOffer();
      await link.pc.setLocalDescription(offer);
      if (this.#links.get(identity) !== link) return;
      this.#send(identity, { t: "offer", sid, sdp: withDtx(offer.sdp ?? ""), asked: true });
      this.#options.onEvent?.("offered", identity);
    } catch (error) {
      this.#options.onEvent?.("failed", identity, `offer ${String(error).slice(0, 80)}`);
      this.#drop(link, true);
    }
  }

  async #onOffer(from: string, message: { sid: string; sdp: string; asked: boolean }) {
    if (!this.#options.enabled()) return this.#send(from, { t: "no", sid: message.sid });
    const existing = this.#links.get(from);
    if (existing) {
      // both offered at once: one keeps its offer, the other answers
      if (existing.asked && !existing.remoteSet && keepsOwnOffer(this.#room.localParticipant.identity, from)) return;
      if (existing.sid === message.sid) return;
      this.#drop(existing, false);
    }
    if (this.#links.size >= MAX_LINKS) return this.#send(from, { t: "no", sid: message.sid });
    const link = this.#newLink(from, message.sid, false, message.asked);
    try {
      await link.pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
      link.remoteSet = true;
      for (const candidate of link.queued.splice(0)) await link.pc.addIceCandidate(candidate).catch(() => {});
      const transceiver = link.pc.getTransceivers()[0];
      if (transceiver) {
        transceiver.direction = "sendrecv";
        link.sender = transceiver.sender;
        await transceiver.sender.replaceTrack(this.#options.track() ?? null).catch(() => {});
      }
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      if (this.#links.get(from) !== link) return;
      if (link.sender) {
        const parameters = link.sender.getParameters();
        if (parameters.encodings?.[0]) {
          parameters.encodings[0].maxBitrate = VOICE_BITRATE;
          await link.sender.setParameters(parameters).catch(() => {});
        }
      }
      this.#send(from, { t: "answer", sid: message.sid, sdp: withDtx(answer.sdp ?? "") });
      this.#options.onEvent?.("answered", from);
    } catch (error) {
      this.#options.onEvent?.("failed", from, `answer ${String(error).slice(0, 80)}`);
      this.#drop(link, true);
    }
  }

  async #onAnswer(from: string, message: { sid: string; sdp: string }) {
    const link = this.#links.get(from);
    if (!link || link.sid !== message.sid || !link.asked || link.remoteSet) return;
    try {
      await link.pc.setRemoteDescription({ type: "answer", sdp: message.sdp });
      link.remoteSet = true;
      for (const candidate of link.queued.splice(0)) await link.pc.addIceCandidate(candidate).catch(() => {});
    } catch (error) {
      this.#options.onEvent?.("failed", from, `remote answer ${String(error).slice(0, 80)}`);
      this.#drop(link, true);
    }
  }

  #drop(link: Link, retry: boolean) {
    if (this.#links.get(link.identity) === link) this.#links.delete(link.identity);
    for (const timer of link.timers) clearTimeout(timer);
    link.pc.onicecandidate = null;
    link.pc.ontrack = null;
    link.pc.onconnectionstatechange = null;
    link.pc.close();
    if (retry) this.#retryAt.set(link.identity, this.#now() + RETRY_MS);
    this.#publish();
  }

  // --- signalling ---

  #send(identity: string, message: Message) {
    if (this.#closed) return;
    void this.#room.localParticipant
      .publishData(encoder.encode(JSON.stringify(message)), {
        reliable: true,
        topic: TOPIC,
        destinationIdentities: [identity],
      })
      .catch(() => {});
  }

  #onData = (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
    if (topic !== TOPIC || !participant || this.#closed) return;
    if (payload.byteLength > MAX_MESSAGE_BYTES) return;
    let message: Message;
    try {
      message = JSON.parse(decoder.decode(payload));
    } catch {
      return;
    }
    if (!message || typeof message !== "object" || typeof message.sid !== "string" || message.sid.length > 40) return;
    const from = participant.identity;
    switch (message.t) {
      case "offer":
        if (typeof message.sdp !== "string" || message.sdp.length > MAX_SDP_BYTES) return;
        return void this.#onOffer(from, { sid: message.sid, sdp: message.sdp, asked: message.asked === true });
      case "answer":
        if (typeof message.sdp !== "string" || message.sdp.length > MAX_SDP_BYTES) return;
        return void this.#onAnswer(from, { sid: message.sid, sdp: message.sdp });
      case "ice": {
        const link = this.#links.get(from);
        const candidate = acceptableCandidate(message.c);
        if (!link || link.sid !== message.sid || !candidate) return;
        if (!link.remoteSet) {
          if (link.queued.length < 64) link.queued.push(candidate);
          return;
        }
        void link.pc.addIceCandidate(candidate).catch(() => {});
        return;
      }
      case "no":
      case "bye": {
        const link = this.#links.get(from);
        if (!link || link.sid !== message.sid) return;
        this.#options.onEvent?.(message.t === "no" ? "refused" : "bye", from);
        this.#drop(link, message.t === "no");
        return;
      }
    }
  };

  #onLeft = (participant: RemoteParticipant) => {
    const link = this.#links.get(participant.identity);
    if (link) this.#drop(link, false);
    this.#retryAt.delete(participant.identity);
  };

  #onRoomGone = () => this.close();
}
