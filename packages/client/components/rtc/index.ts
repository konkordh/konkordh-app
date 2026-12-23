// Konkord: livekit adjustments, applied before any track exists
import { installAndroidScreen } from "./androidScreen";
import { evenWindowCapture } from "./evenFrames";
import { keepScreen } from "./screenBack";
import "./livekitTweaks";
import { getVirtmic } from "./virtualMic";

export {
  type CosmeticBundle,
  type CosmeticItem,
  type CosmeticKit,
  type CosmeticPack,
  type CosmeticSlot,
  type NameStyle,
  type NameStyleItem,
  type Worn,
  type WornItem,
} from "./cosmeticItems";
export { cosmeticsOf, setWorn } from "./cosmetics";
export { callGames } from "./games/session";
export {
  type ShopGoods,
  type VipOrder,
  type VipPlan,
  konkordVoice,
  useKonkordRoom,
  useStreamPictures,
} from "./konkordVoice";
export { useFastSpeaking } from "./speaking";
export { useVoice, VoiceContext } from "./state";

export {
  isDoubleClickJoinAvailable,
  shouldJoinOnDoubleClick,
} from "./doubleClickJoin";

export { InRoom } from "./components/InRoom";
export { RoomAudioManager } from "./components/RoomAudioManager";
export { isVirtualSource } from "./virtualMic";

// Konkord: Android app: getDisplayMedia from the native plugin (androidScreen.ts),
// installed before it is read below; outside the app it does nothing
installAndroidScreen();

const originalMediaCall = navigator.mediaDevices?.getDisplayMedia;

// Konkord: only where the browser has screen capture (the iPhone and the iPad
// before iOS 27 and Android don't): a wrapper made it look available, so
// LiveKit's own check passed and the call failed in here with an English
// error. The share button checks the same (canShareScreen)
if (originalMediaCall) {
  navigator.mediaDevices.getDisplayMedia = async function (opts) {
    // Hard overwrite the track constraints so that we -never ever- get a track
    // that is over 720p when requesting a new video track
    if (opts && opts.video && typeof opts.video === "object") {
      opts.video = {
        ...opts.video,
        frameRate: { ideal: 5, max: 5 },
        width: { ideal: 640, max: 640 },
        height: { ideal: 480, max: 480 },
      };
    }

    const stream: MediaStream = await originalMediaCall.call(this, opts);

    // Konkord: a window captured in the desktop app goes out with even
    // frames (an odd one took the page down, see evenFrames.ts)
    evenWindowCapture(stream);
    // Konkord: a screen whose capture Windows ends is captured again
    keepScreen(stream);

    // (awaited: the desktop app answers with a promise, which counted as
    // "yes" on every system; Stoat's #1773 does the same)
    let isWayland = false;
    if (window.native?.isWayland) {
      try {
        isWayland = await window.native.isWayland();
      } catch {
        isWayland = false;
      }
    }

    if (opts && opts.audio && isWayland) {
      const id = await getVirtmic();

      console.debug("Virt mic acquired:", id);

      if (id) {
        const audio = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: {
              exact: id,
            },
            autoGainControl: false,
            echoCancellation: false,
            noiseSuppression: false,
            channelCount: 2,
            sampleRate: 48000,
            sampleSize: 16,
          },
        });

        stream.getAudioTracks().forEach((t) => stream.removeTrack(t));
        stream.addTrack(audio.getAudioTracks()[0]);
      }
    }

    return stream;
  };
}
