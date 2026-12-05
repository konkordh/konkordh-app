import {
  createEffect,
  createSignal,
  JSX,
  Match,
  on,
  onCleanup,
  Switch,
} from "solid-js";

import { Server } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { ChannelContextMenu, ServerContextMenu } from "@revolt/app";
import { MessageCache } from "@revolt/app/interface/channels/text/MessageCache";
import { Titlebar } from "@revolt/app/interface/desktop/Titlebar";
import { useClient, useClientLifecycle } from "@revolt/client";
import { State } from "@revolt/client/Controller";
import { NotificationsWorker } from "@revolt/client/NotificationsWorker";
import { useModals } from "@revolt/modal";
import {
  Navigate,
  paramsFromPathname,
  useBeforeLeave,
  useLocation,
} from "@revolt/routing";
import { setActivitySharing } from "@revolt/rtc/friendsActivity";
import { IncomingCall } from "@revolt/rtc/IncomingCall";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import { LoadingScreen } from "@revolt/ui";

import { Keybind, KeybindAction } from "@revolt/keybinds";
import { SlideDrawer } from "../components/ui/components/navigation/SlideDrawer";
import { AgeGate } from "./interface/AgeGate";
import { useAndroidBackHandler } from "./interface/androidBackHandler";
import { KonkordMember } from "./interface/KonkordMember";
import { MicCheckGate } from "./interface/MicCheckGate";
import { Sidebar } from "./interface/Sidebar";

/**
 * Application layout
 */
const Interface = (props: { children: JSX.Element }) => {
  const state = useState();
  const client = useClient();
  const { openModal, modals, remove } = useModals();
  const { isLoggedIn, isSwapping, lifecycle } = useClientLifecycle();
  const { pathname } = useLocation();

  // Konkord: back button of the Android app, see interface/androidBackHandler.ts
  useAndroidBackHandler();

  // Konkord: share the game we're playing with friends (desktop app)
  const shareActivity = () =>
    !isLoggedIn()
      ? "stop"
      : state.settings.getValue("konkord:share_activity")
        ? "share"
        : "off";
  createEffect(on(shareActivity, setActivitySharing));

  useBeforeLeave((e) => {
    if (!e.defaultPrevented) {
      if (e.to === "/settings") {
        e.preventDefault();
        openModal({ type: "settings", config: "user" });
      } else if (typeof e.to === "string") {
        state.layout.setLastActivePath(e.to);
        const params = paramsFromPathname(e.to);
        if (params.channelId) state.layout.pushRecentChannel(params.channelId);
      }
    }
  });

  createEffect(() => {
    if (!isLoggedIn() && !isSwapping()) {
      state.auth.setNextPath(pathname);
    }
  });

  function isDisconnected() {
    return [
      State.Connecting,
      State.Disconnected,
      State.Reconnecting,
      State.Offline,
    ].includes(lifecycle.state());
  }

  //Drawer slider for mobile
  let rootRef, sDrawer: SlideDrawer | undefined, sDrawerEl: HTMLElement;
  const [contRef, setContRef] = createSignal<HTMLDivElement>();
  function rstLayout() {
    state.layout.setSectionState(LAYOUT_SECTIONS.PRIMARY_SIDEBAR, false, false);
    state.layout.setSectionState(LAYOUT_SECTIONS.MEMBER_SIDEBAR, false, true);
  }
  createEffect(() => {
    //Create drawer, again if Content is recreated (e.g. switching accounts)
    const cont = contRef();
    if (cont && cont !== sDrawerEl) {
      sDrawer?.delete();
      sDrawer = new SlideDrawer(cont, rootRef!);
      sDrawerEl = cont;
    }
    //Update on layout change
    if (sDrawer) {
      const en = sDrawer.enabled;
      setTimeout(() => {
        state.setAppDrawer(en ? sDrawer : undefined);
        if (en) rstLayout();
      }, 1);
    }
  });
  onCleanup(() => {
    sDrawer?.delete();
    state.setAppDrawer((sDrawer = undefined));
  });

  return (
    <MessageCache client={client()}>
      <AppRoot ref={rootRef} class="app_root">
        <Titlebar />
        <Switch
          fallback={
            // Konkord: says where it stopped, and tells our server if it stays
            <LoadingScreen
              stage={() => ({
                state: lifecycle.state(),
                failures: lifecycle.failures(),
                retryAt: lifecycle.retryAt(),
                lastError: lifecycle.lastErrorText(),
              })}
              report={(details) => konkordVoice.reportError(details)}
            />
          }
        >
          <Match when={!isLoggedIn()}>
            <Navigate href="/login" />
          </Match>
          <Match when={lifecycle.loadedOnce()}>
            <Keybind
              keybind={KeybindAction.QUICK_SWITCH}
              onPressed={() => {
                const top = [...modals].reverse().find((m) => m.show);
                if (top?.props.type === "quick_switch") {
                  remove(top.id);
                  return;
                }
                if (
                  !modals.some((m) => m.show && m.props.type === "quick_switch")
                ) {
                  openModal({ type: "quick_switch" });
                }
              }}
            />
            <Layout
              disconnected={isDisconnected()}
              style={{ "flex-grow": 1, "min-height": 0 }}
              onDragOver={(e) => {
                if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
              }}
              onDrop={(e) => e.preventDefault()}
            >
              <Sidebar
                menuGenerator={(target) => ({
                  contextMenu: () => {
                    return (
                      <>
                        {target instanceof Server ? (
                          <ServerContextMenu server={target} />
                        ) : (
                          <ChannelContextMenu channel={target} />
                        )}
                      </>
                    );
                  },
                })}
              />
              <Content
                ref={setContRef}
                class="app_body"
                sidebar={state.layout.getSectionState(
                  LAYOUT_SECTIONS.PRIMARY_SIDEBAR,
                  true,
                )}
              >
                {props.children}
              </Content>
            </Layout>
          </Match>
        </Switch>

        <NotificationsWorker />
        {/* Konkord: a call in a DM or group conversation rings, then waits on screen */}
        <IncomingCall />
        {/* Konkord: birth date, calls from 14 years old */}
        <AgeGate />
        {/* Konkord: the Konkord role in Konkord servers */}
        <KonkordMember />
        {/* Konkord: microphone test before the first call */}
        <MicCheckGate />
      </AppRoot>
    </MessageCache>
  );
};

