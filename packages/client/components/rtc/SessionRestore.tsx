import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { Button, IconButton } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { ShareChoice, useVoice } from "./state";

/**
 * Konkord: bring the user back into their call after the page reloads
 * (automatic updates or F5): rejoin the call, keep watching the same streams,
 * and start the screen share again: by itself in the desktop app (same
 * screen or window, quality and audio), with a click in browsers (they
 * require one, and their own picker).
 */

const STORAGE_KEY = "konkord.restore";
const MAX_AGE_MS = 60_000;
/**
 * Konkord: while in a call the snapshot is kept fresh this often, not only
 * when the page goes away: a crashed page never says goodbye
 */
const REFRESH_MS = 15_000;

/**
 * Konkord: the desktop app starts again after a crash (a new browser
 * process: session storage is gone), so it keeps the snapshot in local
 * storage; a browser tab keeps it to itself (session storage)
 */
function store() {
  return (window as { native?: unknown }).native
    ? localStorage
    : sessionStorage;
}
const WAIT_FOR_CHANNEL_MS = 20_000;
/** The "stream again" offer goes away on its own after this long */
const OFFER_SHARE_MS = 10_000;

type Snapshot = {
  channel: string;
  watching: string[];
  sharing: boolean;
  /** Konkord: the desktop app's stream picks, to start it again as it was */
  share?: ShareChoice;
  /**
   * Konkord: whose call it was. With several accounts on a device (Stoat's
   * account switching) the page can load again as another one: that one
   * doesn't walk into this call. Not there in a snapshot of an older version.
   */
  user?: string;
  at: number;
};

/**
 * Konkord: a stored stream pick, if it looks like one
 */
export function shareChoice(value: unknown): ShareChoice | undefined {
  const share = value as Partial<ShareChoice> | undefined;
  if (
    typeof share?.source === "string" &&
    /^(screen|window):[\w:-]{1,64}$/.test(share.source) &&
    typeof share.quality === "string" &&
    typeof share.audio === "boolean"
  )
    return share as ShareChoice;
}

/**
 * Konkord: the call to come back to; left in storage (the desktop app loads
 * its page twice when it starts, and a crash restart is such a start), it
 * goes when the call is left on purpose or gets too old
 */
function read(): Snapshot | undefined {
  try {
    // session storage too: kept there before 31/10, a page saved by that
    // version is restored by this one
    const raw =
      store().getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const snapshot = JSON.parse(raw) as Snapshot;
    if (
      typeof snapshot.channel !== "string" ||
      !Array.isArray(snapshot.watching) ||
      Date.now() - snapshot.at > MAX_AGE_MS
    ) {
      return;
    }
    return { ...snapshot, share: shareChoice(snapshot.share) };
  } catch {
    return;
  }
}

