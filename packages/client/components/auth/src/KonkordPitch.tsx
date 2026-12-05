import { Show } from "solid-js";

import { styled } from "styled-system/jsx";

import { useState } from "@revolt/state";
import { KonkordMark } from "@revolt/ui";

/** Konkord: the Windows installer, always the latest release */
const DOWNLOAD_URL =
  "https://github.com/konkordh/konkordh/releases/latest/download/Konkordh-Setup.exe";

const Copy = styled("div", {
  base: {
    position: "relative",
    zIndex: 1,
    maxWidth: "min(100%, 400px)",
    marginTop: "clamp(28px, 5vh, 64px)",

    "& h2": {
      margin: 0,
      color: "#f8f6ff",
      fontSize: "clamp(1.9rem, 2.6vw, 2.7rem)",
      fontWeight: 700,
      letterSpacing: "-0.03em",
      lineHeight: 1.08,
    },

    "& h2 span": {
      color: "#7ef0ff",
    },

    "& p": {
      maxWidth: "32ch",
      margin: "16px 0 0",
      color: "rgba(248, 246, 255, 0.72)",
      fontSize: "1rem",
      lineHeight: 1.5,
    },

    "& p.note": {
      fontSize: "0.85rem",
      color: "rgba(248, 246, 255, 0.6)",
    },
  },
});

const DownloadButton = styled("a", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    marginTop: "24px",
    padding: "12px 20px",
    color: "#211b31",
    background: "#f8f6ff",
    borderRadius: "999px",
    fontSize: "0.9rem",
    fontWeight: 700,
    textDecoration: "none",
    transition: "background 150ms ease",

    "&:hover": {
      background: "#fff",
    },
  },
});

/**
 * The symbol, large and faint, in the empty corner of the panel
 */
const Watermark = styled("div", {
  base: {
    position: "absolute",
    right: "-48px",
    bottom: "-48px",
    opacity: 0.16,
    pointerEvents: "none",
    userSelect: "none",
  },
});

/**
 * The download as a plain link, only where the side panel is hidden (a narrow
 * window on a computer)
 */
const NarrowDownload = styled("a", {
  base: {
    display: "none",
    alignItems: "center",
    gap: "6px",

    "@media (max-width: 900px)": {
      display: "inline-flex",
    },
  },
});

/**
 * Phones and tablets have no use for a Windows installer
 */
const isMobileDevice = () =>
  /android|iphone|ipad|ipod/i.test(navigator.userAgent);

function WindowsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M3 5.1 10.4 4v7.3H3zm8.3-1.2L21 2.5v8.8h-9.7zM3 12.6h7.4V20L3 18.9zm8.3 0H21v8.9l-9.7-1.4z" />
    </svg>
  );
}

/**
 * Someone who came by an invite and downloads the app instead: the invite's
 * link goes to the clipboard, where the app looks the first time it opens
 * (desktop/src/native/inviteLink.ts), so they still land in the group.
 * Nothing is copied without an invite waiting
 */
function useCopyInvite() {
  const state = useState();

  return () => {
    const next = state.auth.peekNextPath();
    if (!next || !/^\/(invite\/[A-Za-z0-9]{1,32}|convite)\/?$/.test(next))
      return;
    void navigator.clipboard
      ?.writeText(location.origin + next.replace(/\/$/, ""))
      .catch(() => {
        // no clipboard: they can open the link again in the app
      });
  };
}

/**
 * Konkord: the Windows download for the footer of the logged-out pages, shown
 * where the side panel (and its button) is hidden
 */
export function KonkordDownloadLink() {
  const copyInvite = useCopyInvite();

  return (
    <Show when={!window.native && !isMobileDevice()}>
      <NarrowDownload href={DOWNLOAD_URL} onClick={copyInvite}>
        <WindowsIcon />
        Baixar para Windows
      </NarrowDownload>
    </Show>
  );
}

/**
 * Konkord: what the app is for and the Windows download, in the side panel of
 * the logged-out pages (where Stoat promotes its own apps, see AppUpsell)
 */
export function KonkordPitch() {
  const copyInvite = useCopyInvite();

  return (
    <>
      <Copy>
        <h2>
          Sua turma, seu chat, <span>sua chamada.</span>
        </h2>
        <p>
          Mensagens, chamadas com servidor no Brasil e transmissão de tela em alta
          qualidade. De graça.
        </p>
        <p class="note">Já tem conta no Stoat? É a mesma: é só entrar.</p>
        <Show when={!window.native}>
          <DownloadButton href={DOWNLOAD_URL} onClick={copyInvite}>
            <WindowsIcon />
            Baixar para Windows
          </DownloadButton>
        </Show>
      </Copy>
      <Watermark aria-hidden="true">
        <KonkordMark size={340} />
      </Watermark>
    </>
  );
}
