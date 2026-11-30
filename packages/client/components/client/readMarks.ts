import type { Channel, Client, Message } from "stoat.js";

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
    lastIds.set(channel.id, message.id);
    if (message.authorId === client.user?.id)
      return markLocally(client, channel, message.id);

    if (!isServerCall(channel, message)) return;
    const mark = client.channelUnreads.get(channel.id)?.lastMessageId;
    // something else was already waiting to be read: leave the dot
    if (previous && isNewer(previous, mark)) return;
    if (isNewer(message.id, mark)) void channel.ack(message.id);
  };
  const onReady = () => {
    remember();
    void readOldCalls(client);
  };
  const onAck = (channel: Channel, messageId: string) =>
    markLocally(client, channel, messageId);

  remember();
  client.on("ready", onReady);
  client.on("messageCreate", onMessage);
  client.on("channelAcknowledged", onAck);
  return () => {
    client.off("ready", onReady);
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
