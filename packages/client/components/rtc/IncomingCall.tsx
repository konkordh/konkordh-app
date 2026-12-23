import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  untrack,
} from "solid-js";
import { Portal } from "solid-js/web";

import type { Channel, Message } from "@stoat/lib";

import { useClient, useSound } from "@revolt/client";
import { useState } from "@revolt/state";
import { Button } from "@revolt/ui/components/design/Button";

import { konkordVoice } from "./konkordVoice";
import { BACK_MS, othersIn, ring, rings } from "./ringing";
import { isPerson } from "./robots";
import { useVoice } from "./state";

/** the same person starting a call in the same conversation again this soon is their app coming back, not a new call (readMarks.ts CALL_AGAIN_MS) */
const AGAIN_MS = 30_000;
/** who is in a call takes a moment to show after its notice comes */
const SHOWS_IN_MS = 3_000;
/** how often whether the notice still makes sense is looked at */
const NOTICE_CHECK_MS = 2_000;
/** a notice nobody answered goes away after this long */
const NOTICE_MS = 10 * 60_000;
/** conversations whose calls our server is asked about (the most recent) */
const CALLS_WATCHED = 25;
/**
 * no answer about a conversation for this long (asleep, frozen tab, no
 * network): the next one only says how it is, as the first (an answer is
 * held 25 s at most)
 */
const ANSWER_GAP_MS = 45_000;

type Waiting = { key: string; channel: Channel; text: string };

/**
 * Konkord: someone calls us in a DM or group conversation.
 * Their call rings for a few seconds (rtc/ringing.ts), stopping when we join
 * any call, answer on another device, or the call empties; then a card stays
 * in a corner, "X está na chamada esperando você", with Entrar, until we
 * join it, close it (X or Esc), or the call empties. Already in a call: no
 * ring, only the card. Its own card, not a snackbar: those show one at a
 * time, and this one would hold back every other notice.
 */
