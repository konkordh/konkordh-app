import type { Client } from "@stoat/lib";

/**
 * How long someone stays on "is typing" after their last notice (the typing
 * app sends one every 2.5 s, and one more when it stops)
 */
export const TYPING_MS = 4000;

/**
 * Konkord: Stoat's SDK takes someone off "is typing" 4 s after the FIRST
 * notice and ignores the notices that follow while they are on: someone
 * typing a long message went off for a second every five, and came back.
 * The SDK is not ours (a submodule), so here each notice that follows starts
 * the count again, on the SDK's own timer (it clears it by itself when the
 * person stops or is taken off).
 * @returns A function that lets go of the client
 */
export function keepTyping(client: Client) {
  const onEvent = (event: { type: string; id?: string; user?: string }) => {
    if (event.type !== "ChannelStartTyping" || !event.id || !event.user) return;
    const { id, user } = event;
    const channel = client.channels.get(id);
    // (a first notice: the SDK starts its own count)
    if (!channel?.typingIds.has(user)) return;
    clearTimeout(channel._typingTimers[user]);
    channel._typingTimers[user] = setTimeout(
      () =>
        // (as the SDK does itself when its count ends)
        client.events.emit("event", {
          type: "ChannelStopTyping",
          id,
          user,
        } as never),
      TYPING_MS,
    ) as never;
  };
  client.events.on("event", onEvent as never);
  return () => void client.events.off("event", onEvent as never);
}
