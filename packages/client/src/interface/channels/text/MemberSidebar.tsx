import { createMemo, createSignal, Match, Show, Switch } from "solid-js";

import { Plural, Trans, useLingui } from "@lingui/solid/macro";
import { VirtualContainer } from "@minht11/solid-virtual-container";
import { Channel, ServerMember, User } from "@stoat/lib";
import { cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import { floatingUserMenus } from "@revolt/app/menus/UserContextMenu";
import { useClient } from "@revolt/client";
import { createPresenceSync } from "@revolt/client/presenceSync";
import { createIsTimedOut } from "@revolt/common/lib/createIsTimedOut";
import { TextWithEmoji } from "@revolt/markdown";
import { userInformation } from "@revolt/markdown/users";
import { useState } from "@revolt/state";
import {
  Avatar,
  Deferred,
  MenuButton,
  OverflowingText,
  Row,
  Symbol,
  Tooltip,
  typography,
  Username,
  UserStatus,
} from "@revolt/ui";
import {
  Nameplate,
  nameplateHost,
} from "@revolt/ui/components/features/profiles/Nameplate";
import {
  PERSON_AVATAR,
  useProfileHover,
} from "@revolt/ui/components/features/profiles/ProfileHoverCard";
import { cosmeticsOf } from "@revolt/rtc/cosmetics";

interface Props {
  /**
   * Channel
   */
  channel: Channel;

  /**
   * Scroll target element
   */
  scrollTargetElement: HTMLDivElement;

  /**
   * Whether the server is very large and should not display all member information
   */
  isLargeServer?: boolean;
}

/**
 * Member Sidebar
 */
export function MemberSidebar(props: Props) {
  return (
    <Switch>
      <Match when={props.channel.type === "Group"}>
        <GroupMemberSidebar
          channel={props.channel}
          scrollTargetElement={props.scrollTargetElement}
        />
      </Match>
      <Match when={props.channel.type === "TextChannel"}>
        <ServerMemberSidebar
          channel={props.channel}
          scrollTargetElement={props.scrollTargetElement}
          isLargeServer={props.isLargeServer}
        />
      </Match>
    </Switch>
  );
}

/**
 * Server Member Sidebar
 */
export function ServerMemberSidebar(props: Props) {
  const client = useClient();
  // Konkord: a huge server's list only holds who is online, asked on its own
  createPresenceSync(client, () =>
    props.channel.server ? props.channel.serverId : undefined,
  );
  const state = useState();
  const { t } = useLingui();

  type MemberRoleElement =
    | { t: 0; name: string; count: number; icon?: string | null }
    | { t: 1; member: ServerMember; icon?: never; isOnline: boolean };

  // Konkord: filters at the top of the list, kept between sessions
  const showOffline = () => state.settings.getValue("konkord:members_offline");
  const showRoles = () => state.settings.getValue("konkord:members_roles");

  const serverHoistedRoles = createMemo(() =>
    props.channel.server!.orderedRoles.filter((role) => role.hoist),
  );

  const elements = createMemo(() => {
    const hoistedRoles = showRoles() ? serverHoistedRoles() : [];

    const restricted = props.channel.potentiallyRestrictedChannel;
    const byRole: Map<
      string,
      { member: ServerMember; displayName: string; online: boolean }[]
    > = new Map();
    byRole.set("default", []);
    byRole.set("offline", []);
    hoistedRoles.forEach((role) => byRole.set(role.id, []));

    for (const member of client().serverMembers.values()) {
      if (member.id.server !== props.channel.serverId) {
        continue;
      }
      // If the channel is restricted, check for permission
      if (restricted && !member.hasPermission(props.channel, "ViewChannel")) {
        continue;
      }

      // Only hit the store once to reduce watchers.
      // If you need to access anything on the member in a loop define a const here.
      const memberRoles = member.roles;
      const memberName = member.nickname ?? member.user?.displayName ?? "";

      const online = !!member.user?.online;
      if (!online && !showOffline()) continue;

      // Konkord: offline people stay under their role too; "Offline" is for
      // whoever has no role shown separately
      if (memberRoles.length) {
        let assigned;
        for (const hoistedRole of hoistedRoles) {
          if (memberRoles.includes(hoistedRole.id)) {
            byRole.get(hoistedRole.id)!.push({
              member,
              displayName: memberName,
              online,
            });
            assigned = true;
            break;
          }
        }

        if (assigned) continue;
      }

      byRole.get(online ? "default" : "offline")!.push({
        member,
        displayName: memberName,
        online,
      });
    }

    const roles: { id: string; name: string; icon?: string }[] = [];

    const elements: MemberRoleElement[] = [];

    for (const role of hoistedRoles) {
      roles.push({
        id: role.id,
        name: role.name,
        icon: role.icon?.previewUrl,
      });
    }
    roles.push({ id: "default", name: "Online" });
    roles.push({ id: "offline", name: "Offline" });

    for (const role of roles) {
      const roleMembers = byRole
        .get(role.id)!
        .sort(
          (a, b) =>
            Number(b.online) - Number(a.online) ||
            a.displayName?.localeCompare(b.displayName) ||
            0,
        );

      if (!roleMembers?.length) {
        continue;
      }

      elements.push({
        t: 0,
        name: role.name,
        icon: role.icon,
        count: roleMembers.length,
      });

      for (const member of roleMembers) {
        elements.push({
          t: 1,
          member: member.member,
          isOnline: member.online,
        });
      }
    }

    return elements;
  });

  const onlineMembers = createMemo(
    () => elements().filter((ele) => ele.t === 1 && ele.isOnline).length,
  );

  return (
    <Container>
      <Show when={!props.isLargeServer}>
        <MemberTitle bottomMargin="yes">
          <Row align>
            <UserStatus size="0.7em" status="Online" />
            <Plural
              value={onlineMembers()}
              one="# member online"
              other="# members online"
            />
          </Row>
        </MemberTitle>
      </Show>

      {/* Konkord: show or hide offline people and the roles' groups */}
      <Filters>
        <button
          type="button"
          class={filterChip({ on: showOffline() })}
          aria-pressed={showOffline()}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: showOffline()
                ? t`Hide offline members`
                : t`Show offline members`,
            },
          }}
          onClick={() =>
            state.settings.setValue("konkord:members_offline", !showOffline())
          }
        >
          <Symbol size={16}>
            {showOffline() ? "visibility" : "visibility_off"}
          </Symbol>
          <Trans>Offline</Trans>
        </button>
        <button
          type="button"
          class={filterChip({ on: showRoles() })}
          aria-pressed={showRoles()}
          use:floating={{
            tooltip: {
              placement: "bottom",
              content: showRoles() ? t`Don't group by role` : t`Group by role`,
            },
          }}
          onClick={() =>
            state.settings.setValue("konkord:members_roles", !showRoles())
          }
        >
          <Symbol size={16}>shield_person</Symbol>
          <Trans>Roles</Trans>
        </button>
      </Filters>
      <Show when={showRoles() && !serverHoistedRoles().length}>
        <NoRoles>
          <Trans>
            This server has no roles shown separately yet. Turn on "Hoist Role"
            on a role to list its members here.
          </Trans>
        </NoRoles>
      </Show>

      <Deferred>
        <VirtualContainer
          items={elements()}
          scrollTarget={props.scrollTargetElement}
          // Konkord: 10px between rows, so nameplates don't touch
          itemSize={{ height: 52 }}
        >
          {(item) => (
            <div
              style={{
                ...item.style,
                width: "100%",
                "padding-block": "5px",
              }}
            >
              <Switch
                fallback={
                  <CategoryTitle>
                    <Show when={item.item.icon}>
                      <RoleIcon src={item.item.icon!} alt="" />
                    </Show>
                    <span>{(item.item as { name: string }).name}</span>
                    <span>
                      {" – "}
                      {(item.item as { count: number }).count}
                    </span>
                  </CategoryTitle>
                }
              >
                <Match when={item.item.t === 1}>
                  <Member
                    member={(item.item as { member: ServerMember }).member}
                  />
                </Match>
              </Switch>
            </div>
          )}
        </VirtualContainer>
      </Deferred>
    </Container>
  );
}

