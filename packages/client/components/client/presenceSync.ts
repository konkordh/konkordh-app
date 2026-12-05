import { batch, createEffect, on, onCleanup, onMount } from "solid-js";

import { type Client, File } from "@stoat/lib";

import { asleep } from "@revolt/ui/components/utils/sleep";

/** How often who is online is asked again while the member list is on screen */
export const PRESENCE_SYNC_MS = 15_000;
/**
 * Konkord: the answer carries everyone online in the server: with thousands
 * of people it is hundreds of KB each time. Past 500 people online it is
 * asked less often, by how many there are (1000: every 30 s; 4000 or more:
 * every 2 minutes)
 */
export const PRESENCE_SYNC_MAX_MS = 120_000;
const PRESENCE_MS_PER_PERSON = 30;

/**
 * How long to wait before asking again
 * @param online How many people the last answer carried
 */
export function presenceSyncEvery(online: number) {
  return Math.min(
    PRESENCE_SYNC_MAX_MS,
    Math.max(PRESENCE_SYNC_MS, online * PRESENCE_MS_PER_PERSON),
  );
}

type OnlineList = {
  users: {
    _id: string;
    online?: boolean;
    status?: unknown;
    avatar?: Exclude<ConstructorParameters<typeof File>[1], File>;
  }[];
};

/**
 * Konkord: who is online according to the server, over what this app believes.
 * Presence only arrives as single events: one lost, or two crossing (a browser
 * tab reloading sends "online" and then the old tab's "offline"), and someone
 * stayed offline for us until the app was reopened.
 * @returns How many people are online
 */
export async function syncOnline(client: Client, serverId: string) {
  const { users } = (await client.api.get(
    `/servers/${serverId as ""}/members`,
    {
      exclude_offline: true,
    },
  )) as OnlineList;
  const online = new Map(users.map((user) => [user._id, user]));

  const ids = new Set(online.keys());
  for (const member of client.serverMembers.values())
    if (member.id.server === serverId) ids.add(member.id.user);

  batch(() => {
    for (const id of ids) {
      const user = client.users.get(id);
      if (!user || id === client.user?.id) continue;
      const now = online.get(id);
      if (user.online !== !!now)
        client.users.updateUnderlyingObject(id, "online", !!now);
      if (
        now?.status &&
        JSON.stringify(user.status) !== JSON.stringify(now.status)
      )
        client.users.updateUnderlyingObject(id, "status", now.status as never);
      // Konkord: Stoat only tells about a new photo to friends and the like;
      // someone else's stayed as it was until the app was reopened
      if (now && (now.avatar?._id ?? undefined) !== user.avatar?.id)
        client.users.updateUnderlyingObject(
          id,
          "avatar",
          now.avatar && (new File(client, now.avatar) as never),
        );
    }
  });
  return users.length;
}

/**
 * Konkord: keeps who is online right while a server's member list is on screen.
 * Stoat only tells us by itself about friends and people we talk to; everyone
 * else in a group has to be asked. Nobody is asked while nobody is looking: with
 * the app hidden or untouched for a few minutes (`asleep`) it stops, and asks
 * once when someone comes back.
 */
export function createPresenceSync(
  client: () => Client,
  serverId: () => string | undefined,
) {
  // (a big server is asked less often: see presenceSyncEvery)
  let asked: { id: string; at: number; every: number } | undefined;
  /** @param now Whatever the last time was (the list opened, someone came back) */
  const sync = (now = false) => {
    const id = serverId();
    if (!id || asleep()) return;
    // (half a second of slack: the timer below is never exactly on time)
    if (!now && asked?.id === id && Date.now() - asked.at < asked.every - 500)
      return;
    const mine = (asked = {
      id,
      at: Date.now(),
      every: asked?.id === id ? asked.every : PRESENCE_SYNC_MS,
    });
    void syncOnline(client(), id).then(
      (online) => (mine.every = presenceSyncEvery(online)),
      () => {},
    );
  };
  onMount(() => {
    sync(true);
    const timer = setInterval(sync, PRESENCE_SYNC_MS);
    onCleanup(() => clearInterval(timer));
  });
  createEffect(
    on(
      asleep,
      (resting, wasResting) => {
        if (wasResting && !resting) sync(true);
      },
      { defer: true },
    ),
  );
}
