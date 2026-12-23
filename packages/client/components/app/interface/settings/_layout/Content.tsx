import { Accessor, JSX, Setter, Show, createEffect, on } from "solid-js";
import { Motion, Presence } from "solid-motionone";

import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { Trans, useLingui } from "@lingui/solid/macro";

import { useState } from "@revolt/state";
import { Breadcrumbs, IconButton, Symbol, Text } from "@revolt/ui";

import { SettingsList } from "..";
import { useSettingsNavigation } from "../Settings";

/**
 * Content portion of the settings menu
 */
export function SettingsContent(props: {
  onClose?: () => void;
  children: JSX.Element;
  list: Accessor<SettingsList<unknown>>;
  title: (ctx: SettingsList<never>, key: string) => string;
  page: Accessor<string | undefined>;
  ref: Setter<HTMLDivElement | undefined>;
  action: Accessor<(() => JSX.Element) | undefined>;
}) {
  const { navigate } = useSettingsNavigation();
  const { diagDrawer } = useState();
  const { t } = useLingui();
  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Konkord: another page starts at its top (it opened wherever the page
  // before it had been scrolled to). Not when going into a page's own
  // sub-page or back from it: the old page is still sliding out
  let scroller: HTMLDivElement | undefined;
  createEffect(
    on(
      () => props.page(),
      (page, previous) => {
        if (!scroller || !page || !previous) return;
        if (page.startsWith(previous) || previous.startsWith(page)) return;
        scroller.scrollTop = 0;
      },
      { defer: true },
    ),
  );

  return (
    <div
      ref={(element) => {
        scroller = element;
        props.ref(element);
      }}
      use:scrollable={{ class: base }}
    >
      <Show when={props.page()}>
        <InnerContent class="settings_cont">
          <InnerColumn>
            {/* Konkord: on a phone, back to the list of settings */}
            <BackToList
              type="button"
              onClick={() => diagDrawer()?.setShown(false)}
            >
              <Symbol>arrow_back</Symbol>
              <Trans>Back</Trans>
            </BackToList>
            <Show when={props.page() !== "account"}>
              <Text class="title" size="large">
                <Breadcrumbs
                  elements={props.page()!.split("/")}
                  renderElement={(key) =>
                    props.title(props.list() as SettingsList<never>, key)
                  }
                  navigate={(keys) => navigate(keys.join("/"))}
                />
              </Text>
            </Show>
            {props.children}
            <div class={css({ minHeight: "80px" })} />
          </InnerColumn>
        </InnerContent>
      </Show>
      <ActionRail>
        <Show when={props.onClose}>
          <CloseAction class="close">
            <IconButton
              variant="tonal"
              aria-label={t`Close`}
              onPress={props.onClose}
            >
              <Symbol>close</Symbol>
            </IconButton>
          </CloseAction>
        </Show>
        <FloatingActions>
          <Presence>
            <Show when={props.action()} keyed>
              {(renderAction) => (
                <Motion.div
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{
                    opacity: 0,
                    scale: 0.8,
                    transition: {
                      duration: reduceMotion ? 0 : 0.2,
                      easing: [0.3, 0, 0.8, 0.15],
                    },
                  }}
                  transition={{
                    duration: reduceMotion ? 0 : 0.3,
                    easing: [0.05, 0.7, 0.1, 1],
                  }}
                  style={{ "transform-origin": "center" }}
                >
                  {renderAction()}
                </Motion.div>
              )}
            </Show>
          </Presence>
        </FloatingActions>
      </ActionRail>
    </div>
  );
}

/**
 * Base styles
 */
const BackToList = styled("button", {
  base: {
    display: "none",
    alignSelf: "flex-start",
    alignItems: "center",
    gap: "var(--gap-sm)",
    padding: "var(--gap-sm) var(--gap-md) var(--gap-sm) 0",
    color: "var(--md-sys-color-on-surface)",
    fontWeight: 600,
    cursor: "pointer",
    background: "transparent",
    border: "none",

    _phone: {
      display: "flex",
    },
  },
});