/**
 * Group Member Sidebar
 */
export function GroupMemberSidebar(props: Props) {
  return (
    <Container>
      <MemberTitle>
        <Row align>
          <Plural
            value={props.channel.recipientIds.size}
            one="# member"
            other="# members"
          />
        </Row>
      </MemberTitle>

      <Deferred>
        <VirtualContainer
          items={props.channel.recipients.toSorted((a, b) =>
            a.displayName.localeCompare(b.displayName),
          )}
          scrollTarget={props.scrollTargetElement}
          // Konkord: 10px between rows, so nameplates don't touch
          itemSize={{ height: 52 }}
        >
          {(item) => (
            <div
              style={{
                ...item.style,
                width: "100%",
                "padding-block": "5px",
              }}
            >
              <Member user={item.item} group={props.channel} />
            </div>
          )}
        </VirtualContainer>
      </Deferred>
    </Container>
  );
}

/**
 * Container styles
 */
const Container = styled("div", {
  base: {
    paddingRight: "var(--gap-md)",
    // Konkord: the width left beside the scrollbar's space (a fixed width
    // went 15px past it: the scrollbar covered the nameplates' right end)
    // and, on a touch screen, room for the scrollbar drawn over the list and
    // nameplates off the screen's edges
    "@media (hover: none)": {
      paddingLeft: "6px",
      paddingRight: "16px",
    },
  },
});

