import { createEffect, onCleanup, onMount } from "solid-js";

import { useState } from "@revolt/state";

import { appKey, appOfTrack } from "../appAudio";
import type { DirectSound } from "../directStream";
import type { DirectVoiceTrack } from "../directVoice";
import { useVoice } from "../state";
import { type Boost, createBoost, heardGain } from "../volumeBoost";

/**
 * Konkord: plays a stream's sound arriving directly, with the same volume and
 * mute settings as the sound through the server (RoomAudioManager). Over 100%
 * it goes through its own AudioContext (volumeBoost.ts); recreated when the
 * output changes.
 */
export function DirectSoundPlayer(props: { sound: DirectSound }) {
  const state = useState();
  const app = () => appOfTrack(props.sound.name);
  const volume = () => {
    const identity = props.sound.identity;
    const name = app();
    return heardGain(
      state.voice.outputVolume,
      state.voice.getScreenShareVolume(identity),
      name ? state.voice.getStreamAppVolume(identity, appKey(name)) : 1,
    );
  };
  const muted = () => {
    const identity = props.sound.identity;
    const name = app();
    // Konkord: deafen only silences people, stream audio has its own mute
    return (
      state.voice.getScreenShareMuted(identity) ||
      (name ? state.voice.getStreamAppMuted(identity, appKey(name)) : false)
    );
  };
  return <DirectAudio track={props.sound.track} volume={volume} muted={muted} />;
}

/**
 * Konkord: a person's voice arriving directly (see directVoice.ts), with the
 * same volume, mute and deafen as their voice through the server
 */
export function DirectVoicePlayer(props: { voice: DirectVoiceTrack }) {
  const voice = useVoice();
  const state = useState();
  const volume = () =>
    heardGain(
      state.voice.outputVolume,
      state.voice.getUserVolume(props.voice.identity),
    );
  const muted = () =>
    state.voice.getUserMuted(props.voice.identity) || voice.deafen();
  return <DirectAudio track={props.voice.track} volume={volume} muted={muted} />;
}

/**
 * An audio track arriving directly, played at a volume (what multiplies the
 * signal: over 1 through its own AudioContext) and muted or not; recreated
 * when the output changes
 */
export function DirectAudio(props: {
  track: MediaStreamTrack;
  volume: () => number;
  muted: () => boolean;
}) {
  const voice = useVoice();
  let element!: HTMLAudioElement;
  let boost: Boost | undefined;

  const closeBoost = () => {
    boost?.close();
    boost = undefined;
  };

  // the browser keeps sound from starting before a click (reloading the page
  // brings the call back by itself): it starts on the next one
  const startSound = () => {
    void element.play().catch(() => {});
    boost?.resume();
  };
  const afterClick = () => {
    stopWaiting();
    startSound();
  };
  const stopWaiting = () => {
    document.removeEventListener("pointerdown", afterClick, true);
    document.removeEventListener("keydown", afterClick, true);
  };
  const waitForClick = () => {
    document.addEventListener("pointerdown", afterClick, true);
    document.addEventListener("keydown", afterClick, true);
  };

  const volume = () => props.volume();
  const muted = () => props.muted();

  onMount(() => {
    const output = voice.outputDevice();
    const stream = new MediaStream([props.track]);
    element.srcObject = stream;
    if (output && "setSinkId" in element)
      void (
        element as HTMLAudioElement & { setSinkId(id: string): Promise<void> }
      )
        .setSinkId(output)
        .catch(() => {});
    void element.play().catch(waitForClick);

    createEffect(() => {
      element.muted = muted();
      const level = volume();
      if (level <= 1) {
        closeBoost();
        element.volume = Math.max(0, level);
        return;
      }
      if (!boost) {
        // Chrome only feeds WebAudio from a remote track on an element: it
        // stays playing, silent
        boost = createBoost(stream, output);
        if (boost.suspended) waitForClick();
      }
      element.volume = 0;
      boost.set(muted() ? 0 : level);
    });
  });

  onCleanup(() => {
    stopWaiting();
    closeBoost();
    element.pause();
    element.srcObject = null;
  });

  return <audio ref={element} autoplay />;
}
