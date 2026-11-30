import type { RoomInfo } from "@revolt/rtc/konkordVoice";

/**
 * Konkord: someone in a call
 */
export type CallPerson = {
  id: string;
  /** sharing their screen */
  streaming: boolean;
  /** when they joined (ms since epoch), if known */
  since?: number;
};

/**
 * Konkord: everyone in a channel's call, on our voice server (which Stoat
 * doesn't know about) and on Stoat's, each person once
 * @param room The call on our voice server, if any
 * @param stoat Who Stoat says is in the call
 * @returns People in the call
 */
export function callPeople(
  room: RoomInfo | undefined,
  stoat: CallPerson[],
): CallPerson[] {
  const people = new Map<string, CallPerson>();
  for (const p of room?.participants ?? []) {
    people.set(p.id, {
      id: p.id,
      streaming: p.streaming,
      since: p.joinedAt ?? room!.since,
    });
  }
  for (const p of stoat) {
    const known = people.get(p.id);
    people.set(
      p.id,
      known ? { ...known, streaming: known.streaming || p.streaming } : p,
    );
  }
  return [...people.values()];
}

/**
 * Konkord: friends in calls, each once (their first call), streamers first
 * @param calls Calls going on, with who is in each
 * @param isFriend Whether a user id is a user
 * @returns One entry per friend
 */
export function friendsInCalls<C>(
  calls: { channel: C; people: CallPerson[] }[],
  isFriend: (id: string) => boolean,
): (CallPerson & { channel: C })[] {
  const friends = new Map<string, CallPerson & { channel: C }>();
  for (const call of calls) {
    for (const person of call.people) {
      if (!isFriend(person.id)) continue;
      const known = friends.get(person.id);
      // the call they stream in wins over one that only lists them
      if (!known || (person.streaming && !known.streaming)) {
        friends.set(person.id, { ...person, channel: call.channel });
      }
    }
  }
  return [...friends.values()].sort(
    (a, b) => Number(b.streaming) - Number(a.streaming),
  );
}