export function IncomingCall() {
  const client = useClient();
  const voice = useVoice();
  const sound = useSound();
  const state = useState();
  const rang = new Map<string, number>();
  const stops = new Set<() => void>();
  const [waiting, setWaiting] = createSignal<Waiting[]>([]);

  /** who else is in the conversation's call (Stoat's and ours) */
  const ids = (channel: Channel) => [
    ...channel.voiceParticipants.keys(),
    ...(konkordVoice.room(channel.id)?.participants ?? []).map((p) => p.id),
    // (out of sight only the conversations' calls are asked about)
    ...(konkordVoice.calls().rooms[channel.id]?.participants ?? []).map(
      (p) => p.id,
    ),
  ];
  const people = (channel: Channel) =>
    othersIn(ids(channel), client().user?.id, isPerson);
  /** we're in it: here, or on another device of ours */
  const answered = (channel: Channel) =>
    voice.channel()?.id === channel.id ||
    ids(channel).includes(client().user?.id ?? "");

  function close(key: string) {
    setWaiting((list) => list.filter((item) => item.key !== key));
  }

  function notice(channel: Channel, key: string, caller: string) {
    if (answered(channel)) return;
    const where =
      channel.type === "Group" && channel.name ? ` (${channel.name})` : "";
    setWaiting((list) => [
      ...list.filter((item) => item.channel.id !== channel.id),
      {
        key,
        channel,
        text: `${caller}${where} está na chamada esperando você`,
      },
    ]);
    const shown = Date.now();
    // (our server is asked about this call while the card is up)
    const release = konkordVoice.watchRoom(channel.id);
    const check = setInterval(() => {
      const open = waiting().some((item) => item.key === key);
      if (
        !open ||
        answered(channel) ||
        people(channel) === 0 ||
        Date.now() - shown > NOTICE_MS
      )
        stop();
    }, NOTICE_CHECK_MS);
    const stop = () => {
      clearInterval(check);
      release();
      close(key);
      stops.delete(stop);
    };
    stops.add(stop);
  }

  function onMessage(message: Message) {
    const call = message.systemMessage as
      | { type?: string; byId?: string }
      | undefined;
    const channel = message.channel;
    if (call?.type !== "call_started" || !channel) return;
    if (call.byId) incoming(channel, call.byId);
  }

  /** `by` started a call in this conversation */
  function incoming(channel: Channel, by: string) {
    if (!rings(channel)) return;
    const me = client().user;
    if (!me || by === me.id) return;
    const caller = client().users.get(by);
    if (caller?.relationship === "Blocked") return;
    if (state.notifications.isMuted(channel)) return;
    const level = state.notifications.computeForChannel(channel);
    if (level === "none") return;
    if (me.status?.presence === "Busy") return;
    // Focus, or a chat set to mentions only: no sound, only the card
    const quiet = me.status?.presence === "Focus" || level === "mention";
    const key = `${channel.id}:${by}`;
    const last = rang.get(key);
    const now = Date.now();
    if (last !== undefined && now - last < AGAIN_MS) return;
    rang.set(key, now);

    const name = caller?.displayName ?? "Alguém";
    const id = `${key}:${now}`;
    if (voice.channel() || quiet) {
      notice(channel, id, name);
      return;
    }
    const release = konkordVoice.watchRoom(channel.id);
    const empty = () => Date.now() - now > SHOWS_IN_MS && people(channel) === 0;
    const ringing = ring({
      play: () => sound.playRing("in"),
      stopWhen: () => !!voice.channel() || answered(channel) || empty(),
    });
    stops.add(ringing.stop);
    void ringing.ended.then((how) => {
      stops.delete(ringing.stop);
      release();
      if (how !== "stopped" && !empty()) notice(channel, id, name);
    });
  }

  // Konkord: our server says who
  // is in our conversations' calls within half a second of them joining;
  // Stoat's "started a call" comes ~7 s after the click (it waits for the
  // caller's app to be in Stoat's call too). A call that was empty and now
  // has someone rings at once; Stoat's message, later, finds it rung
  // (`rang`) and stays a backup
  let watching: string[] = [];
  createEffect(() => {
    const list = [...client().channels.values()]
      .filter(
        (channel) =>
          (channel.type === "DirectMessage" && channel.active) ||
          channel.type === "Group",
      )
      .sort((a, b) =>
        (b.lastMessageId ?? "").localeCompare(a.lastMessageId ?? ""),
      )
      .slice(0, CALLS_WATCHED)
      .map((channel) => channel.id);
    watching = list;
    konkordVoice.watchCalls(list);
  });
  onCleanup(() => konkordVoice.watchCalls([]));

  /** per conversation: who else was in its call at the last answer, and when someone last was */
  const seen = new Map<
    string,
    { others: string[]; busyAt?: number; at: number }
  >();
  createEffect(() => {
    const { channels, rooms } = konkordVoice.calls();
    untrack(() => {
      const me = client().user?.id;
      if (!me) return;
      // (one cut from a long question keeps how it was)
      for (const id of [...seen.keys()])
        if (!watching.includes(id) && !channels.includes(id)) seen.delete(id);
      const now = Date.now();
      for (const id of channels) {
        const inCall = rooms[id]?.participants ?? [];
        const others = inCall
          .filter((person) => person.id !== me && isPerson(person.id))
          .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0))
          .map((person) => person.id);
        const before = seen.get(id);
        seen.set(id, {
          others,
          busyAt: others.length ? now : before?.busyAt,
          at: now,
        });
        // (the first answer about a conversation only says how it is: a
        // call already going when the app opened doesn't ring; someone
        // back within BACK_MS is their app reconnecting, not a new call)
        if (!before || before.others.length || !others.length) continue;
        if (now - before.at > ANSWER_GAP_MS) continue;
        if (before.busyAt !== undefined && now - before.busyAt < BACK_MS)
          continue;
        if (inCall.some((person) => person.id === me)) continue;
        const channel = client().channels.get(id);
        if (channel) incoming(channel, others[0]);
      }
    });
  });

  createEffect(() => {
    const c = client();
    c.addListener("messageCreate", onMessage);
    onCleanup(() => c.removeListener("messageCreate", onMessage));
  });

  // Esc closes the newest card
  const onKey = (event: KeyboardEvent) => {
    const list = waiting();
    if (event.key !== "Escape" || !list.length) return;
    close(list[list.length - 1].key);
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => {
    document.removeEventListener("keydown", onKey);
    [...stops].forEach((stop) => stop());
  });

  return (
    <Show when={waiting().length}>
      {/* in #floating, above the call in full screen (90) and below dialogs
          (998): from inside the page the call covered it */}
      <Portal mount={document.getElementById("floating")!}>
        <div
          role="status"
          style={{
            position: "fixed",
            right: "16px",
            bottom: "16px",
            "z-index": "990",
            display: "flex",
            "flex-direction": "column",
            gap: "8px",
            "max-width": "min(360px, calc(100vw - 32px))",
          }}
        >
          <For each={waiting()}>
            {(item) => (
              <div
                style={{
                  display: "flex",
                  "align-items": "center",
                  gap: "10px",
                  padding: "12px 12px 12px 16px",
                  "border-radius": "14px",
                  background: "var(--md-sys-color-surface-container-high)",
                  color: "var(--md-sys-color-on-surface)",
                  "box-shadow": "0 6px 24px #0006",
                }}
              >
                <span style={{ flex: 1, "line-height": 1.35 }}>
                  {item.text}
                </span>
                <Button
                  size="xs"
                  variant="filled"
                  onPress={() => {
                    close(item.key);
                    void voice.connect(item.channel);
                  }}
                >
                  Entrar
                </Button>
                <Button
                  size="xs"
                  variant="text"
                  aria-label="Fechar"
                  onPress={() => close(item.key)}
                >
                  ✕
                </Button>
              </div>
            )}
          </For>
        </div>
      </Portal>
    </Show>
  );
}
