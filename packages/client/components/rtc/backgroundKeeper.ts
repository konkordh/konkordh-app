/**
 * Konkord (reported by a user, Android phone, Chrome): on a phone,
 * a call in a browser tab that goes behind another app is treated like any
 * page playing media. Android may pause its sounds (another app took the
 * audio focus) and suspend its audio contexts (our microphone goes out
 * through one: VoiceProcessor), and nothing played them again.
 *
 * While in a call this:
 * - tells the system a call is going on (Media Session: the notification
 *   with mute and hang up, as Meet and Discord do in the browser), so Chrome
 *   keeps the tab as a call;
 * - plays again the call's sounds the system paused, and resumes the audio
 *   contexts it suspended: when that happens, when the page is seen again,
 *   and every few seconds while not.
 */

/** audio contexts of the call (the microphone's, louder voices) */
const contexts = new Set<AudioContext>();

/**
 * An audio context the call depends on, resumed when the system suspends it
 * @returns forget it (closed, or replaced)
 */
export function keepContext(context: AudioContext) {
  contexts.add(context);
  return () => contexts.delete(context);
}

const CHECK_MS = 5000;

/** a call's sound: an audio element playing a live stream */
const isCallSound = (element: unknown): element is HTMLAudioElement =>
  element instanceof HTMLAudioElement &&
  element.isConnected &&
  typeof MediaStream !== "undefined" &&
  element.srcObject instanceof MediaStream;

/** plays again what the system paused; true when something was */
export function resumeCall() {
  let resumed = false;
  for (const element of document.querySelectorAll("audio")) {
    if (isCallSound(element) && element.paused) {
      resumed = true;
      void element.play().catch(() => {});
    }
  }
  for (const context of contexts) {
    // ("interrupted": Safari's state when the system takes the audio)
    const state = context.state as string;
    if (state === "suspended" || state === "interrupted") {
      resumed = true;
      void context.resume().catch(() => {});
    }
  }
  return resumed;
}

type CallSession = {
  title: string;
  muted: () => boolean;
  onMute: () => void;
  onHangUp: () => void;
};

/**
 * Keeps the call going while the page is behind other apps
 * @returns stop (the call ended)
 */
export function keepCallAlive(call: CallSession) {
  // (only on phones and tablets: on a computer it would show the call in the
  // system's media controls, for nothing)
  const phone =
    typeof matchMedia !== "undefined" &&
    matchMedia("(pointer: coarse)").matches;
  const session =
    phone && typeof navigator !== "undefined"
      ? navigator.mediaSession
      : undefined;
  const handle = (action: string, run: (() => void) | null) => {
    try {
      session?.setActionHandler(action as MediaSessionAction, run);
    } catch {
      // an action this browser doesn't know
    }
  };
  if (session) {
    try {
      if (typeof MediaMetadata !== "undefined")
        session.metadata = new MediaMetadata({
          title: call.title,
          artist: "Konkordh",
          artwork: [{ src: "/assets/web/android-chrome-192x192.png", sizes: "192x192", type: "image/png" }],
        });
      session.playbackState = "playing";
    } catch {
      // (no Media Session here)
    }
    handle("togglemicrophone", call.onMute);
    handle("hangup", call.onHangUp);
  }
  const showMicrophone = () => {
    try {
      (
        session as MediaSession & { setMicrophoneActive?: (on: boolean) => void }
      )?.setMicrophoneActive?.(!call.muted());
    } catch {
      // older browsers
    }
  };
  showMicrophone();

  const onVisible = () => {
    if (document.visibilityState === "visible") resumeCall();
  };
  // a call sound paused by the system (not ours: we only take the stream away)
  const onPause = (event: Event) => {
    if (isCallSound(event.target)) setTimeout(resumeCall, 300);
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", onVisible);
  window.addEventListener("focus", onVisible);
  document.addEventListener("pause", onPause, true);
  const timer = setInterval(() => {
    resumeCall();
    showMicrophone();
  }, CHECK_MS);

  return {
    /** the microphone was muted or unmuted */
    update: showMicrophone,
    stop() {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("pause", onPause, true);
      handle("togglemicrophone", null);
      handle("hangup", null);
      if (session) {
        try {
          session.metadata = null;
          session.playbackState = "none";
        } catch {
          // (no Media Session here)
        }
      }
    },
  };
}
