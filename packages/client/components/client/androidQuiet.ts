import type { Channel } from "@stoat/lib";

import type { NotificationOptions } from "@revolt/state/stores/NotificationOptions";

/**
 * Konkord Android app: Stoat's server sends the closed app every DM and
 * group message, muted or not. What this page would leave out, for the app
 * to leave out too (KonkordNotify.setQuiet, QuietChannels.java): "busy", and
 * each conversation muted until when (0: for good)
 */
export function quietList(
  channels: Channel[],
  notifications: Pick<
    NotificationOptions,
    "getChannelMute" | "getServerMute" | "computeForChannel"
  >,
  busy: boolean,
) {
  const quiet: Record<string, number> = {};
  for (const channel of channels) {
    if (channel.type === "SavedMessages") continue;
    const untils = [
      notifications.getChannelMute(channel),
      channel.server && notifications.getServerMute(channel.server),
    ]
      .filter((mute) => !!mute)
      .map((mute) => mute.until ?? 0);
    const state = notifications.computeForChannel(channel);
    const people = channel.type === "DirectMessage" || channel.type === "Group";
    // (the notification doesn't say whether it mentions: a conversation set
    // to mentions only is left out whole)
    if (state === "none" || (people && state === "mention")) untils.push(0);
    if (!untils.length) continue;
    quiet[channel.id] = untils.includes(0) ? 0 : Math.max(...untils);
  }
  return { busy, channels: quiet };
}
