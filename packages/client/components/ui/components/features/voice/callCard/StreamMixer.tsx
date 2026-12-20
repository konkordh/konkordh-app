import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

import { RoomEvent, Track } from "livekit-client";

import { useClient } from "@revolt/client";
import { useVoice } from "@revolt/rtc";
import { appKey, appOfTrack } from "@revolt/rtc/appAudio";
import { friendGame } from "@revolt/rtc/friendsActivity";
import { programPicture, programSymbol } from "@revolt/rtc/programName";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { VolumeRow } from "../VolumeRow";

import {
  Close,
  Header,
  Hint,
  Label,
  Menu,
  useDismiss,
} from "./StreamQualityMenu";
import { StreamActions } from "./WatchControls";

/** What can change the list of a stream's programs */
const APP_LIST_EVENTS = [
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.Reconnected,
] as const;

/**
 * Konkord: the programs a stream sends apart, by name. Listens to the room
 * itself: useTracks never lets go of its listeners, and this comes and goes
 * every time someone watches or opens the panel.
 */
function useStreamApps(identity: () => string) {
  const voice = useVoice();
  const [apps, setApps] = createSignal<string[]>([]);

  createEffect(() => {
    const room = voice.room();
    const who = identity();
    if (!room) return setApps([]);

    const read = () => {
      const publications = room.remoteParticipants.get(who)?.trackPublications;
      const names = [...(publications?.values() ?? [])]
        .filter((pub) => pub.source === Track.Source.ScreenShareAudio)
        .map((pub) => appOfTrack(pub.trackName))
        .filter((app): app is string => !!app);
      setApps([...new Set(names)].sort((a, b) => a.localeCompare(b)));
    };
    read();

    for (const event of APP_LIST_EVENTS) room.on(event, read);
    onCleanup(() => {
      for (const event of APP_LIST_EVENTS) room.off(event, read);
    });
  });

  return apps;
}

/**
 * Konkord: the buttons on a watched stream, knowing its programs
 */
export function WatchedStreamActions(props: {
  identity: string;
  open: boolean;
  compact?: boolean;
  connecting?: boolean;
  name?: string;
  viewers?: string[];
  stats?: boolean;
  onSound: () => void;
  onStop: () => void;
  onReload?: () => void;
  onStats?: () => void;
}) {
  const state = useState();
  const apps = useStreamApps(() => props.identity);

  return (
    <StreamActions
      apps={apps().length}
      appsOff={
        apps().filter((app) =>
          state.voice.getStreamAppMuted(props.identity, appKey(app)),
        ).length
      }
      muted={state.voice.getScreenShareMuted(props.identity)}
      open={props.open}
      compact={props.compact}
      connecting={props.connecting}
      name={props.name}
      viewers={props.viewers}
      stats={props.stats}
      onSound={props.onSound}
      onStop={props.onStop}
      onReload={props.onReload}
      onStats={props.onStats}
    />
  );
}

/**
 * Konkord: volume of a stream we watch, and of each program in it when the
 * streamer sends them apart (desktop app on Windows). Under the buttons at the
 * top of the stream.
 */
export function StreamMixer(props: { identity: string; onClose: () => void }) {
  const state = useState();
  let menu: HTMLDivElement | undefined;
  useDismiss(
    () => menu,
    () => props.onClose(),
  );

  const apps = useStreamApps(() => props.identity);
  // Konkord: the game the streamer plays (friends' activity, when shared)
  // gives its program its icon
  const client = useClient();
  const gameIcon = (app: string) => {
    const user = client()?.users.get(props.identity);
    const game = user ? friendGame(client, user) : undefined;
    return game?.icon && appKey(game.name) === appKey(app.replace(/ \d+$/, ""))
      ? game.icon
      : undefined;
  };

  return (
    <Menu
      ref={menu}
      style={{
        // Konkord: over the stream's bar, under its sound button
        "align-self": "end",
        "justify-self": "end",
        margin: "0 var(--gap-md) 52px 0",
        "max-height": "calc(100% - 60px)",
        "overflow-y": "auto",
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <Header>
        Som da transmissão
        <Close onClick={() => props.onClose()}>
          <Symbol size={16}>close</Symbol>
        </Close>
      </Header>

      <VolumeRow
        label="Tudo"
        max={3}
        muted={state.voice.getScreenShareMuted(props.identity)}
        volume={state.voice.getScreenShareVolume(props.identity)}
        onMute={(muted) =>
          state.voice.setScreenShareMuted(props.identity, muted)
        }
        onVolume={(volume) =>
          state.voice.setScreenShareVolume(props.identity, volume)
        }
      />

      {/* Konkord: a window streamed has one program's sound,
          the line above already is it (its own line only to turn back on a
          program muted before) */}
      <Show
        when={
          apps().length === 1 &&
          !state.voice.getStreamAppMuted(props.identity, appKey(apps()[0]))
        }
      >
        <Hint>Som de um programa só: {apps()[0]}</Hint>
      </Show>
      <Show
        when={
          apps().length > 1 ||
          (apps().length === 1 &&
            state.voice.getStreamAppMuted(props.identity, appKey(apps()[0])))
        }
        fallback={
          <Show when={!apps().length}>
            <Hint>
              O som vem todo junto. A escolha por programa aparece quando quem
              transmite usa o app do Windows.
            </Hint>
          </Show>
        }
      >
        <Label>Programas: desligue o que não quer ouvir</Label>
        <For each={apps()}>
          {(app) => (
            <VolumeRow
              label={app}
              icon={gameIcon(app) ?? programPicture(app)}
              symbol={programSymbol(app)}
              max={2}
              muted={state.voice.getStreamAppMuted(props.identity, appKey(app))}
              volume={state.voice.getStreamAppVolume(
                props.identity,
                appKey(app),
              )}
              onMute={(muted) =>
                state.voice.setStreamAppMuted(
                  props.identity,
                  appKey(app),
                  muted,
                )
              }
              onVolume={(volume) =>
                state.voice.setStreamAppVolume(
                  props.identity,
                  appKey(app),
                  volume,
                )
              }
            />
          )}
        </For>
      </Show>
    </Menu>
  );
}
