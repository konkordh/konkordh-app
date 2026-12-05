import type { Client, User } from "@stoat/lib";

/** how often a user added in this connection is asked about again */
export const NEW_FRIEND_REFRESH_MS = 60_000;

/**
 * Konkord: a user added with the app open showed as offline
 * while they were online, on Stoat's own site too. Stoat's server sends who
 * is online for the friends a connection had when it started; a new friend's
 * "accepted" carries no online state and their later changes don't come
 * until the next connection. So this app asks Stoat about them: once when
 * the friendship starts, then every minute until the next connection (which
 * brings them like any other friend).
 */
export function keepFriendPresence(client: Client) {
  const added = new Set<string>();

  const ask = async (id: string) => {
    try {
      const data = await client.api.get(`/users/${id as ""}`);
      const user = client.users.get(id);
      if (!user || user.relationship !== "Friend") return added.delete(id);
      client.users.updateUnderlyingObject(id, {
        online: !!data.online,
        status: data.status,
      } as never);
    } catch {
      // offline or no longer visible: the next minute tries again
    }
  };

  const onUser = (user: User, previous: { relationship?: string }) => {
    if (user.relationship !== "Friend") {
      added.delete(user.id);
      return;
    }
    if (previous.relationship === "Friend" || added.has(user.id)) return;
    added.add(user.id);
    void ask(user.id);
  };
  const onReady = () => added.clear();
  const timer = setInterval(() => {
    for (const id of added) void ask(id);
  }, NEW_FRIEND_REFRESH_MS);

  client.on("userUpdate", onUser);
  client.on("ready", onReady);
  return () => {
    clearInterval(timer);
    client.off("userUpdate", onUser);
    client.off("ready", onReady);
  };
}
