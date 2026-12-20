import type { Channel, Client, Message } from "@stoat/lib";

/**
 * Konkord: keep "read" in step with what the person did, on every app they
 * have open.
 *
 * - A message they send is read: Stoat doesn't mark it for the author, and
 *   the channel view only marks it when it is open, scrolled to the end and
 *   focused. Sent from a call chat, another tab or with the window in the
 *   background, it came back as unread (even the next day).
 * - A channel read on another device is read here too: Stoat tells every
 *   session ("ChannelAck"), but the SDK only passes the event on and nothing
 *   used it, so other open apps kept the conversation unread until reopened.
 *
 * - "Someone started a call" in a server's channel is not news to read: the
 *   call itself already shows in the channel list. It left the unread dot
 *   on voice channels nobody wrote in. A channel that was read stays read
 *   (Stoat is told, so the dot doesn't come back on the next start); one
 *   with real messages waiting stays unread. Calls in conversations and
 *   groups are left alone: there the notice is a missed call.
 *
 * For the first two only the local state changes; the sending app tells
 * Stoat (`markSentRead`), so each read costs one request, not one per open
 * app.
 */
/**
 * Stoat's server writes a message's mention (every message in a conversation
 * or group, a mention elsewhere) 6-8 s after it arrives. A
 * read before that doesn't clear it: the "1" came back on the next start, on
 * the phone and on Stoat's app. So a channel read before this long is told
 * again (once, after the mention is written).
 */
export const LATE_MENTION_MS = 12_000;

export function keepReadMarks(client: Client) {
  /** each channel's last message before the one arriving now */
  const lastIds = new Map<string, string | undefined>();
  const remember = () => {
    for (const channel of client.channels?.values() ?? [])
      lastIds.set(channel.id, channel.lastMessageId);
  };

  const onMessage = (message: Message) => {
    const channel = message.channel;
    if (!channel) return;
    const previous = lastIds.get(channel.id);
    // arrived after a newer one: the SDK just made it the last, put it back
    if (previous && isNewer(previous, message.id)) {
      moveLast(client, channel, previous);
      return;
    }
    lastIds.set(channel.id, message.id);
    if (message.authorId === client.user?.id)
      return markLocally(client, channel, message.id);
    if (!channel.serverId || message.mentioned)
      readAgainLater(channel, message.id);

    if (!isServerCall(channel, message)) return;
    const mark = client.channelUnreads.get(channel.id)?.lastMessageId;
    // something else was already waiting to be read: leave the dot
    if (previous && isNewer(previous, mark)) return;
    if (isNewer(message.id, mark)) void channel.ack(message.id);
  };
  /** channels waiting to be told again, by id */
  const again = new Map<string, ReturnType<typeof setTimeout>>();
  const readAgainLater = (channel: Channel, messageId: string) => {
    clearTimeout(again.get(channel.id));
    again.set(
      channel.id,
      setTimeout(() => {
        again.delete(channel.id);
        const read = client.channelUnreads.get(channel.id)?.lastMessageId;
        // still unread: the read that comes later clears it as usual
        if (read && !isNewer(messageId, read)) void channel.ack(read, true);
      }, LATE_MENTION_MS),
    );
  };

  const onReady = () => {
    lastFromMentions(client);
    remember();
    void readOldCalls(client);
  };
  const onAck = (channel: Channel, messageId: string) =>
    markLocally(client, channel, messageId);

  remember();
  client.on("ready", onReady);
  client.on("unreadsLate", onReady);
  client.on("messageCreate", onMessage);
  client.on("channelAcknowledged", onAck);
  return () => {
    for (const timer of again.values()) clearTimeout(timer);
    client.off("ready", onReady);
    client.off("unreadsLate", onReady);
    client.off("messageCreate", onMessage);
    client.off("channelAcknowledged", onAck);
  };
}

/**
 * After sending: mark the channel read up to the sent message on Stoat (the
 * other apps hear it as "ChannelAck"; quick ones in a row become one)
 */
export function markSentRead(channel: Channel, message: Message) {
  void channel.ack(message);
}