/**
 * Konkord: the filter toggles under the title
 */
const Filters = styled("div", {
  base: {
    display: "flex",
    gap: "6px",
    margin: "20px 14px 0",
  },
});

// Konkord: a class on a plain button, the tooltip directive doesn't run on
// styled components
const filterChip = cva({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    height: "26px",
    padding: "0 10px 0 8px",
    borderRadius: "13px",
    border:
      "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent)",
    background: "transparent",
    color: "var(--md-sys-color-on-surface-variant)",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color .12s ease-out, color .12s ease-out",

    "&:hover": {
      background:
        "color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)",
    },
  },
  variants: {
    on: {
      true: {
        color: "var(--md-sys-color-on-surface)",
        borderColor:
          "color-mix(in srgb, var(--md-sys-color-primary) 55%, transparent)",
        background:
          "color-mix(in srgb, var(--md-sys-color-primary) 18%, transparent)",

        "&:hover": {
          background:
            "color-mix(in srgb, var(--md-sys-color-primary) 26%, transparent)",
        },
      },
    },
  },
});

/**
 * Konkord: said when the role groups are on but no role is hoisted
 */
const NoRoles = styled("div", {
  base: {
    margin: "10px 14px 0",
    fontSize: "12px",
    lineHeight: 1.35,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

/**
 * Category Title
 */
const CategoryTitle = styled("div", {
  base: {
    padding: "28px 14px 0",
    color: "var(--md-sys-color-on-surface)",
    display: "flex",
    alignItems: "center",
    gap: "6px",

    ...typography.raw({ class: "label", size: "small" }),
  },
});

const RoleIcon = styled("img", {
  base: {
    width: "16px",
    height: "16px",
    borderRadius: "var(--borderRadius-sm)",
    objectFit: "cover",
  },
});

/**
 * Member title
 */
const MemberTitle = styled("div", {
  base: {
    marginTop: "12px",
    marginLeft: "14px",
    color: "var(--md-sys-color-on-surface)",

    ...typography.raw({ class: "label", size: "small" }),
  },
  variants: {
    bottomMargin: {
      no: {},
      yes: {
        marginBottom: "-12px",
      },
    },
  },
});

/**
 * Styles required to correctly display name and status
 */
const NameStatusStack = styled("div", {
  base: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
  },
});

function Member(props: {
  user?: User;
  member?: ServerMember;
  group?: Channel;
}) {
  const { t } = useLingui();

  /**
   * Create user information
   */
  const user = () =>
    userInformation((props.user ?? props.member?.user)!, props.member);

  const timedOut = createIsTimedOut(() => props.member?.timeout);

  // Konkord: the name style plays with the pointer on the row, and the
  // person's card opens left of the list
  const [hover, setHover] = createSignal(false);
  const profileHover = useProfileHover({
    user: () => props.user ?? props.member?.user,
    member: () => props.member,
    side: "left",
  });

  const moderationPerms = createMemo(() =>
    props.member?.server?.member?.hasPermission(
      props.member!.server! ?? props.group!,
      "TimeoutMembers",
    ),
  );

  const status = () =>
    (props.user ?? props.member?.user)?.statusMessage((s) =>
      s === "Online"
        ? t`Online`
        : s === "Busy"
          ? t`Busy`
          : s === "Focus"
            ? t`Focus`
            : s === "Idle"
              ? t`Idle`
              : t`Offline`,
    );

  // Konkord: their profile customizations (decoration, nameplate)
  const worn = () => cosmeticsOf((props.user ?? props.member?.user)?.id);

  return (
    <div
      class={nameplateHost}
      use:floating={floatingUserMenus(
        (props.user ?? props.member?.user)!,
        props.member,
        (props.user ?? props.member?.user)?.bot,
        undefined,
        props.group,
      )}
      onMouseEnter={(event) => {
        setHover(true);
        profileHover.enter(event);
      }}
      onMouseLeave={() => {
        setHover(false);
        profileHover.leave();
      }}
    >
      {profileHover.card()}
      <Nameplate plate={worn()?.nameplate} animate={hover()} />
      <MenuButton
        size="person"
        attention={
          (props.user ?? props.member?.user)?.online ? "active" : "muted"
        }
        icon={
          <div
            style={{
              opacity: timedOut() && moderationPerms() ? 0.5 : 1,
            }}
          >
            <Avatar
              // Konkord: the same animated photo as the call, the card and the
              // call list, so all play the same frame from one copy (one place
              // starting over after another looked off)
              src={user().avatar}
              size={PERSON_AVATAR}
              holepunch="bottom-right"
              overlay={
                <UserStatus.Graphic
                  status={(props.user ?? props.member?.user)?.presence}
                />
              }
              decoration={worn()?.decoration}
              animateDecoration={hover()}
            />
          </div>
        }
      >
        <NameStatusStack>
          <OverflowingText>
            <Row align gap="xs">
              <Username
                username={user().username}
                colour={user().colour!}
                nameStyle={worn()?.namestyle?.style}
                nameStylePlays={hover()}
                vipOf={(props.user ?? props.member?.user)?.id}
                owner={
                  !!props.member &&
                  props.member.server?.ownerId === props.member.id.user
                }
              />
              <Show when={timedOut() && moderationPerms}>
                <Tooltip
                  content={t`Timed out until ${props.member!.timeout!.toLocaleString()}`}
                  placement="top"
                >
                  <Symbol size={14}>timer_off</Symbol>
                </Tooltip>
              </Show>
            </Row>
          </OverflowingText>
          <Show when={status()}>
            <Tooltip
              content={() => <TextWithEmoji content={status()!} />}
              placement="top-start"
              aria={status()!}
            >
              <OverflowingText class={typography({ class: "_status" })}>
                <TextWithEmoji content={status()!} />
              </OverflowingText>
            </Tooltip>
          </Show>
        </NameStatusStack>
      </MenuButton>
    </div>
  );
}
