import { Track } from "livekit-client";
import type { TrackReferenceOrPlaceholder } from "solid-livekit-components";

// a mark on the object itself: the call card hands the tile a copy
const STAND_IN = "konkordStandIn";

/**
 * Konkord: the call's tiles without the video of the people the viewer chose
 * not to see (for video). Their
 * own tile becomes the one of a camera that is off, so it shows their picture
 * and nothing subscribes to the camera; their screen share has no tile at
 * all, so it can't be watched. Our own tiles are never touched.
 *
 * `standIns` keeps one stand-in per person between calls of this function:
 * the tiles are told apart by the object, and a new one each time would
 * rebuild the person's tile on every change of the list.
 */
export function withoutHiddenVideo(
  tracks: TrackReferenceOrPlaceholder[],
  hidden: (identity: string) => boolean,
  standIns: Map<string, TrackReferenceOrPlaceholder>,
  // Konkord: cameras waiting for the viewer to accept them (cameraBlocked):
  // their tile is a camera that is off too, but their stream stays
  cameraWaits: (identity: string) => boolean = () => false,
): TrackReferenceOrPlaceholder[] {
  const shown: TrackReferenceOrPlaceholder[] = [];
  for (const track of tracks) {
    const { participant } = track;
    const out =
      !participant.isLocal &&
      (hidden(participant.identity) ||
        (track.source === Track.Source.Camera &&
          cameraWaits(participant.identity)));
    if (!out) {
      shown.push(track);
      continue;
    }
    if (track.source !== Track.Source.Camera) continue;
    // already the tile of a camera that is off (or paused, while it only
    // waits: nothing to accept until it is on)
    if (
      !track.publication ||
      (track.publication.isMuted && !hidden(participant.identity))
    ) {
      shown.push(track);
      continue;
    }
    let standIn = standIns.get(participant.identity);
    // someone who left and came back is another participant object
    if (standIn?.participant !== participant) {
      standIn = {
        participant,
        source: Track.Source.Camera,
        [STAND_IN]: true,
      } as TrackReferenceOrPlaceholder;
      standIns.set(participant.identity, standIn);
    }
    shown.push(standIn);
  }
  return shown;
}

/**
 * Konkord: this tile stands for a camera that is on but not received (left
 * out or waiting for "Ver câmera"); a real camera that is off is not one
 */
export const isStandIn = (track: TrackReferenceOrPlaceholder) =>
  (track as { [STAND_IN]?: boolean })[STAND_IN] === true;

/**
 * Konkord: the stream previews of a call (by streamer id, as the voice
 * gateway sends them) without those of the people the viewer left out
 */
export function shownThumbnails(
  thumbnails: Record<string, string> | undefined,
  hidden: (identity: string) => boolean,
) {
  return Object.entries(thumbnails ?? {})
    .filter(([id]) => !hidden(id))
    .map(([id, image]) => ({ id, image }));
}

// Konkord: whether a camera waits for the viewer to accept it (the rule
// lives with the list it reads)
export { cameraBlocked } from "../state/stores/camerasSeen";

/**
 * Konkord: whether a person's camera is to be received: it is on, and the
 * viewer didn't choose to leave this person's video out (`hidden` here is
 * cameraBlocked: left out, or waiting to be accepted)
 */
export function cameraWanted(camera: {
  published: boolean;
  muted: boolean;
  hidden: boolean;
}) {
  return camera.published && !camera.muted && !camera.hidden;
}
