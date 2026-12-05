import {
  type JSX,
  batch,
  createContext,
  createEffect,
  on,
  onCleanup,
  onMount,
  untrack,
  useContext,
} from "solid-js";

import { Channel, Client, Message } from "@stoat/lib";

import { useClientLifecycle } from "@revolt/client";
import { State } from "@revolt/client/Controller";
import { useState } from "@revolt/state";

import {
  MessageTrimmer,
  TRIM_EVERY_MS,
  channelsToForget,
  withReplies,
} from "./messageTrim";

type ChannelState = {
  messages: Message[];
  atStart: boolean;
  atEnd: boolean;
  scrollTop?: number;
};

/** Konkord: a kept conversation that got new messages keeps this many */
const KEPT_AT_END = 50;

const CacheContext = createContext<{
  manage(channel: Channel, state: ChannelState): void;
  unmanage(channel: Channel): ChannelState | void;
  /**
   * Konkord: these messages are on screen (the open conversation, search
   * results, pins): they stay in the SDK's collection while held (see
   * messageTrim.ts); returns a release function
   */
  hold(messages: () => readonly Message[] | undefined): () => void;
  // preload(channel: Channel): void; :: future optimisation feature
}>();

/**
 * Persistent message & channel state cache
 */
export function MessageCache(props: { client: Client; children: JSX.Element }) {
  const lifecycle = useClientLifecycle();
  const state = useState();
  // Konkord: a Map, kept in the order the conversations were left (the one
  // left longest ago first): only the last few are kept (messageTrim.ts)
  const cache = new Map<string, ChannelState>();
  const held = new Set<() => readonly Message[] | undefined>();

  /**
   * Handle incoming messages
   * @param message Message object
   */
  function onMessage(message: Message) {
    const entry = cache.get(message.channelId);
    if (entry?.atEnd) {
      const messages = [message, ...entry.messages];
      // Konkord: cut short, the oldest kept is no longer the first of the
      // conversation (it said "start of the conversation" on coming back
      // and never fetched the older ones)
      if (messages.length > KEPT_AT_END) entry.atStart = false;
      entry.messages = messages.slice(0, KEPT_AT_END);
    }
  }

  /**
   * Handle deleted messages
   */
  function onMessageDelete(message: { id: string; channelId: string }) {
    const entry = cache.get(message.channelId);
    if (entry) {
      entry.messages = entry.messages.filter((msg) => msg.id !== message.id);
    }
  }

  /**
   * Konkord: messages deleted in bulk (a moderator's clean up) came back as
   * empty rows on returning to a kept conversation
   */
  function onMessageDeleteBulk(
    messages: { id: string; channelId: string }[],
    channel?: Channel,
  ) {
    const gone = new Set(messages.map((message) => message.id));
    const channels = new Set(messages.map((message) => message.channelId));
    if (channel) channels.add(channel.id);
    for (const channelId of channels) {
      const entry = cache.get(channelId);
      if (entry)
        entry.messages = entry.messages.filter((msg) => !gone.has(msg.id));
    }
  }

  // Add listener for messages
  onMount(() => {
    props.client.addListener("messageCreate", onMessage);
    props.client.addListener("messageDelete", onMessageDelete);
    props.client.addListener("messageDeleteBulk", onMessageDeleteBulk);
  });

  onCleanup(() => {
    props.client.removeListener("messageCreate", onMessage);
    props.client.removeListener("messageDelete", onMessageDelete);
    props.client.removeListener("messageDeleteBulk", onMessageDeleteBulk);
  });

  // Clear cache when we reconnect
  createEffect(
    on(
      () => lifecycle.lifecycle.state(),
      (state) => {
        if (state === State.Connected) {
          cache.clear();
        }
      },
      { defer: true },
    ),
  );

  // Konkord: the SDK keeps every message until the app closes; the ones
  // nothing uses any more are dropped from it (see messageTrim.ts)
  const trimmer = new MessageTrimmer();
  /** Every message something on screen or kept for later holds */
  function inUse() {
    const ids = new Set<string>();
    for (const messages of held) withReplies(ids, messages());
    for (const entry of cache.values()) withReplies(ids, entry.messages);
    // the messages a draft replies to (shown above the message box)
    for (const id of state.draft.replyIds()) ids.add(id);
    return ids;
  }
  const trim = setInterval(() => {
    const messages = props.client.messages;
    untrack(() => {
      const drop = trimmer.sweep(
        messages.keys(),
        messages.size(),
        inUse,
        Date.now(),
      );
      if (drop.length) batch(() => drop.forEach((id) => messages.delete(id)));
    });
  }, TRIM_EVERY_MS);
  onCleanup(() => clearInterval(trim));

  return (
    <CacheContext.Provider
      value={{
        manage(channel, state) {
          // (again at the end: the conversation left last)
          cache.delete(channel.id);
          cache.set(channel.id, state);
          for (const id of channelsToForget([...cache.keys()]))
            cache.delete(id);
        },
        unmanage(channel) {
          const state = cache.get(channel.id);
          if (state) {
            cache.delete(channel.id);
            // Konkord: a kept message the SDK no longer has would be an
            // empty row: fetched again instead
            if (state.messages.some((message) => !message.$exists)) return;
            return state;
          }
        },
        hold(messages) {
          held.add(messages);
          return () => held.delete(messages);
        },
      }}
    >
      {props.children}
    </CacheContext.Provider>
  );
}

export function useMessageCache() {
  return useContext(CacheContext);
}
