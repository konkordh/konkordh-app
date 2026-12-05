import { Component, JSX, Match, Show, Switch, createMemo } from "solid-js";
import { styled } from "styled-system/jsx";

import { Channel, Server as ServerI } from "@stoat/lib";

import {
  CategoryContextMenu,
  ChannelContextMenu,
  ServerSidebarContextMenu,
} from "@revolt/app";
import { useClient, useUser } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useLocation, useParams, useSmartParams } from "@revolt/routing";
import { useState } from "@revolt/state";
import { LAYOUT_SECTIONS } from "@revolt/state/stores/Layout";
import { VoiceStatusPanel } from "@revolt/ui/components/features/voice/VoiceStatusPanel";

import { HomeSidebar, ServerList, ServerSidebar } from "./navigation";
import { UserBar } from "./navigation/UserBar";

const MainBar = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    // Konkord: clear over the theme's gradient (a darker rectangle cut it off
    // in a straight line along the column and under the title bar); the
    // channel list card darkens instead
    background: "var(--konkord-clear-low)",
    // Konkord: the channel list is a closed card, no line along the column
    // Konkord: longer channel names fit (only this column, the member list
    // uses the same variable)
    "--layout-width-channel-sidebar": "288px",

    _phone: {
      // full screen over the channel area: keeps it covered
      background: "var(--konkord-pane-low)",
      borderRight: "none",
      "--layout-width-channel-sidebar": "auto",
      position: "absolute",
      width: "100vw",
      height: "100%",
    },
  },
});

/**
 * Konkord: server list and channel list side by side; the call panel and the
 * user bar go under both, edge to edge
 */
const Columns = styled("div", {
  base: {
    display: "flex",
    flexGrow: 1,
    minHeight: 0,
  },
});

const SideColumn = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    overflow: "hidden",
    // Konkord: a closed card (all corners round), ending above the call
    // panel and the user bar instead of running into them
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 7%, transparent)",
    borderRadius: "12px",
    marginRight: "8px",
    marginBottom: "8px",
    // Konkord: a bit darker over gradient themes, inside the card's edge
    background: "var(--konkord-pane-low)",

    // Konkord: the channel list fills the column and scrolls inside it; the
    // sidebar sets flexShrink 0 (for the width), which let long lists grow
    // under the user bar
    "& > :first-child": {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },

    // with the call panel below, the channel list's rounded bottom corner
    // moves to the panel (it showed as a notch between the two)
    "&:has(> :nth-child(2)) > :first-child": {
      borderBottomLeftRadius: 0,
    },

    _phone: {
      flexGrow: 1,
      margin: 0,
      border: "none",
      borderRadius: 0,
      background: "transparent",
    },
  },
});

/**
 * Left-most channel navigation sidebar
 */
export const Sidebar = (props: {
  /**
   * Menu generator TODO FIXME: remove
   */
  menuGenerator: (t: ServerI | Channel) => JSX.Directives["floating"];
}) => {
  const user = useUser();
  const state = useState();
  const client = useClient();
  const { openModal } = useModals();

  const params = useParams<{ server: string }>();
  const location = useLocation();

  // channel list, call panel and user bar
  const sideColumn = () =>
    state.layout.getSectionState(LAYOUT_SECTIONS.PRIMARY_SIDEBAR, true) &&
    !location.pathname.startsWith("/discover");

  return (
    <MainBar class="main_bar">
      <Columns>
        <ServerList
          orderedServers={state.ordering.orderedServers(client())}
          orderedEntries={state.ordering.orderedEntries(client())}
          setServerOrder={state.ordering.setServerOrder}
          unreadConversations={state.ordering
            .orderedConversations(client())
            .filter(
              // TODO: muting channels
              (channel) => channel.unread,
            )}
          user={user()!}
          selectedServer={() => params.server}
          onCreateOrJoinServer={() =>
            openModal({
              type: "create_or_join_server",
              client: client(),
            })
          }
          menuGenerator={props.menuGenerator}
          showSettings={!sideColumn()}
        />
        <Show when={sideColumn()}>
          <SideColumn>
            <Switch fallback={<Home />}>
              <Match when={params.server}>
                <Server />
              </Match>
            </Switch>
          </SideColumn>
        </Show>
      </Columns>
      {/* Konkord: call status and controls, then the user bar, under both
          columns */}
      <Show when={sideColumn()}>
        <VoiceStatusPanel />
        <UserBar />
      </Show>
    </MainBar>
  );
};

/**
 * Render sidebar for home
 */
const Home: Component = () => {
  const params = useSmartParams();
  const client = useClient();
  const state = useState();
  const conversations = createMemo(() =>
    state.ordering.orderedConversations(client()),
  );

  return (
    <HomeSidebar
      conversations={conversations}
      channelId={params().channelId}
      openSavedNotes={(navigate) => {
        // Check whether the saved messages channel exists already
        const channelId = [...client()!.channels.values()].find(
          (channel) => channel.type === "SavedMessages",
        )?.id;

        if (navigate) {
          if (channelId) {
            // Navigate if exists
            navigate(`/channel/${channelId}`);
          } else {
            // If not, try to create one but only if navigating
            client()!
              .user!.openDM()
              .then((channel) => navigate(`/channel/${channel.id}`));
          }
        }

        // Otherwise return channel ID if available
        return channelId;
      }}
    />
  );
};

/**
 * Render sidebar for a server
 */
const Server: Component = () => {
  const { openModal } = useModals();
  const params = useSmartParams();
  const client = useClient();

  /**
   * Resolve the server
   * @returns Server
   */
  const server = () => client()!.servers.get(params().serverId!)!;

  /**
   * Open the server information modal
   */
  function openServerInfo() {
    openModal({
      type: "server_info",
      server: server(),
    });
  }

  /**
   * Open the server settings modal
   */
  function openServerSettings() {
    openModal({
      type: "settings",
      config: "server",
      context: server(),
    });
  }

  return (
    <Show when={server()}>
      <ServerSidebar
        server={server()}
        channelId={params().channelId}
        openServerInfo={openServerInfo}
        openServerSettings={openServerSettings}
        menuGenerator={(target) => ({
          contextMenu: () =>
            target instanceof Channel ? (
              <ChannelContextMenu channel={target} />
            ) : target instanceof ServerI ? (
              <ServerSidebarContextMenu server={target} />
            ) : (
              <CategoryContextMenu server={server()} category={target} />
            ),
        })}
      />
    </Show>
  );
};
