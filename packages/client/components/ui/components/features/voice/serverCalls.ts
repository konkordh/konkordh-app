import { createEffect, createMemo, onCleanup } from "solid-js";

import type { Channel, Client, Server } from "@stoat/lib";

import { konkordVoice } from "@revolt/rtc";
import { isPerson } from "@revolt/rtc/robots";

import { callPeople, friendsInCalls } from "./friendCalls";

export type ServerCall = {
  channel: Channel;
  /** everyone in the channel's call (our voice server and Stoat's) */
  userIds: string[];
  /** someone is streaming their screen */
  streaming: boolean;
};

/**
 * Konkord: calls going on in a server's voice channels, on our voice server
 * (which Stoat doesn't know about) and on Stoat's, kept up to date while used
 */
export function useServerCalls(server: () => Server) {
  // our voice server is only asked about rooms someone looks at
  createEffect(() => {
    const target = server();
    if (!konkordVoice.enabled(target.id)) return;
    for (const channel of target.channels) {
      if (channel.isVoice) onCleanup(konkordVoice.watchRoom(channel.id));
    }
  });

  return createMemo<ServerCall[]>(() =>
    server()
      .channels.filter((channel) => channel.isVoice)
      .map((channel) => {
        const room = konkordVoice.enabled(channel.serverId)
          ? konkordVoice.room(channel.id)
          : undefined;
        const stoat = [...channel.voiceParticipants.values()].filter((p) =>
          isPerson(p.userId),
        );
        return {
          channel,
          userIds: [
            ...new Set([
              ...(room?.participants.map((p) => p.id) ?? []),
              ...stoat.map((p) => p.userId),
            ]),
          ],
          streaming:
            !!room?.participants.some((p) => p.streaming) ||
            stoat.some((p) => p.isScreensharing()),
        };
      })
      .filter((call) => call.userIds.length > 0),
  );
}

/**
 * Konkord: friends in a call in any of our servers, kept up to date while used
 * ("Active Now" on the Home and Friends pages)
 * @param withSelf also you, where you are in a call (in the
 * card of his call with a user only the friend showed)
 */
export function useFriendCalls(client: () => Client, withSelf = false) {
  const voiceChannels = createMemo(() =>
    client()
      .servers.toList()
      .flatMap((server) => server.channels.filter((c) => c.isVoice)),
  );

  // nothing asked of our voice server here: the server list, always on
  // screen, already keeps every server's calls up to date (useServerCalls)
  return createMemo(() =>
    friendsInCalls(
      voiceChannels().map((channel) => ({
        channel,
        people: callPeople(
          konkordVoice.enabled(channel.serverId)
            ? konkordVoice.room(channel.id)
            : undefined,
          [...channel.voiceParticipants.values()]
            .filter((p) => isPerson(p.userId))
            .map((p) => ({
              id: p.userId,
              streaming: p.isScreensharing(),
              since: p.joinedAt.getTime(),
            })),
        ),
      })),
      (id) =>
        client().users.get(id)?.relationship === "Friend" ||
        (withSelf && id === client().user?.id),
    ),
  );
}
