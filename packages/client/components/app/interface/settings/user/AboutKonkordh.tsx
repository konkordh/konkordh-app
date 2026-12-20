import { createSignal, onCleanup, Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { css } from "styled-system/css";

import {
  buildDate,
  desktopBuilt,
  desktopVersion,
  webBuild,
} from "@revolt/common/buildInfo";
import { Symbol } from "@revolt/ui";

type StoatLinks = {
  terms_of_service?: string;
  privacy_policy?: string;
  guidelines?: string;
};

/** Konkordh's own pages: the site, its privacy policy and the VIP's terms */
const KONKORDH_LINKS = {
  site: "https://konkordh.com/",
  privacy: "https://konkordh.com/privacidade.html",
  vipTerms: "https://konkordh.com/termos-vip.html",
  // the AGPL-3.0 asks that users can get the source of what they run
  source: "https://github.com/konkordh/konkordh-app",
};

/**
 * Footer of the settings menu: the running site and app versions (copied in
 * one click for a bug report), Konkordh's pages apart from the Stoat
 * account's, and the engine's versions in small print. Stoat asks custom
 * clients to say they are not theirs, hence the note.
 */
export function AboutKonkordh(props: { stoatLinks?: StoatLinks }) {
  const [copied, setCopied] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  const native = () =>
    (
      window as {
        native?: {
          versions: {
            electron(): string;
            node(): string;
            chrome(): string;
          };
        };
      }
    ).native?.versions;

  const siteDate = () => buildDate(webBuild.date);
  const appDate = () => buildDate(desktopBuilt());
  const engine = () => {
    const v = native();
    return v
      ? `Electron ${v.electron()} · Node ${v.node()} · Chrome ${v.chrome()}`
      : "";
  };

  /** what goes into a bug report */
  const summary = () =>
    [
      `Konkordh site ${webBuild.commit}${siteDate() ? ` (${siteDate()})` : ""}`,
      desktopVersion() &&
        `app ${desktopVersion()}${appDate() ? ` (${appDate()})` : ""}`,
      engine(),
    ]
      .filter(Boolean)
      .join("\n");

  function copy() {
    navigator.clipboard
      ?.writeText(summary())
      .then(() => {
        setCopied(true);
        clearTimeout(timer);
        timer = setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  }

  return (
    <section class={card} aria-label="Sobre o Konkordh">
      <header class={head}>
        <span class={title}>Konkordh</span>
        <button
          type="button"
          class={copyButton}
          onClick={copy}
          title="Copiar as versões (para mandar junto de um relato de erro)"
          aria-label="Copiar as versões"
        >
          <Symbol size={15}>{copied() ? "check" : "content_copy"}</Symbol>
          <span>{copied() ? "Copiado" : "Copiar"}</span>
        </button>
      </header>

      <dl class={rows}>
        <dt>Site</dt>
        <dd title={summary()}>
          <code>{webBuild.commit}</code>
          <Show when={siteDate()}>
            <span class={when}>{siteDate()}</span>
          </Show>
        </dd>
        <Show when={desktopVersion()}>
          {(version) => (
            <>
              <dt>App</dt>
              <dd title={summary()}>
                <code>{version()}</code>
                <Show when={appDate()}>
                  <span class={when}>{appDate()}</span>
                </Show>
              </dd>
            </>
          )}
        </Show>
      </dl>

      <p class={note}>
        App independente, feito sobre o código aberto do Stoat. Usa a sua conta
        do Stoat, mas não é um app do Stoat.
      </p>

      <nav class={links} aria-label="Páginas do Konkordh">
        <span class={linkGroup}>Konkordh</span>
        <a href={KONKORDH_LINKS.site} target="_blank" rel="noopener noreferrer">
          Site
        </a>
        <a
          href={KONKORDH_LINKS.privacy}
          target="_blank"
          rel="noopener noreferrer"
        >
          Privacidade
        </a>
        <a
          href={KONKORDH_LINKS.vipTerms}
          target="_blank"
          rel="noopener noreferrer"
        >
          Termos do Apoiador e da loja
        </a>
        <a
          href={KONKORDH_LINKS.source}
          target="_blank"
          rel="noopener noreferrer"
        >
          Código-fonte
        </a>
      </nav>

      <Show when={props.stoatLinks}>
        {(stoat) => (
          <nav class={links} aria-label="Regras da conta do Stoat">
            <span class={linkGroup}>Conta Stoat</span>
            <Show when={stoat().terms_of_service}>
              <a
                href={stoat().terms_of_service}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Trans>Terms</Trans>
              </a>
            </Show>
            <Show when={stoat().privacy_policy}>
              <a
                href={stoat().privacy_policy}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Trans>Privacy</Trans>
              </a>
            </Show>
            <Show when={stoat().guidelines}>
              <a
                href={stoat().guidelines}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Trans>Guidelines</Trans>
              </a>
            </Show>
          </nav>
        )}
      </Show>

      <Show when={engine()}>
        <p class={tech} title={engine()}>
          {engine()}
        </p>
      </Show>
    </section>
  );
}

const card = css({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  marginTop: "8px",
  padding: "12px",
  borderRadius: "14px",
  background: "var(--md-sys-color-surface-container)",
  border: "1px solid var(--md-sys-color-outline-variant)",
  color: "var(--md-sys-color-on-surface-variant)",
  fontSize: "12px",
  lineHeight: 1.4,
  minWidth: 0,
});

const head = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

const title = css({
  fontSize: "14px",
  fontWeight: 700,
  letterSpacing: "0.02em",
  color: "var(--md-sys-color-on-surface)",
  userSelect: "none",
});

const copyButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  height: "26px",
  padding: "0 10px",
  border: "none",
  borderRadius: "13px",
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--md-sys-color-on-secondary-container)",
  background: "var(--md-sys-color-secondary-container)",
  transition: "filter .15s ease-out, transform .15s ease-out",
  "&:hover": { filter: "brightness(1.1)" },
  "&:active": { transform: "scale(0.96)" },
  "&:focus-visible": {
    outline: "2px solid var(--md-sys-color-primary)",
    outlineOffset: "2px",
  },
});

const rows = css({
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "baseline",
  columnGap: "10px",
  rowGap: "4px",
  margin: 0,
  "& dt": {
    fontWeight: 600,
    color: "var(--md-sys-color-on-surface)",
    userSelect: "none",
  },
  "& dd": {
    display: "flex",
    alignItems: "baseline",
    gap: "6px",
    margin: 0,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
  },
  "& code": {
    padding: "1px 6px",
    borderRadius: "6px",
    fontFamily: "var(--fonts-monospace, monospace)",
    fontSize: "11.5px",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    userSelect: "all",
  },
});

const when = css({
  overflow: "hidden",
  textOverflow: "ellipsis",
  opacity: 0.8,
});

const note = css({
  margin: 0,
  opacity: 0.75,
});

const links = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  columnGap: "10px",
  rowGap: "2px",
  "& a": {
    color: "var(--md-sys-color-primary)",
    textDecoration: "none",
    "&:hover": { textDecoration: "underline" },
    // room for a finger on touch screens
    "@media (hover: none)": { padding: "8px 2px" },
  },
});

const linkGroup = css({
  fontSize: "10.5px",
  fontWeight: 700,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  opacity: 0.7,
  userSelect: "none",
});

const tech = css({
  margin: 0,
  fontSize: "10.5px",
  opacity: 0.5,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});
