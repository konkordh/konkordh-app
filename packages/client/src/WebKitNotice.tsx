import { Show, createSignal } from "solid-js";

import { useLocation } from "@solidjs/router";

import { styled } from "styled-system/jsx";

import { isWebKit } from "@revolt/common/lib/browserSupport";
import { IconButton } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

import { CompatibilityTable } from "./CompatibilityTable";
import { webKitNoticeText } from "./webKitNoticeText";

/**
 * Konkord: where closing the notice is remembered (this browser only)
 */
const DISMISSED_KEY = "konkord:webkitNoticeDismissed";

function dismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    // storage blocked: the notice shows again next time
    return false;
  }
}

/**
 * Konkord: Safari, and every browser on the iPhone and the iPad (all Safari
 * inside), works in part: say so, with the table
 * of what works where, until closed, without getting in the way. Not on the
 * login and sign-up pages
 */
export function WebKitNotice() {
  const [show, setShow] = createSignal(isWebKit() && !dismissed());
  const [table, setTable] = createSignal(false);
  const location = useLocation();
  const onAuthPage = () => location.pathname.startsWith("/login");

  function close() {
    setShow(false);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // not remembered, closed for now
    }
  }

  return (
    <Show when={show() && !onAuthPage()}>
      <Notice role="status">
        <Row>
          <Symbol size={20}>info</Symbol>
          <span>
            {webKitNoticeText()}{" "}
            <More type="button" onClick={() => setTable((open) => !open)}>
              {table() ? "Fechar a tabela" : "Ver o que funciona"}
            </More>
          </span>
          <IconButton
            size="xs"
            variant="standard"
            aria-label="Fechar aviso"
            onPress={close}
          >
            <Symbol>close</Symbol>
          </IconButton>
        </Row>
        <Show when={table()}>
          <CompatibilityTable />
        </Show>
      </Notice>
    </Show>
  );
}

// Konkord: like the call banners (SessionRestore), below them
const Notice = styled("div", {
  base: {
    position: "fixed",
    top: "56px",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 999,
    width: "max-content",
    maxWidth: "min(560px, calc(100vw - 32px))",
    maxHeight: "calc(100vh - 80px)",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-sm) var(--gap-sm) var(--gap-sm) var(--gap-lg)",
    borderRadius: "var(--borderRadius-lg)",
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-highest)",
    boxShadow: "0 4px 16px #0006",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
  },
});

// Konkord: a link-like button in the notice text
const More = styled("button", {
  base: {
    // Konkord: tall enough for a finger without moving the text
    padding: "12px 0",
    margin: "-12px 0",
    border: "none",
    background: "none",
    color: "var(--md-sys-color-primary)",
    font: "inherit",
    textDecoration: "underline",
    cursor: "pointer",
  },
});
