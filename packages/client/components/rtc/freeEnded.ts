import { type Room, RoomEvent } from "livekit-client";

/** From this protocol on, the server follows a channel that was ended */
const SERVER_FOLLOWS = 19;

/**
 * Konkord: a stream or camera that ends gives its memory back at once.
 * LiveKit only marks its channel in the connection as unused, and the
 * browser keeps the encoder behind it until the call ends: 70 to 95 MB of
 * the graphics card's process per stream opened and closed. The channel is
 * ended here, before LiveKit tells the server.
 * One channel of each kind always stays: with none left, some browsers start
 * the next one in a way the server can't follow.
 *
 * livekit-client does the same by itself from 2.25 on (its #2221, #2282 and
 * #2284): this goes when we get there. An older server (Stoat's) could take
 * the next video for another format: there, nothing changes.
 */
export function freeEndedTracks(room: Room) {
  room.on(RoomEvent.LocalTrackUnpublished, () => {
    // (asked of the engine: the room's own copy is from the first join only)
    const server = room.engine?.latestJoinResponse?.serverInfo;
    if ((server?.protocol ?? 0) < SERVER_FOLLOWS) return;
    const channels = room.engine?.pcManager?.publisher.getTransceivers() ?? [];
    const kindOf = (channel: RTCRtpTransceiver) => channel.receiver.track.kind;
    for (const channel of channels) {
      if (channel.direction !== "inactive" || channel.sender.track) continue;
      const another = channels.some(
        (other) =>
          other !== channel &&
          other.direction !== "stopped" &&
          other.currentDirection !== "stopped" &&
          kindOf(other) === kindOf(channel),
      );
      if (!another) continue;
      try {
        channel.stop();
      } catch {
        // a connection already closed: nothing left to free
      }
    }
  });
}
