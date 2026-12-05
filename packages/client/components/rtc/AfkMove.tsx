import { ParticipantEvent } from "livekit-client";
import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { Channel } from "@stoat/lib";

import { IconButton } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { Banner } from "./SessionRestore";
import { useVoice } from "./state";

/**
 * Konkord: Stoat has no AFK rule, so the app moves itself: an hour in a
 * server's call without talking, streaming or a camera on goes to that
 * server's AFK call (a voice channel named just AFK, emoji aside). Servers
 * without one aren't affected.
 *
 * Talking comes from the voice server's active speaker updates, which keep
 * coming with the app in the background (a game in front); the speaking rings
 * in speaking.ts pause in a hidden tab.
 */

export const AFK_AFTER_MS = 60 * 60_000;
const CHECK_MS = 30_000;
/** A longer gap between checks means the computer was asleep, not idle */
const ASLEEP_MS = 5 * 60_000;

function isAfkName(name?: string) {
  return name?.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase() === "afk";
}

/** The AFK call of this channel's server, if there is one we can join */
export function afkChannelOf(channel: Channel): Channel | undefined {
  return channel.server?.channels.find(
    (other) =>
      other.isVoice && isAfkName(other.name) && other.havePermission("Connect"),
  );
}

export function AfkMove() {
  const { t } = useLingui();
  const voice = useVoice();
  /** The AFK call we moved to, for the notice */
  const [movedTo, setMovedTo] = createSignal<string>();

  let lastActive = Date.now();
  const active = () => {
    lastActive = Date.now();
  };

  // a new call starts the hour
  createEffect(() => {
    const room = voice.room();
    active();
    if (!room) return;
    room.localParticipant.on(ParticipantEvent.IsSpeakingChanged, active);
    onCleanup(() =>
      room.localParticipant.off(ParticipantEvent.IsSpeakingChanged, active),
    );
  });

  // the hour also starts over when a stream or camera turns off
  createEffect(() => {
    voice.screenshare();
    voice.video();
    active();
  });

  // the notice goes with the AFK call: leaving it ends the story
  createEffect(() => {
    if (voice.channel()?.id !== movedTo()) setMovedTo(undefined);
  });

  onMount(() => {
    let lastCheck = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - lastCheck > ASLEEP_MS) active();
      lastCheck = Date.now();

      const channel = voice.channel();
      if (!channel || voice.state() !== "CONNECTED") return;

      if (
        voice.screenshare() ||
        voice.video() ||
        voice.room()?.localParticipant.isSpeaking
      ) {
        active();
        return;
      }
      if (Date.now() - lastActive < AFK_AFTER_MS) return;

      active();
      if (isAfkName(channel.name)) return;
      const afk = afkChannelOf(channel);
      if (!afk) return;

      voice
        .connect(afk)
        // it may also refuse before leaving (the age question)
        .then(() => {
          if (voice.channel()?.id === afk.id) setMovedTo(afk.id);
        })
        // it left the call before failing: not stuck on "connecting"
        .catch((err) => {
          console.error("[konkord] could not move to the AFK call", err);
          voice.disconnect();
        });
    }, CHECK_MS);
    onCleanup(() => clearInterval(timer));
  });

  return (
    <Show when={movedTo()}>
      <Banner>
        <Symbol>bedtime</Symbol>
        <span>{t`You were moved to AFK after an hour without talking or streaming.`}</span>
        <IconButton
          size="xs"
          variant="standard"
          onPress={() => setMovedTo(undefined)}
        >
          <Symbol>close</Symbol>
        </IconButton>
      </Banner>
    </Show>
  );
}
