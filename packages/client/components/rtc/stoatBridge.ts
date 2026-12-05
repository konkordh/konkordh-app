/**
 * Konkord: people on Konkordh talk through our
 * voice server, people on Stoat's own app through Stoat's, and both hear each
 * other in every call. No server in between: each Konkordh app is also in the
 * channel's call on Stoat's server (stoatBackup.ts keeps that one connection)
 * and:
 *   - sends its own microphone there too (a copy of the sound our server
 *     gets, after noise suppression), published once and sent only while
 *     someone is only there and ours is open: switched on at once, so the
 * first words aren't lost;
 *   - plays the voice of whoever is only there (someone also in our call is
 *     heard through ours alone: nobody twice, no loop);
 *   - lists their camera and stream as tiles of our call, and receives the
 *     cameras the viewer sees (their streams, once watched, come through
 *     stoatBackup.ts: watchThere);
 *   - puts a copy of our camera there (up to 720p) while someone is only
 *     there: Stoat's server sends it on only while someone looks (dynacast).
 *     Our stream's copy is stoatBackup.ts's.
 * For Stoat, each of us only does what anyone on its app does.
 */
import { type Accessor, createSignal } from "solid-js";
import type { TrackReferenceOrPlaceholder } from "solid-livekit-components";

import {
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type Room,
  DisconnectReason,
  LocalAudioTrack,
  LocalVideoTrack,
  RoomEvent,
  Track,
} from "livekit-client";

import type { DirectVoiceTrack } from "./directVoice";
import { isPerson } from "./robots";
import { stoatCopy } from "./stoatBackup";

/** our voice on Stoat's call: speech, no more (livekit's default is 48k + RED) */
const BRIDGE_BITRATE = 32_000;
/** our camera on Stoat's call: Stoat's own limit, 720p 30 */
const CAMERA_COPY_HEIGHT = 720;
const CAMERA_COPY_BITRATE = 1_200_000;

/**
 * Who in Stoat's call is only there: a person (not our robot), not this
 * account, not in our call (heard through ours)
 */
export function onlyOnStoat(
  stoatIds: Iterable<string>,
  oursIds: ReadonlySet<string>,
  me: string | undefined,
) {
  return [...stoatIds].filter(
    (id) => id !== me && isPerson(id) && !oursIds.has(id),
  );
}

export class StoatBridge {
  #ours: Room;
  #stoat?: Room;
  #mic?: MediaStreamTrack;
  #micMuted = true;
  /** our microphone's copy on Stoat's call */
  #sent?: LocalAudioTrack;
  #publishing = false;
  #closed = false;
  /** our camera (on) and its copy on Stoat's call */
  #camera?: MediaStreamTrack;
  #cameraSent?: LocalVideoTrack;
  #cameraPublishing = false;
  /** when its copy went up (Stoat taking us out right after: refused) */
  #cameraSentAt = 0;
  /** the camera whose copy Stoat refused or can't take: not tried again */
  #cameraRefused?: MediaStreamTrack;

  /** voices of people only on Stoat's side, to play (DirectVoicePlayer) */
  voices: Accessor<DirectVoiceTrack[]>;
  #setVoices: (voices: DirectVoiceTrack[]) => void;
  /** whether we are in Stoat's call (the door is open) */
  connected: Accessor<boolean>;
  #setConnected: (connected: boolean) => void;
  /** people only on Stoat's side */
  people: Accessor<string[]>;
  #setPeople: (people: string[]) => void;
  /** their camera (or picture) and stream, as tiles of our call */
  tracks: Accessor<TrackReferenceOrPlaceholder[]>;
  #setTracks: (tracks: TrackReferenceOrPlaceholder[]) => void;
  /** their cameras we receive, by person */
  cameras: Accessor<ReadonlyMap<string, MediaStream>>;
  #setCameras: (cameras: ReadonlyMap<string, MediaStream>) => void;
  /** whose camera the viewer sees (not left out, accepted) */
  #seen: ReadonlySet<string> = new Set();
  /** who they are or what they publish changed (state re-applies watching) */
  #onChange?: () => void;

