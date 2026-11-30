/**
 * Konkord: what a closed category still shows. A closed category hides its
 * channels (a dot on its title says when one has new messages), except its
 * calls with someone in them and the call one is in, with who is there, as
 * Discord does (a user with "Calls" closed came back into
 * his call after an update and didn't see the others in the call above).
 */
export function shownWhenClosed<T extends { id: string; isVoice: boolean }>(
  channels: readonly T[],
  {
    hasPeople,
    inCall,
  }: {
    /** someone is in this channel's call (ours or Stoat's) */
    hasPeople: (channel: T) => boolean;
    /** the channel of the call one is in */
    inCall?: string;
  },
): T[] {
  return channels.filter(
    (channel) =>
      channel.isVoice && (channel.id === inCall || hasPeople(channel)),
  );
}
