import { VideoPreset, VideoPresets } from "livekit-client";

/**
 * Konkord: the camera's picture: the person's choice (720p, 1080p or 1440p,
 * "2K"), lowered to what the voice server takes (see cameraWithin)
 *
 * @param height the person's choice
 * @param limit Stoat's `video_resolution`; undefined on our voice server
 */
export function cameraPreset(
  height: number,
  limit?: readonly number[],
): VideoPreset {
  const chosen =
    CAMERA_SIZES.find((preset) => preset.height <= height) ?? VideoPresets.h720;
  const allowed = cameraWithin(limit);
  return chosen.width * chosen.height <= allowed.width * allowed.height
    ? chosen
    : allowed;
}

/**
 * Konkord: the largest camera picture a voice server takes.
 *
 * Stoat's voice servers remove from the call whoever publishes a video track
 * with more dots than their limit (voice-ingress: width x height above
 * `video_resolution[0] x video_resolution[1]`; 1280x1280 in 11/2026). Our
 * camera asks for Full HD, which is above it: on a call that went through
 * Stoat's servers, turning a Full HD camera on took the person out of the
 * call. On our own voice server
 * cameras go straight between computers and nothing is limited.
 *
 * @param limit Stoat's `video_resolution` (0 means no limit on that side)
 */
export function cameraWithin(
  limit: readonly number[] | undefined,
): VideoPreset {
  const most =
    limit && limit[0] > 0 && limit[1] > 0 ? limit[0] * limit[1] : Infinity;
  return (
    CAMERA_SIZES.find((preset) => preset.width * preset.height <= most) ??
    CAMERA_SIZES[CAMERA_SIZES.length - 1]
  );
}

/** largest first */
const CAMERA_SIZES = [
  VideoPresets.h1440,
  VideoPresets.h1080,
  VideoPresets.h720,
  VideoPresets.h540,
  VideoPresets.h360,
  VideoPresets.h180,
];
