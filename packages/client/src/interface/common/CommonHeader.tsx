import { BiRegularChevronLeft, BiRegularChevronRight } from "solid-icons/bi";

import { JSX, Match, Show, Switch } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { css } from "styled-system/css";

import { useLocation, useNavigate } from "@revolt/routing";
import { useVoice } from "@revolt/rtc";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import { Symbol } from "@revolt/ui";

/**
 * Wrapper for header icons which adds the chevron on the
 * correct side for toggling sidebar (if on desktop) and
 * the hamburger icon to open sidebar (if on mobile).
 */
export function HeaderIcon(props: { children: JSX.Element }) {
  const state = useState();
  const { t } = useLingui();
  const voice = useVoice();
  const navigate = useNavigate();
  const location = useLocation();

  // Konkord: on a phone, in a call and on another page: the call's path
  const callPath = () => {
    const path = state.appDrawer() && voice.channel()?.path;
    return path && !location.pathname.startsWith(path) ? path : undefined;
  };

  return (
    <>
      <div
        class={container}
        onClick={() => {
          const ad = state.appDrawer();
          if (ad) ad.setShown(false);
          else
            state.layout.toggleSectionState(
              LAYOUT_SECTIONS.PRIMARY_SIDEBAR,
              true,
            );
        }}
        use:floating={{
          tooltip: {
            placement: "bottom",
            content: t`Toggle main sidebar`,
          },
        }}
      >
        <Switch
          fallback={
            <>
              <BiRegularChevronRight size={20} />
              {props.children}
            </>
          }
        >
          <Match when={state.appDrawer()}>
            <Symbol>arrow_back</Symbol>
          </Match>
          <Match
            when={state.layout.getSectionState(
              LAYOUT_SECTIONS.PRIMARY_SIDEBAR,
              true,
            )}
          >
            <BiRegularChevronLeft size={20} />
            {props.children}
          </Match>
        </Switch>
      </div>
      {/* Konkord: the call's panel is in the list, hidden behind this page */}
      <Show when={callPath()}>
        {(path) => (
          <button
            type="button"
            class={backToCall}
            aria-label={t`Back to the call`}
            onClick={() => {
              navigate(path());
              state.appDrawer()?.setShown(true);
            }}
          >
            <Symbol>call</Symbol>
          </button>
        )}
      </Show>
    </>
  );
}

/** Konkord: the green of VoiceStatusPanel's way back */
const backToCall = css({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  width: "40px",
  height: "40px",
  borderRadius: "10px",
  cursor: "pointer",
  color: "#3ecf8e",
  background: "color-mix(in srgb, #3ecf8e 14%, transparent)",
  border: "1px solid color-mix(in srgb, #3ecf8e 40%, transparent)",
});

const container = css({
  display: "flex",
  cursor: "pointer",
  alignItems: "center",
});
