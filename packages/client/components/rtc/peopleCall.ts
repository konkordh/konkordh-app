/**
 * Konkord: calls between people (a DM, a group conversation). Since they
 * run on our voice server like any group's,
 * bridged with Stoat's app (stoatBridge.ts)
 */

/** A conversation, as much of a Stoat channel as these need */
export type Conversation = {
  id: string;
  type: string;
  recipients?: readonly ({ id: string; self: boolean } | undefined)[];
};

/** A DM or group conversation (not a group's channel) */
export const peopleChannel = (channel: { type: string }) =>
  channel.type === "DirectMessage" || channel.type === "Group";

/**
 * Konkord: this account left (or was taken out of) this group
 * conversation: its call ends here at once, not at the next access check
 * (~2 min). People not known yet (an empty list) say nothing.
 */
export const leftConversation = (channel: Conversation) =>
  channel.type === "Group" &&
  !!channel.recipients?.length &&
  !channel.recipients.some((user) => user?.self);