const base = css({
  minWidth: 0,
  // Konkord: the list and the page sit in the middle of the window. The
  // room left over is shared with the list's side, so the page's share is
  // counted from what makes both gaps the same (it was 800px: the page a
  // little to the left, and the wide one, Personalização, hard on the right)
  flex: "1 1 660px",
  "&:has([data-settings-wide])": { flexBasis: "1200px" },
  flexDirection: "row",
  display: "flex",
  // Konkord: see-through over gradient themes
  background: "var(--konkord-clear-low)",
  _phone: {
    borderRadius: 0,
    background: "var(--konkord-slide-pane, var(--konkord-clear-low))",
    maskImage: "none",
  },
  // Konkord: a straight hairline from top to bottom (the rounded corners
  // sat at the window's edges and the content scrolled across the curve)
  borderInlineStart:
    "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent)",
  // Konkord: what scrolls past the top and the bottom fades out instead of
  // being cut at the window's edge
  maskImage:
    "linear-gradient(to bottom, transparent 0, #000 28px, #000 calc(100% - 28px), transparent 100%)",

  // Keep unpromoted: avoids stale-layer text blur and prevent the fixed action
  // rail from scrolling with this element instead of the viewport on tablet
  willChange: "auto !important",

  "& > a": {
    textDecoration: "none",
  },

  _tablet: {
    // prevent the fixed action rail from scroll with this element instead of the viewport
    willChange: "auto !important",
    // Konkord: the fixed rail's button sits where the fade would hide it
    maskImage: "none",
  },
});

/**
 * Settings pane
 */
const InnerContent = styled("div", {
  base: {
    gap: "13px",
    minWidth: 0,
    width: "100%",
    display: "flex",
    maxWidth: "740px",
    padding: "80px 32px",
    justifyContent: "stretch",
    zIndex: 1,
    // Konkord: a page of many pieces to look through
    // (Personalização) uses the width the window has, less scrolling down
    "&:has([data-settings-wide])": { maxWidth: "1280px" },

    _tablet: { padding: "12px" },
    _phone: { height: "100%" },
  },
});

/**
 * Pane content column
 */
const InnerColumn = styled("div", {
  base: {
    width: "100%",
    gap: "var(--gap-md)",
    display: "flex",
    flexDirection: "column",
    marginBlockEnd: "80px",
  },
});

/**
 * Viewport-height rail for settings controls
 */
const ActionRail = styled("div", {
  base: {
    height: "100%",
    minWidth: "56px",
    padding: "80px 8px var(--gap-xl)",

    zIndex: 2,
    flexGrow: 1,
    flexShrink: 0,
    alignSelf: "flex-start",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "space-between",
    position: "sticky",
    top: 0,

    _tablet: {
      position: "fixed",
      insetInlineEnd: 0,
      height: "calc(100dvh - var(--konkord-titlebar, 0px))",
      padding: "12px",
      paddingBlockStart: "calc(12px + var(--inset-top))",
      paddingInlineEnd: "calc(12px + var(--inset-right))",
      paddingBlockEnd: "calc(12px + var(--inset-bottom))",
      alignItems: "flex-end",
      justifyContent: "flex-end",
      pointerEvents: "none",

      "& > *": {
        pointerEvents: "auto",
      },
    },
  },
});

/**
 * Bottom-end anchor for actions belonging to the current settings page
 */
const FloatingActions = styled("div", {
  base: {
    height: "fit-content",
  },
});

/**
 * Positioning for close button
 */
const CloseAction = styled("div", {
  base: {
    visibility: "visible",

    "&:after": {
      content: '"ESC"',
      marginTop: "4px",
      display: "flex",
      justifyContent: "center",
      width: "40px",
      fontWeight: 600,
      color: "var(--md-sys-color-on-surface)",
      fontSize: "0.75rem",
    },

    _tablet: {
      display: "none",
    },
  },
});
