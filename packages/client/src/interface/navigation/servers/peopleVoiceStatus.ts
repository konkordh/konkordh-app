import { isPerson } from "../../../../components/rtc/robots";

type Status = "none" | "voice" | "video" | "screenshare";

/**
 * Konkord: Stoat's own "someone is in a call here" for a server, with our
 * robot left out (it sat in Stoat's calls until Stoat said there was
 * a call where nobody was)
 */
export function peopleVoiceStatus(
  channels: Iterable<{
    voiceParticipants?: {
      values(): Iterable<{ userId: string; voiceStatus: Status }>;
    };
  }>,
): Status {
  let highest: Status = "none";
  for (const channel of channels)
    for (const participant of channel.voiceParticipants?.values() ?? []) {
      if (!isPerson(participant.userId)) continue;
      if (participant.voiceStatus === "screenshare") return "screenshare";
      if (participant.voiceStatus === "video") highest = "video";
      else if (highest === "none") highest = "voice";
    }
  return highest;
}
