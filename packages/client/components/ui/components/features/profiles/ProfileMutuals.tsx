import { For, Show } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { useQuery } from "@tanstack/solid-query";
import { ServerMember, User } from "stoat.js";
import { css } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";

import { Avatar, Ripple, Text } from "../../design";

import { ProfileCard } from "./ProfileCard";
import { section, sectionTitle } from "./sections";

/** Konkord: how many pictures before the count says the rest */
const MOST_FACES = 5;

function useMutuals(user: () => User) {
  const client = useClient();
  return useQuery(() => ({
    queryKey: ["mutual", user().id],
    // Konkord: the card of the mouse shows it too; asked again only after
    // a while, not every time the mouse stops on the person
    staleTime: 5 * 60_000,
    queryFn: async () => {
      if (user().self || user().bot) {
        return {
          users: [],
          groups: [],
        };
      }

      const clnt = client();
      const { users, servers } = await user().fetchMutual();

      return {
        users: users
          .map((userId) => clnt.users.get(userId)!)
          .filter((user) => user),
        groups: [
          ...servers
            .map((serverId) => clnt.servers.get(serverId)!)
            .filter((server) => server),
          ...clnt.channels.filter(
            (channel) =>
              channel.type === "Group" && channel.recipientIds.has(user().id),
          ),
        ],
      };
    },
  }));
}

/**
 * Konkord: friends and groups in common, one short line each
 */
export function ProfileInCommon(props: { user: User; member?: ServerMember }) {
  const { openModal } = useModals();
  const query = useMutuals(() => props.user);

  const people = () => query.data?.users ?? [];
  const groups = () => query.data?.groups ?? [];

  return (
    <Show when={people().length || groups().length}>
      <div class={section} data-profile-common>
        <span class={sectionTitle}>Em comum</span>
        <Show when={people().length}>
          <button
            type="button"
            class={commonRow}
            onClick={() =>
              openModal({
                type: "user_profile_mutual_friends",
                users: people(),
                server: props.member?.server,
              })
            }
          >
            <span class={faces}>
              <For each={people().slice(0, MOST_FACES)}>
                {(user) => (
                  <Avatar
                    src={user?.animatedAvatarURL}
                    fallback={user?.displayName}
                    size={20}
                  />
                )}
              </For>
            </span>
            {people().length === 1 ? "1 amigo" : `${people().length} amigos`}
          </button>
        </Show>
        <Show when={groups().length}>
          <button
            type="button"
            class={commonRow}
            onClick={() =>
              openModal({
                type: "user_profile_mutual_groups",
                groups: groups(),
              })
            }
          >
            <span class={faces}>
              <For each={groups().slice(0, MOST_FACES)}>
                {(group) => (
                  <Avatar
                    src={group.animatedIconURL}
                    fallback={group.name}
                    size={20}
                  />
                )}
              </For>
            </span>
            {groups().length === 1 ? "1 grupo" : `${groups().length} grupos`}
          </button>
        </Show>
      </div>
    </Show>
  );
}

export function ProfileMutuals(props: { user: User; member?: ServerMember }) {
  const { openModal } = useModals();
  const query = useMutuals(() => props.user);

  /**
   * Open friends modal
   */
  function openFriends() {
    openModal({
      type: "user_profile_mutual_friends",
      users: query.data!.users,
      server: props.member?.server,
    });
  }

  /**
   * Open groups modal
   */
  function openGroups() {
    openModal({
      type: "user_profile_mutual_groups",
      groups: query.data!.groups,
    });
  }

  return (
    <>
      <Show when={query.data?.users.length}>
        <ProfileCard isLink onClick={openFriends}>
          <Ripple />

          <Text class="title" size="large">
            <Trans>Mutuals</Trans>
          </Text>
          <Grid>
            <For each={query.data?.users}>
              {(user) => (
                <Avatar
                  src={user?.animatedAvatarURL}
                  fallback={user?.displayName}
                  size={20}
                />
              )}
            </For>
          </Grid>
        </ProfileCard>
      </Show>
      <Show when={query.data?.groups.length}>
        <ProfileCard isLink onClick={openGroups}>
          <Ripple />

          <Text class="title" size="large">
            <Trans>Groups</Trans>
          </Text>
          <Grid>
            <For each={query.data?.groups}>
              {(group) => (
                <Avatar
                  src={group.animatedIconURL}
                  fallback={group.name}
                  size={20}
                />
              )}
            </For>
          </Grid>
        </ProfileCard>
      </Show>
    </>
  );
}

const commonRow = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  width: "100%",
  padding: "3px 4px",
  border: "none",
  borderRadius: "var(--borderRadius-md)",
  background: "transparent",
  color: "inherit",
  fontSize: "13px",
  textAlign: "left",
  cursor: "pointer",
  transition: "background-color .15s ease-out",
  "&:hover": { background: "var(--md-sys-color-surface-container)" },
});

const faces = css({
  display: "inline-flex",
  gap: "2px",
  flexShrink: 0,
});

const Grid = styled("div", {
  base: {
    gap: "var(--gap-md)",
    display: "flex",
    flexWrap: "wrap",
  },
});
