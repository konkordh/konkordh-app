import {
  JSX,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import { AudioTrack, useTracks } from "solid-livekit-components";

import {
  TrackReference,
  getTrackReferenceId,
  isLocal,
} from "@livekit/components-core";
import { Key } from "@solid-primitives/keyed";
import {
  RemoteAudioTrack,
  RemoteTrackPublication,
  Track,
} from "livekit-client";

import { useState } from "@revolt/state";

import { appKey, appOfTrack } from "../appAudio";
import { useVoice } from "../state";
import { type Boost, createBoost, heardGain } from "../volumeBoost";
import { DirectSoundPlayer, DirectVoicePlayer } from "./DirectSoundPlayer";

export function RoomAudioManager() {
  const voice = useVoice();
  const state = useState();

  const tracks = useTracks(
    [
      Track.Source.Microphone,
      Track.Source.ScreenShareAudio,
      Track.Source.Unknown,
    ],
    {
      updateOnlyOn: [],
      onlySubscribed: false,
    },
  );

  // Konkord: stream audio is only played while watching that stream
  const filteredTracks = createMemo(() =>
    tracks().filter(
      (track) =>
        !isLocal(track.participant) &&
        track.publication.kind === Track.Kind.Audio &&
        (track.source !== Track.Source.ScreenShareAudio ||
          // Konkord: on our voice server it comes directly (below)
          (voice.provider() !== "konkord" &&
            voice.watching().has(track.participant.identity))),
    ),
  );

  // Konkord: a stream can carry each program's sound on its own track
  const appVolume = (track: TrackReference) => {
    const app = appOfTrack(track.publication.trackName);
    return app
      ? state.voice.getStreamAppVolume(track.participant.identity, appKey(app))
      : 1;
  };
  const appMuted = (track: TrackReference) => {
    const app = appOfTrack(track.publication.trackName);
    return app
      ? state.voice.getStreamAppMuted(track.participant.identity, appKey(app))
      : false;
  };

  createEffect(() => {
    const tracks = filteredTracks();
    for (const track of tracks) {
      (track.publication as RemoteTrackPublication).setSubscribed(true);
    }
  });

  // Konkord: every player is created again when the sound goes to another
  // device, also when the system default changes while playing on "default":
  // what plays outside LiveKit's elements (a stream's sound and a voice coming
  // directly, anything over 100% through its own AudioContext) is given its
  // device when created. (It was part of each list's key, which <Key> reads
  // untracked: nothing moved before somebody joined or left the call.)
  const output = createMemo(
    () => `${voice.outputDevice()}|${voice.outputEpoch()}`,
  );

  return (
    <div style={{ display: "none" }}>
      {/* (keyed, and not a function as the child: Show creates what is
          inside again every time the value changes) */}
      <Show when={output()} keyed>
        <>
          <Key
            each={voice.directSounds()}
            by={(sound) => `${sound.identity}|${sound.track.id}`}
          >
            {(sound) => <DirectSoundPlayer sound={sound()} />}
          </Key>
          {/* Konkord: voices arriving directly when someone's way to the
            server is long (directVoice.ts); their server copy below goes
            silent */}
          <Key
            each={voice.directVoices()}
            by={(item) => `${item.identity}|${item.track.id}`}
          >
            {(item) => <DirectVoicePlayer voice={item()} />}
          </Key>
          <Key each={filteredTracks()} by={getTrackReferenceId}>
            {(track) => (
              <DetachOnCleanup publication={track().publication}>
                <ServerAudio
                  track={track()}
                  gain={
                    track().source === Track.Source.ScreenShareAudio
                      ? heardGain(
                          state.voice.outputVolume,
                          state.voice.getScreenShareVolume(
                            track().participant.identity,
                          ),
                          appVolume(track()),
                        )
                      : heardGain(
                          state.voice.outputVolume,
                          state.voice.getUserVolume(
                            track().participant.identity,
                          ),
                        )
                  }
                  muted={
                    track().source === Track.Source.ScreenShareAudio
                      ? // Konkord: deafen only silences people, stream audio has its own mute
                        state.voice.getScreenShareMuted(
                          track().participant.identity,
                        ) || appMuted(track())
                      : state.voice.getUserMuted(
                          track().participant.identity,
                        ) ||
                        voice.deafen() ||
                        // Konkord: heard directly: the server's copy stays
                        // subscribed (speaking ring, instant way back), silent
                        voice.hearsDirect(track().participant.identity)
                  }
                />
              </DetachOnCleanup>
            )}
          </Key>
        </>
      </Show>
    </div>
  );
}

/**
 * Konkord: a sound coming through the server, at a gain (what multiplies the
 * signal, see volumeBoost.ts). Up to 1 it is the element's volume; over it,
 * the element stays playing silent (Chrome only feeds WebAudio from a remote
 * track that is on an element) and the sound goes through our boost chain.
 * AudioTrack's own boosting (a plain gain, cut flat at the ceiling, and never
 * resumed when created before a click) is not used.
 */
export function ServerAudio(props: {
  track: TrackReference;
  gain: number;
  muted: boolean;
}) {
  const voice = useVoice();
  const [subscribed, setSubscribed] = createSignal(false);
  let boost: Boost | undefined;

  // a boost created before any click on the page (the call coming back by
  // itself after a reload) is silent until the next one
  const afterClick = () => {
    stopWaiting();
    boost?.resume();
  };
  const stopWaiting = () => {
    document.removeEventListener("pointerdown", afterClick, true);
    document.removeEventListener("keydown", afterClick, true);
  };
  const closeBoost = () => {
    stopWaiting();
    boost?.close();
    boost = undefined;
  };

  createEffect(() => {
    // (the track is only there, and only this one, while subscribed)
    const track = subscribed() ? props.track.publication.track : undefined;
    const gain = props.gain;
    if (!(track instanceof RemoteAudioTrack) || gain <= 1) return closeBoost();
    if (!boost) {
      boost = createBoost(
        new MediaStream([track.mediaStreamTrack]),
        // (a change of output creates this player again: see above)
        untrack(() => voice.outputDevice()),
      );
      if (boost.suspended) {
        document.addEventListener("pointerdown", afterClick, true);
        document.addEventListener("keydown", afterClick, true);
      }
    }
    boost.set(props.muted ? 0 : gain);
  });
  // (unsubscribed and subscribed again is another track: another boost)
  createEffect(() => {
    if (!subscribed()) closeBoost();
  });
  onCleanup(closeBoost);

  return (
    <AudioTrack
      trackRef={props.track}
      volume={props.gain > 1 ? 0 : props.gain}
      muted={props.muted}
      onSubscriptionStatusChanged={setSubscribed}
    />
  );
}

/**
 * Konkord: AudioTrack (solid-livekit-components) never detaches its <audio>
 * element (its effect returns a React style cleanup, which Solid ignores), so a
 * recreated player left the old element playing, e.g. on the previous output
 * device. Detach elements that left the page once the player is gone.
 * The library itself is fixed by patches/solid-livekit-components.patch
 * (every hook, not only this one); this stays as a net under it, in case an
 * update of the submodule drops the patch (detaching twice does nothing).
 */
function DetachOnCleanup(props: {
  publication: TrackReference["publication"];
  children: JSX.Element;
}) {
  onCleanup(() => {
    const track = props.publication?.track;
    // after Solid removed the old element from the page
    queueMicrotask(() => {
      if (!(track instanceof RemoteAudioTrack)) return;
      for (const element of [...track.attachedElements]) {
        if (!element.isConnected) track.detach(element);
      }
    });
  });

  return <>{props.children}</>;
}