const AppRoot = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    // Konkord: the theme's gradient spans the title bar and the app
    background: "var(--konkord-app-bg)",
  },
});

/**
 * Parent container
 */
const Layout = styled("div", {
  base: {
    display: "flex",
    height: "100%",
    minWidth: 0,
  },
  variants: {
    disconnected: {
      // Konkord: the title bar says "Reconnecting"; painted here too, the
      // colour came through every see-through pane of a theme with a
      // gradient and the whole app turned blue for a moment
      true: {
        color: "var(--md-sys-color-outline)",
        background: "transparent",
      },
      // Konkord: server rail and channel list share one surface, over the
      // theme's gradient when it has one
      false: {
        color: "var(--md-sys-color-outline)",
        background: "transparent",
      },
    },
  },
});

/**
 * Main content container
 */
const Content = styled("div", {
  base: {
    // Konkord: the channel area (header included) sits on pure black, or
    // shows the theme's gradient through
    background: "var(--konkord-pane-lowest)",
    display: "flex",
    width: "100%",
    minWidth: 0,

    _phone: {
      background: "var(--konkord-slide-pane, var(--konkord-pane-lowest))",
    },

    // Konkord: under the desktop app's title bar the content's top-left
    // corner is round, painted in the frame's tone (a see-through overlay,
    // so it matches the bar and the sidebar over any gradient)
    "html[data-konkord-titlebar] &": {
      position: "relative",

      "&::before": {
        content: '""',
        position: "absolute",
        top: 0,
        left: 0,
        width: "12px",
        height: "12px",
        zIndex: 1,
        pointerEvents: "none",
        background:
          "radial-gradient(circle at 100% 100%, transparent 11.5px, var(--konkord-content-corner) 12px)",
      },
    },
  },
  variants: {
    sidebar: {
      false: {
        paddingLeft: "var(--gap-md)",
        borderTopLeftRadius: "var(--borderRadius-lg)",
        borderBottomLeftRadius: "var(--borderRadius-lg)",
        overflow: "hidden",

        _tablet: {
          paddingLeft: 0,
        },
      },
    },
  },
});

export default Interface;