export function SessionRestore() {
  const voice = useVoice();
  const client = useClient();
  const { t } = useLingui();
  const [offerShare, setOfferShare] = createSignal(false);
  const [resumeShare, setResumeShare] = createSignal<ShareChoice>();

  onMount(() => {
    // Remember the call when the page goes away
    // Only intentionally leaving clears the channel; LiveKit itself disconnects on
    // beforeunload, so the connection state can't be trusted here
    let leaving = false;
    // the stream as it runs now (its quality may have changed since the pick)
    const sharePicks = () => {
      const last = voice.lastShare();
      if (!voice.screenshare() || !last) return;
      return { ...last, quality: voice.streamQuality() ?? last.quality };
    };
    const save = () => {
      const channel = voice.channel();
      try {
        if (channel) {
          store().setItem(
            STORAGE_KEY,
            JSON.stringify({
              channel: channel.id,
              watching: [...voice.watching()],
              sharing: voice.screenshare(),
              share: sharePicks(),
              user: client()?.user?.id,
              at: Date.now(),
            } satisfies Snapshot),
          );
        } else if (!leaving) {
          // Konkord: left the call on purpose: nothing to come back to
          store().removeItem(STORAGE_KEY);
          sessionStorage.removeItem(STORAGE_KEY);
        }
      } catch {
        // storage unavailable, nothing to restore later
      }
    };
    const unload = () => {
      // Konkord: leaving first: a page reloading before the call came back (an
      // update going in) keeps what there is to come back to
      leaving = true;
      save();
    };
    window.addEventListener("beforeunload", unload);
    window.addEventListener("pagehide", unload);
    // Konkord: kept fresh during the call (a crash gives no unload)
    const refresh = setInterval(() => {
      if (!leaving && voice.channel()) save();
    }, REFRESH_MS);
    onCleanup(() => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("pagehide", unload);
      clearInterval(refresh);
    });

    const snapshot = read();
    let autoShare = false;
    // Konkord: desktop app: once back in the call, the stream starts again
    // with the same picks; if that fails, the "stream again" offer shows
    createEffect(() => {
      // the state is read first so the effect follows it
      if (voice.state() !== "CONNECTED" || !autoShare) return;
      autoShare = false;
      const share = resumeShare();
      void voice
        .toggleScreenshare(share)
        .catch(() => {})
        .finally(() => {
          if (!voice.screenshare()) setOfferShare(true);
        });
    });
    // Konkord: and right away whenever the call changes; leaving the call on
    // purpose (in it, then not, the page staying) clears it
    let inCall = false;
    createEffect(() => {
      const channel = voice.channel();
      voice.watching();
      voice.screenshare();
      voice.lastShare();
      voice.streamQuality();
      if (leaving) return;
      if (channel) {
        inCall = true;
        save();
      } else if (inCall) {
        inCall = false;
        save();
      }
    });
    if (!snapshot) return;

    // Wait for the client to know the channel, then rejoin
    const started = Date.now();
    const timer = setInterval(() => {
      let channel;
      try {
        channel = client()?.channels.get(snapshot.channel);
      } catch {
        channel = undefined;
      }

      if (!channel) {
        if (Date.now() - started > WAIT_FOR_CHANNEL_MS) clearInterval(timer);
        return;
      }

      clearInterval(timer);
      if (voice.channel()) return;
      // Konkord: the call of another account of this device: not this one's
      const me = client()?.user?.id;
      if (snapshot.user && me && snapshot.user !== me) {
        try {
          store().removeItem(STORAGE_KEY);
          sessionStorage.removeItem(STORAGE_KEY);
        } catch {
          // storage unavailable
        }
        return;
      }

      for (const identity of snapshot.watching)
        voice.toggleWatch(identity, true);
      void voice.connect(channel).catch((err) => {
        console.error("[konkord] could not rejoin the call", err);
      });
      if (snapshot.sharing) {
        setResumeShare(snapshot.share);
        // the desktop app starts it again by itself once connected
        if (!snapshot.share || !window.native) setOfferShare(true);
        else autoShare = true;
      }
    }, 500);
    onCleanup(() => clearInterval(timer));
  });

  // Konkord: the offer is only useful right after the reload, it goes away
  // on its own (the share button stays for later)
  createEffect(() => {
    if (!offerShare() || voice.state() !== "CONNECTED") return;
    const hide = setTimeout(() => setOfferShare(false), OFFER_SHARE_MS);
    onCleanup(() => clearTimeout(hide));
  });

  return (
    <>
      <Show when={voice.audioBlocked()}>
        <Banner>
          <Symbol>volume_off</Symbol>
          <span>{t`The browser paused the call audio.`}</span>
          <Button size="sm" onPress={() => void voice.startAudio()}>
            {t`Turn audio on`}
          </Button>
        </Banner>
      </Show>
      <Show when={offerShare() && voice.state() === "CONNECTED"}>
        <Banner>
          <Symbol>screen_share</Symbol>
          <span>{t`You were streaming before the page reloaded.`}</span>
          <Button
            size="sm"
            onPress={() => {
              setOfferShare(false);
              void voice.toggleScreenshare(resumeShare());
            }}
          >
            {t`Stream again`}
          </Button>
          <IconButton
            size="xs"
            variant="standard"
            onPress={() => setOfferShare(false)}
          >
            <Symbol>close</Symbol>
          </IconButton>
        </Banner>
      </Show>
    </>
  );
}

// Konkord: at the top, the call controls sit at the bottom centre
/**
 * Konkord: the call's notices one under the other (two at once covered each
 * other: the stream lowered for the upload and people in line, say)
 */
export const BannerStack = styled("div", {
  base: {
    position: "fixed",
    top: "56px",
    left: "50%",
    // below the update notice (ForceUpdate.tsx), which sits in the same place
    "#floating:has([data-update-notice]) &": { top: "120px" },
    transform: "translateX(-50%)",
    // above Settings (100), below dialogs (998)
    zIndex: 990,
    maxWidth: "calc(100vw - 32px)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--gap-sm)",
    pointerEvents: "none",
    "& > *": {
      position: "static",
      transform: "none",
      maxWidth: "100%",
      pointerEvents: "auto",
    },
  },
});

export const Banner = styled("div", {
  base: {
    position: "fixed",
    top: "56px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 1000,
    maxWidth: "calc(100vw - 32px)",
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    padding: "var(--gap-md) var(--gap-lg)",
    // Konkord: not a pill: on a phone the text takes several lines
    // and a pill turned into a circle with the words spilling out of it
    borderRadius: "var(--borderRadius-xl)",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    boxShadow: "0 4px 16px #0006",
  },
});