/** ids are ULIDs: later ones sort after earlier ones */
export function isNewer(id: string, than: string | undefined) {
  return !than || id.localeCompare(than) > 0;
}

/**
 * Two messages a fraction of a second apart: Stoat's server can keep the
 * older as the channel's last message and the newer as a mention
 * (Vanderti's conversation). Opening the channel reads up to its
 * "last" message, the newer mention stays and its "1" comes back on every
 * start, on every device. A mention is a message of that channel: the
 * newest one is at least the last.
 */
function lastFromMentions(client: Client) {
  for (const channel of client.channels?.values() ?? []) {
    const unread = client.channelUnreads.get(channel.id);
    const mentions = unread?.messageMentionIds;
    if (!mentions?.size) continue;
    const newest = [...mentions].sort().at(-1)!;
    if (isNewer(newest, channel.lastMessageId))
      moveLast(client, channel, newest);
    // Every mention already read: tell
    // Stoat again, the "2" otherwise stays on every start and device
    const read = unread?.lastMessageId;
    if (read && !isNewer(newest, read)) void channel.ack(read, true);
  }
}

/** this app's idea of the channel's last message (Stoat isn't told) */
function moveLast(client: Client, channel: Channel, messageId: string) {
  client.channels.updateUnderlyingObject(
    channel.id,
    "lastMessageId",
    messageId,
  );
}

/** read up to `messageId` here, never moving the mark back */
function markLocally(client: Client, channel: Channel, messageId: string) {
  const current = client.channelUnreads.get(channel.id)?.lastMessageId;
  if (!isNewer(messageId, current)) return;
  // skipRequest: only this app's state (Stoat already knows)
  void channel.ack(messageId, false, true);
}

/** "someone started a call" in a server's channel */
export function isServerCall(channel: Channel, message: Message) {
  return !!channel.serverId && message.systemMessage?.type === "call_started";
}

/**
 * A call notice by the same person in the same conversation rings once in
 * this long: an app coming back after a reload or a drop, not someone
 * calling again
 */
const CALL_AGAIN_MS = 30_000;
const callRung = new Map<string, number>();

/**
 * Konkord: "X started a call" again soon after the last one,
 * by the same person in the same conversation: their app came back into an
 * empty call after a reload or a drop, not a new call
 */
export function isCallAgain(message: Message, now = Date.now()) {
  const call = message.systemMessage;
  if (call?.type !== "call_started") return false;
  const key = `${message.channelId}:${(call as { byId?: string }).byId}`;
  const last = callRung.get(key);
  if (last !== undefined && now - last < CALL_AGAIN_MS) return true;
  // (only one that rang counts: calling over and over still rings)
  callRung.set(key, now);
  return false;
}

/** Unread voice channels looked at when the app starts, at most */
const OLD_CALLS_CHANNELS = 8;
/** Messages read from each; more than this waiting and it stays unread */
const OLD_CALLS_MESSAGES = 10;

/**
 * Calls started while the app was closed: an unread voice channel where all
 * that waits is "someone started a call" becomes read
 */
async function readOldCalls(client: Client) {
  const channels = client.channels
    .filter(
      (channel) =>
        !!channel.serverId &&
        channel.isVoice &&
        channel.unread &&
        !client.channelUnreads.get(channel.id)?.messageMentionIds.size,
    )
    .slice(0, OLD_CALLS_CHANNELS);

  for (const channel of channels) {
    try {
      const mark = client.channelUnreads.get(channel.id)?.lastMessageId;
      const waiting = await channel.fetchMessages({
        limit: OLD_CALLS_MESSAGES,
        ...(mark ? { after: mark, sort: "Oldest" as const } : {}),
      });
      if (!waiting.length || waiting.length >= OLD_CALLS_MESSAGES) continue;
      if (!waiting.every((message) => isServerCall(channel, message))) continue;
      const newest = waiting
        .map((message) => message.id)
        .sort()
        .at(-1)!;
      if (channel.lastMessageId === newest) void channel.ack(newest);
    } catch {
      // no permission to read it, or offline: the dot stays
    }
  }
}