  constructor(ours: Room, onChange?: () => void) {
    this.#ours = ours;
    this.#onChange = onChange;
    const [connected, setConnected] = createSignal(false);
    this.connected = connected;
    this.#setConnected = setConnected;
    const [tracks, setTracks] = createSignal<TrackReferenceOrPlaceholder[]>([]);
    const [cameras, setCameras] = createSignal<
      ReadonlyMap<string, MediaStream>
    >(new Map());
    this.tracks = tracks;
    this.#setTracks = setTracks;
    this.cameras = cameras;
    this.#setCameras = setCameras;
    const [voices, setVoices] = createSignal<DirectVoiceTrack[]>([]);
    const [people, setPeople] = createSignal<string[]>([]);
    this.voices = voices;
    this.#setVoices = setVoices;
    this.people = people;
    this.#setPeople = setPeople;
    ours.on(RoomEvent.ParticipantConnected, this.#sync);
    ours.on(RoomEvent.ParticipantDisconnected, this.#sync);
  }

  /**
   * Stoat's call (connected, or gone: undefined, and why), from
   * stoatBackup.ts
   */
  setStoat(room: Room | undefined, why?: DisconnectReason) {
    if (this.#closed || room === this.#stoat) return;
    const old = this.#stoat;
    // (Stoat took us out just as our camera's copy went up: not again,
    // or it would take us out over and over)
    if (
      old &&
      why === DisconnectReason.PARTICIPANT_REMOVED &&
      (this.#cameraPublishing ||
        (this.#cameraSent && Date.now() - this.#cameraSentAt < 10_000))
    ) {
      this.#cameraRefused = this.#camera;
      console.warn("[konkord] bridge: Stoat refused our camera's copy");
    }
    if (old) {
      old.off(RoomEvent.ParticipantConnected, this.#sync);
      old.off(RoomEvent.ParticipantDisconnected, this.#sync);
      old.off(RoomEvent.TrackPublished, this.#onPublished);
      old.off(RoomEvent.TrackUnpublished, this.#sync);
      old.off(RoomEvent.TrackMuted, this.#sync);
      old.off(RoomEvent.TrackUnmuted, this.#sync);
      old.off(RoomEvent.TrackSubscribed, this.#onSubscribed);
      old.off(RoomEvent.TrackUnsubscribed, this.#onUnsubscribed);
    }
    // (its publication went with the old connection)
    this.#dropSent();
    this.#dropCamera();
    this.#stoat = room;
    this.#setConnected(!!room);
    if (room) {
      room.on(RoomEvent.ParticipantConnected, this.#sync);
      room.on(RoomEvent.ParticipantDisconnected, this.#sync);
      room.on(RoomEvent.TrackPublished, this.#onPublished);
      room.on(RoomEvent.TrackUnpublished, this.#sync);
      room.on(RoomEvent.TrackMuted, this.#sync);
      room.on(RoomEvent.TrackUnmuted, this.#sync);
      room.on(RoomEvent.TrackSubscribed, this.#onSubscribed);
      room.on(RoomEvent.TrackUnsubscribed, this.#onUnsubscribed);
    }
    this.#sync();
  }

  /**
   * Our microphone as our server gets it (after noise suppression; another
   * track when the processing changes) and whether it is muted
   */
  setMic(track: MediaStreamTrack | undefined, muted: boolean) {
    if (this.#closed) return;
    const changed = track !== this.#mic;
    this.#mic = track;
    this.#micMuted = muted || !track;
    if (changed) this.#swapMic();
    void this.#applyMute();
    this.#sync();
  }

  /** the same publication on Stoat's call, our microphone now in it */
  #swapMic() {
    const sent = this.#sent;
    if (!sent || this.#mic?.id === this.#sentFrom) return;
    const copy = this.#mic?.clone();
    if (!copy) return this.#dropSent();
    // (read now, not from the track: livekit swaps it only after its awaits,
    // and two swaps in a row would leave a copy open)
    const old = this.#sentCopy;
    this.#sentCopy = copy;
    this.#sentFrom = this.#mic?.id;
    // (livekit never stops a track it was given: the old copy is ours to stop)
    void sent.replaceTrack(copy, true).then(
      () => {
        old?.stop();
        if (this.#sent !== sent) copy.stop();
      },
      () => {
        copy.stop();
        if (this.#sentCopy !== copy) return;
        this.#sentCopy = old;
        this.#sentFrom = undefined;
      },
    );
  }
  /** the microphone the copy on Stoat's call was made of, and that copy */
  #sentFrom?: string;
  #sentCopy?: MediaStreamTrack;

  /** Our camera, while it is on (another track when it changes) */
  setCamera(track: MediaStreamTrack | undefined) {
    if (this.#closed || track === this.#camera) return;
    this.#camera = track;
    this.#dropCamera();
    void this.#publishCamera();
  }

  async #publishCamera() {
    const stoat = this.#stoat;
    const source = this.#camera;
    if (
      !stoat ||
      !source ||
      !this.#wanted ||
      this.#cameraSent ||
      this.#cameraPublishing ||
      source === this.#cameraRefused
    )
      return;
    this.#cameraPublishing = true;
    let copy: MediaStreamTrack | undefined;
    try {
      copy = await stoatCopy(source, CAMERA_COPY_HEIGHT, 30);
      if (!copy) {
        this.#cameraRefused = source;
        return;
      }
      const sent = new LocalVideoTrack(copy, undefined, true);
      await stoat.localParticipant.publishTrack(sent, {
        source: Track.Source.Camera,
        simulcast: false,
        videoEncoding: { maxBitrate: CAMERA_COPY_BITRATE, maxFramerate: 30 },
      });
      if (
        this.#closed ||
        stoat !== this.#stoat ||
        source !== this.#camera ||
        !this.#wanted
      ) {
        void stoat.localParticipant.unpublishTrack(sent, true).catch(() => {});
        copy.stop();
      } else {
        this.#cameraSent = sent;
        this.#cameraSentAt = Date.now();
      }
    } catch (err) {
      copy?.stop();
      // (not tried again for this camera: a refusal would come back at once,
      // review 04/12; turning the camera off and on tries again. The door
      // closing meanwhile is no refusal)
      if (stoat === this.#stoat && !this.#closed) this.#cameraRefused = source;
      console.warn(
        "[konkord] bridge: couldn't put our camera on Stoat's call",
        err,
      );
    } finally {
      this.#cameraPublishing = false;
    }
    // (another camera, another door or someone only there meanwhile: tried
    // again; a refused camera stops it)
    if (!this.#cameraSent && !this.#closed) void this.#publishCamera();
  }

  #dropCamera() {
    const sent = this.#cameraSent;
    this.#cameraSent = undefined;
    if (!sent) return;
    void this.#stoat?.localParticipant
      .unpublishTrack(sent, true)
      .catch(() => {});
    sent.mediaStreamTrack.stop();
  }

  /** Whose camera the viewer sees, out of everyone (state.#applyCameras) */
  setSeen(seen: ReadonlySet<string>) {
    if (
      this.#closed ||
      (seen.size === this.#seen.size &&
        [...seen].every((id) => this.#seen.has(id)))
    )
      return;
    this.#seen = seen;
    this.#sync();
  }

  /** Whether this person is only on Stoat's side and streams there */
  streams(identity: string) {
    return (
      this.people().includes(identity) &&
      !!this.#stoat?.remoteParticipants
        .get(identity)
        ?.getTrackPublication(Track.Source.ScreenShare)
    );
  }

  #stoatOnly() {
    const stoat = this.#stoat;
    if (!stoat) return [];
    return onlyOnStoat(
      stoat.remoteParticipants.keys(),
      new Set(this.#ours.remoteParticipants.keys()),
      this.#ours.localParticipant.identity,
    );
  }

  /** brings what we send and play in line with who is only on Stoat's side */
  #sync = () => {
    if (this.#closed) return;
    const only = this.#stoatOnly();
    const before = this.people();
    if (
      only.length !== before.length ||
      only.some((id) => !before.includes(id))
    )
      this.#setPeople(only);

    // their voices: subscribed while they are only there; their cameras
    // while the viewer sees them too
    const stoat = this.#stoat;
    const tracks: TrackReferenceOrPlaceholder[] = [];
    if (stoat)
      for (const participant of stoat.remoteParticipants.values()) {
        const identity = participant.identity;
        const there = only.includes(identity);
        const mic = participant.getTrackPublication(Track.Source.Microphone);
        if (mic && mic.isSubscribed !== there) mic.setSubscribed(there);
        const camera = participant.getTrackPublication(Track.Source.Camera);
        const see = there && this.#seen.has(identity);
        if (camera && camera.isSubscribed !== see) camera.setSubscribed(see);
        if (!there) continue;
        tracks.push(
          camera
            ? { participant, publication: camera, source: Track.Source.Camera }
            : { participant, source: Track.Source.Camera },
        );
        const screen = participant.getTrackPublication(
          Track.Source.ScreenShare,
        );
        if (screen)
          tracks.push({
            participant,
            publication: screen,
            source: Track.Source.ScreenShare,
          });
      }
    // (told on: what the tiles show or who is there changed)
    const shape = tracks
      .map(
        (t) =>
          `${t.participant.identity}:${t.source}:${t.publication?.trackSid ?? ""}:${t.publication?.isMuted ?? ""}`,
      )
      .join(",");
    const changed = shape !== this.#shape;
    this.#shape = shape;
    if (changed) console.info(`[konkord] bridge: tiles ${shape || "none"}`);
    if (changed) this.#setTracks(tracks);
    this.#setVoices(
      this.voices().filter((voice) => only.includes(voice.identity)),
    );
    const cameras = this.cameras();
    if (
      [...cameras.keys()].some(
        (id) => !only.includes(id) || !this.#seen.has(id),
      )
    )
      this.#setCameras(
        new Map(
          [...cameras].filter(
            ([id]) => only.includes(id) && this.#seen.has(id),
          ),
        ),
      );

    // our voice: published once, sent while someone is only there
    const wanted = only.length > 0;
    if (wanted !== this.#wanted) {
      this.#wanted = wanted;
      console.info(
        wanted
          ? "[konkord] bridge: someone only on Stoat's side, our voice goes there"
          : "[konkord] bridge: nobody only on Stoat's side, our voice stops going there",
      );
    }
    void this.#publish();
    void this.#applyMute();
    if (wanted) void this.#publishCamera();
    else this.#dropCamera();
    if (changed) this.#onChange?.();
  };
  /** what the tiles showed last (see #sync) */
  #shape = "";
  /** someone only on Stoat's side: our voice goes there */
  #wanted = false;

  async #publish() {
    const stoat = this.#stoat;
    if (!stoat || this.#sent || this.#publishing || !this.#mic) return;
    this.#publishing = true;
    const from = this.#mic;
    const copy = from.clone();
    const sent = new LocalAudioTrack(copy, undefined, true);
    try {
      // (held until someone is only there: muted, nothing goes out)
      await sent.mute();
      await stoat.localParticipant.publishTrack(sent, {
        source: Track.Source.Microphone,
        dtx: true,
        red: false,
        audioPreset: { maxBitrate: BRIDGE_BITRATE },
      });
      if (this.#closed || stoat !== this.#stoat) {
        void stoat.localParticipant.unpublishTrack(sent, true).catch(() => {});
        copy.stop();
        return;
      }
      this.#sent = sent;
      this.#sentFrom = from.id;
      this.#sentCopy = copy;
      // (another microphone meanwhile: the copy follows it)
      this.#swapMic();
      await this.#applyMute();
    } catch (err) {
      copy.stop();
      console.warn(
        "[konkord] bridge: couldn't send our voice to Stoat's call",
        err,
      );
    } finally {
      this.#publishing = false;
    }
  }

  /** sent only while someone is only on Stoat's side and our mic is open */
  async #applyMute() {
    const sent = this.#sent;
    if (!sent) return;
    const off = this.#micMuted || !this.#wanted;
    if (off && !sent.isMuted) await sent.mute().catch(() => {});
    else if (!off && sent.isMuted) await sent.unmute().catch(() => {});
  }

  #dropSent() {
    const sent = this.#sent;
    this.#sent = undefined;
    this.#sentFrom = undefined;
    const copy = this.#sentCopy;
    this.#sentCopy = undefined;
    copy?.stop();
    if (!sent) return;
    void this.#stoat?.localParticipant
      .unpublishTrack(sent, true)
      .catch(() => {});
    sent.mediaStreamTrack.stop();
  }

  #onPublished = () => this.#sync();

  #onSubscribed = (
    track: RemoteTrack,
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    const identity = participant.identity;
    if (pub.source === Track.Source.Camera) {
      if (!this.people().includes(identity) || !this.#seen.has(identity))
        return void pub.setSubscribed(false);
      this.#setCameras(
        new Map(this.cameras()).set(
          identity,
          new MediaStream([track.mediaStreamTrack]),
        ),
      );
      return;
    }
    if (pub.source !== Track.Source.Microphone) return;
    if (!this.#stoatOnly().includes(identity))
      return void pub.setSubscribed(false);
    this.#setVoices([
      ...this.voices().filter((voice) => voice.identity !== identity),
      { identity, track: track.mediaStreamTrack },
    ]);
  };

  #onUnsubscribed = (
    _track: RemoteTrack,
    pub: RemoteTrackPublication,
    participant: RemoteParticipant,
  ) => {
    if (
      pub.source === Track.Source.Camera &&
      this.cameras().has(participant.identity)
    ) {
      const cameras = new Map(this.cameras());
      cameras.delete(participant.identity);
      this.#setCameras(cameras);
    }
    if (pub.source !== Track.Source.Microphone) return;
    this.#setVoices(
      this.voices().filter((voice) => voice.identity !== participant.identity),
    );
  };

  /** Our call ended */
  close() {
    if (this.#closed) return;
    this.setStoat(undefined);
    this.#camera = undefined;
    this.#closed = true;
    this.#ours.off(RoomEvent.ParticipantConnected, this.#sync);
    this.#ours.off(RoomEvent.ParticipantDisconnected, this.#sync);
    this.#setVoices([]);
    this.#setPeople([]);
    this.#setTracks([]);
    this.#setCameras(new Map());
  }
}
