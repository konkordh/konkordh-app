import { createContext, JSXElement, useContext } from "solid-js";

import { Sounds, TypeSounds, useState } from "@revolt/state";
import deafenSound from "../../public/assets/sounds/deafen.ogg";
import messageSound from "../../public/assets/sounds/message_sound.ogg";
import muteSound from "../../public/assets/sounds/mute.ogg";
import outputSwitchSound from "../../public/assets/sounds/output_switch.ogg";
import ringtoneIncomingSound from "../../public/assets/sounds/ringtone_incoming.ogg";
import ringtoneOutgoingSound from "../../public/assets/sounds/ringtone_outgoing.ogg";
// Konkord (made with Ludo AI): "Gamer" rings for who is called,
// "Cristal espacial" plays for who calls
import callRingSound from "../../public/assets/sounds/call_ring.ogg";
import callWaitingSound from "../../public/assets/sounds/call_waiting.ogg";
import streamEndSound from "../../public/assets/sounds/stream_end.ogg";
import streamStartSound from "../../public/assets/sounds/stream_start.ogg";
import streamViewerJoinSound from "../../public/assets/sounds/stream_viewer_join.ogg";
import streamViewerLeaveSound from "../../public/assets/sounds/stream_viewer_leave.ogg";
import undeafenSound from "../../public/assets/sounds/undeafen.ogg";
import unmuteSound from "../../public/assets/sounds/unmute.ogg";
import userJoinVoiceSound from "../../public/assets/sounds/user_join_voice.ogg";
import userLeaveVoiceSound from "../../public/assets/sounds/user_leave_voice.ogg";
import userMovedSound from "../../public/assets/sounds/user_moved.ogg";

/**
 * A controller class for making sure sounds are managed in one place and to prevent undesirable sound overlaps
 */
export class SoundController {
  readonly soundState: Sounds;

  node?: HTMLAudioElement;

  lastPlayedSound?: keyof TypeSounds;

  /**
   * Konkord: output device picked in the voice settings (sounds used to play on
   * the system default, e.g. the TV, while the call was on the headphones)
   */
  readonly outputDevice?: () => string | undefined;

  /**
   * Konkord: volume of the sounds (0 to 1), from the sound settings
   */
  readonly volume?: () => number;

  constructor(
    soundState: Sounds,
    outputDevice?: () => string | undefined,
    volume?: () => number,
  ) {
    this.soundState = soundState;
    this.outputDevice = outputDevice;
    this.volume = volume;

    this.isPlaying = this.isPlaying.bind(this);
    this.canPlay = this.canPlay.bind(this);
    this.playSound = this.playSound.bind(this);
  }

  /**
   * Get whether a sound is currently being played by the sound controller
   *
   * @returns Whether a sound is currently playing
   */
  isPlaying(): boolean {
    return this.node?.paused ?? false;
  }

  /**
   * Get whether a sound can be played right now
   *
   * @param newSound Sound to check for playability
   * @returns Whether the sound passed is playable currently
   */
  canPlay(newSound: keyof TypeSounds): boolean {
    // Never let a sound turned off play
    if (!this.soundState.enabled(newSound)) {
      return false;
    }

    // Always let the sound play if nothing is currently playing
    if (!this.isPlaying()) {
      return true;
    }

    // If there are any cases where you don't want sound collisions, put them here.
    // None for now.
    return true;
  }

  /**
   * Play a sound, following the rules of sound playability unless force is true
   *
   * @param sound The sound to play
   * @param force Bypass canPlay check
   * @returns Whether the sound played
   */
  playSound(sound: keyof TypeSounds, force?: boolean): boolean {
    if (!force && !this.canPlay(sound)) {
      return false;
    }
    switch (sound) {
      case "deafen": {
        this.node = new Audio(deafenSound);
        break;
      }
      case "message": {
        this.node = new Audio(messageSound);
        break;
      }
      case "mute": {
        this.node = new Audio(muteSound);
        break;
      }
      case "ringtoneIncoming": {
        this.node = new Audio(ringtoneIncomingSound);
        break;
      }
      case "ringtoneOutgoing": {
        this.node = new Audio(ringtoneOutgoingSound);
        break;
      }
      case "streamEnd": {
        this.node = new Audio(streamEndSound);
        break;
      }
      case "streamStart": {
        this.node = new Audio(streamStartSound);
        break;
      }
      case "streamViewerJoin": {
        this.node = new Audio(streamViewerJoinSound);
        break;
      }
      case "streamViewerLeave": {
        this.node = new Audio(streamViewerLeaveSound);
        break;
      }
      case "undeafen": {
        this.node = new Audio(undeafenSound);
        break;
      }
      case "unmute": {
        this.node = new Audio(unmuteSound);
        break;
      }
      case "userJoinVoice": {
        this.node = new Audio(userJoinVoiceSound);
        break;
      }
      case "userLeaveVoice": {
        this.node = new Audio(userLeaveVoiceSound);
        break;
      }
      case "userMoved": {
        this.node = new Audio(userMovedSound);
        break;
      }
    }
    this.lastPlayedSound = sound;
    if (this.node) this.#start(this.node);
    return true;
  }

  /**
   * Konkord: play an audio file (soundboard) on the chosen output device at
   * the sounds' volume, over whatever else is playing
   */
  playUrl(url: string) {
    const node = new Audio(url);
    this.#start(node);
    return node;
  }

  /**
   * Konkord: a call's ring ("in": someone calls us; "out":
   * we wait for someone to answer), on the chosen output at the sounds'
   * volume, over whatever else plays; rtc/ringing.ts stops it in a few
   * seconds. Nothing when that ring is turned off in Settings → Sounds
   */
  playRing(kind: "in" | "out") {
    const sound = kind === "in" ? "ringtoneIncoming" : "ringtoneOutgoing";
    if (!this.soundState.enabled(sound)) return undefined;
    const node = new Audio(kind === "in" ? callRingSound : callWaitingSound);
    // (each ring is the whole sound, 5 s at most: never repeated; stopped
    // before it starts, as on another output it waits for that output, it
    // never starts)
    let stopped = false;
    node.addEventListener("play", () => {
      if (stopped) node.pause();
    });
    this.#start(node);
    return {
      pause() {
        stopped = true;
        node.pause();
      },
    };
  }

  /**
   * Konkord: a soft "plim" on the sound output just picked,
   * so the person knows where the sound comes out now
   */
  playOutputSwitch() {
    return this.playUrl(outputSwitchSound);
  }

  #start(audio: HTMLAudioElement) {
    const volume = this.volume?.();
    if (typeof volume === "number" && Number.isFinite(volume))
      audio.volume = Math.max(0, Math.min(1, volume));
    const node = audio as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    const sinkId = this.outputDevice?.();
    if (sinkId && node.setSinkId) {
      node
        .setSinkId(sinkId)
        .catch(() => {})
        .finally(() => void node.play().catch(() => {}));
    } else {
      void node.play().catch(() => {});
    }
  }
}

const soundContext = createContext(null! as SoundController);

export function SoundContext(props: { children: JSXElement }) {
  const { sounds, voice } = useState();

  const controller = new SoundController(
    sounds,
    () => voice.preferredAudioOutputDevice,
    () => voice.soundVolume,
  );

  return (
    <soundContext.Provider value={controller}>
      {props.children}
    </soundContext.Provider>
  );
}

export function useSound(): SoundController {
  return useContext(soundContext);
}
