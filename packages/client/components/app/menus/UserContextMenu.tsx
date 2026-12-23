import { Trans, useLingui } from "@lingui/solid/macro";
import { useClient } from "@revolt/client";
// (not "@revolt/rtc": that index reaches back into the app, and the build
// then reads a value before it exists)
import { useModals } from "@revolt/modal";
import { useSmartParams } from "@revolt/routing";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { useState } from "@revolt/state";
import { Symbol } from "@revolt/ui";
import { VolumeRow } from "@revolt/ui/components/features/voice/VolumeRow";
import { keepFloatingOpen } from "@revolt/ui/components/floating/clicks";
import { useNavigate } from "@solidjs/router";
import type { Channel, Message, ServerMember, User } from "@stoat/lib";
import { type JSX, Match, Show, Switch } from "solid-js";
import { styled } from "styled-system/jsx";

import {
  ContextMenu,
  ContextMenuButton,
  ContextMenuDivider,
} from "./ContextMenu";
import { NotificationContextMenu } from "./shared/NotificationContextMenu";

/**
 * Konkord: like muting, for video: this person's camera
 * and screen share are no longer received or shown, whenever they turn them
 * on, until the viewer lets them back in. The choice is kept by person
 * (state.voice) and the call applies it at once (rtc/state.tsx)
 */
function HideVideoItem(props: { userId: string }) {
  const state = useState();
  const hidden = () => state.voice.getUserVideoHidden(props.userId);
  return (
    <ContextMenuButton
      icon={
        <IconSlot>
          <Symbol size={16}>{hidden() ? "videocam" : "videocam_off"}</Symbol>
        </IconSlot>
      }
      onClick={() => state.voice.setUserVideoHidden(props.userId, !hidden())}
    >
      {hidden() ? "Mostrar câmera e tela" : "Ocultar câmera e tela"}
    </ContextMenuButton>
  );
}

/**
 * Konkord: not hear this person's sound effects (soundboard)
 * in calls, their voice still heard
 */
function MuteEffectsItem(props: { userId: string }) {
  const state = useState();
  const muted = () => state.voice.getUserEffectsMuted(props.userId);
  return (
    <ContextMenuButton
      icon={
        <IconSlot>
          <Symbol size={16}>{muted() ? "music_note" : "music_off"}</Symbol>
        </IconSlot>
      }
      onClick={() => state.voice.setUserEffectsMuted(props.userId, !muted())}
    >
      {muted() ? "Ouvir efeitos sonoros" : "Silenciar efeitos sonoros"}
    </ContextMenuButton>
  );
}

/**
 * Konkord: "ask before showing a camera" (rtc/hiddenVideo.ts cameraBlocked):
 * accept this person's camera for every call, or go back to asking. Not shown
 * when asking is off or their video is left out (that item covers it)
 */
function CameraSeenItem(props: { userId: string }) {
  const state = useState();
  const seen = () => state.voice.getCameraSeen(props.userId);
  return (
    <Show
      when={
        state.settings.getValue("konkord:camera_ask") !== false &&
        !state.voice.getUserVideoHidden(props.userId)
      }
    >
      <ContextMenuButton
        icon={
          <IconSlot>
            <Symbol size={16}>
              {seen() ? "no_photography" : "photo_camera"}
            </Symbol>
          </IconSlot>
        }
        onClick={() => state.voice.setCameraSeen(props.userId, !seen())}
      >
        {seen()
          ? "Perguntar antes de abrir a câmera"
          : "Abrir a câmera sozinha"}
      </ContextMenuButton>
    </Show>
  );
}

/**
 * Konkord: takes
 * someone out of the call they're in on our voice server. Shown only when we
 * can do it there (Move Members on that call, as the gateway checks)
 */
function DisconnectItem(props: { userId: string; onClose?: () => void }) {
  const client = useClient();
  const { openModal } = useModals();
  const channel = () => {
    for (const [id, room] of Object.entries(konkordVoice.rooms()))
      if (room.participants.some((person) => person.id === props.userId))
        return client().channels.get(id);
  };
  return (
    <Show when={channel()?.havePermission("MoveMembers") && channel()}>
      {(call) => (
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>call_end</Symbol>
            </IconSlot>
          }
          destructive
          onClick={async () => {
            const id = call().id;
            props.onClose?.();
            const result = await konkordVoice.disconnectMember(
              props.userId,
              id,
            );
            if (result !== "ok")
              openModal({
                type: "error2",
                error: new Error(
                  result === "denied"
                    ? "Sem permissão para desconectar nessa chamada."
                    : "Não deu para desconectar (a pessoa pode já ter saído da chamada).",
                ),
              });
          }}
        >
          Desconectar da chamada
        </ContextMenuButton>
      )}
    </Show>
  );
}

/**
 * Context menu for users
 */
export function UserContextMenu(props: {
  user: User;
  onClose?: () => void;
  channel?: Channel;
  member?: ServerMember;
  contextMessage?: Message;
  inVoice?: boolean;
  isScreenshare?: boolean;
  /**
   * Konkord: given while watching this person's stream, adds "Stop watching"
   */
  onStopWatching?: () => void;
}) {
  // TODO: if we take serverId instead, we could dynamically fetch server member here
  // same for the floating menu I guess?
  const state = useState();
  const client = useClient();
  const navigate = useNavigate();
  const { openModal, showError, modals } = useModals();
  const { t } = useLingui();

  // server context
  const params = useSmartParams();

  /**
   * Open direct message channel
   */
  function openDm() {
    props.user
      .openDM()
      .then((channel) => navigate(channel.path))
      .catch(showError);
    props.onClose?.();
  }

  /**
   * Delete channel
   */
  function closeDm() {
    openModal({
      type: "delete_channel",
      channel: props.channel!,
    });
  }

  /**
   * Whether the user's profile modal is already open
   */
  function isProfileOpen() {
    return !!modals.find(
      (m) =>
        m.props.type === "user_profile" &&
        m.props.user.id === props.user.id &&
        m.show,
    );
  }

  /**
   * Whether the member is in timeout
   */
  function isInTimeout(member: ServerMember): boolean {
    return !!member.timeout && member.timeout.getTime() > Date.now();
  }

  /**
   * Open user profile
   */
  function openProfile() {
    openModal({
      type: "user_profile",
      user: props.user,
    });
  }

  /**
   * Mention the user
   */
  function mention() {
    if (!state.draft._setNodeReplacement) return;
    state.draft._setNodeReplacement([props.user.toString()]);
  }

  /**
   * Edit server identity for user
   */
  function editIdentity() {
    openModal({
      type: "server_identity",
      member: props.member!,
    });
  }

  /**
   * Report the user
   */
  function reportUser() {
    openModal({
      type: "report_content",
      target: props.user!,
      client: client(),
      contextMessage: props.contextMessage,
    });
  }

  /**
   * Edit this user's roles
   */
  function editRoles() {
    openModal({
      type: "user_profile_roles",
      member: props.member!,
    });
  }

  /**
   * Timeout the member
   */
  function timeoutMember() {
    openModal({
      type: "timeout_member",
      member: props.member!,
    });
  }

  /**
   * Remove timeout from the member
   */
  function removeTimeout() {
    openModal({
      type: "remove_timeout",
      member: props.member!,
    });
  }

  /**
   * Kick the member
   */
  function kickMember() {
    openModal({
      type: "kick_member",
      member: props.member!,
    });
  }

  /**
   * Ban the member
   */
  function banMember() {
    openModal({
      type: "ban_member",
      member: props.member!,
    });
  }

  /**
   * Ban the user
   */
  function banUser() {
    openModal({
      type: "ban_non_member",
      user: props.user!,
      server: client().servers.get(params().serverId!)!,
    });
  }

  /**
   * Add friend
   */
  function addFriend() {
    props.user.addFriend().catch(showError);
  }

  /**
   * Remove friend
   */
  function removeFriend() {
    props.user.removeFriend().catch(showError);
  }

  /**
   * Block user
   */
  function blockUser() {
    const user = props.user;
    openModal({
      type: "confirm_action",
      title: t`Block user`,
      user,
      action: () => user.blockUser(),
    });
  }

  /**
   * Konkord: end a friendship, asking first (a request is refused at once)
   */
  function unfriend() {
    const user = props.user;
    openModal({
      type: "confirm_action",
      title: t`Remove friend`,
      user,
      action: () => user.removeFriend(),
    });
  }

  /**
   * Unblock user
   */
  function unblockUser() {
    props.user.unblockUser().catch(showError);
  }

  /**
   * Open user in Stoat Admin Panel
   */
  function openAdminPanel() {
    window.open(
      `https://admin.stoatinternal.com/panel/inspect/user/${props.user.id}`,
      "_blank",
    );
  }

  /**
   * Copy user id to clipboard
   */
  function copyId() {
    navigator.clipboard.writeText(props.user.id);
  }

  /**
   * Remove user from group
   */
  function removeMember() {
    openModal({
      type: "remove_member",
      user: props.user,
      group: props.channel!,
    });
  }

  /**
   * Transfer group ownership
   */
  function transferGroup() {
    openModal({
      type: "transfer_ownership",
      channel: props.channel!,
      user: props.user,
    });
  }

  /**
   * Whether the user can edit identity on this server
   */
  function canEditIdentity() {
    return (
      props.member &&
      (props.user.self
        ? props.member!.server!.havePermission("ChangeNickname") ||
          props.member!.server!.havePermission("ChangeAvatar")
        : (props.member!.server!.havePermission("ManageNicknames") ||
            props.member!.server!.havePermission("RemoveAvatars")) &&
          props.member!.inferiorTo(props.member!.server!.member!))
    );
  }

  /**
   * Whether the user can edit roles for this member
   */
  function canEditRoles() {
    return (
      props.member &&
      (props.member?.server?.owner?.self ||
        (props.member?.server?.havePermission("AssignRoles") &&
          props.member.inferiorTo(props.member.server.member!)))
    );
  }

  /**
   * Whether the user can timeout this member
   */
  function canTimeout() {
    return (
      !props.user.self &&
      props.member?.server?.havePermission("TimeoutMembers") &&
      props.member.inferiorTo(props.member.server.member!)
    );
  }

  /**
   * Whether the user can kick this member
   */
  function canKick() {
    return (
      !props.user.self &&
      props.member?.server?.havePermission("KickMembers") &&
      props.member.inferiorTo(props.member.server.member!)
    );
  }

  /**
   * Whether the user can ban this member
   */
  function canBan() {
    return (
      !props.user.self &&
      props.member?.server?.havePermission("BanMembers") &&
      props.member.inferiorTo(props.member.server.member!)
    );
  }

  /**
   * Whether the user can ban a non-member in the current server
   */
  function canBanNonMember() {
    return (
      !props.user.self &&
      props.member?.server?.havePermission("BanMembers") &&
      params().serverId &&
      !props.member
    );
  }

  /**
   * Whether the user can remove a member from the current group
   */
  function canRemoveMemberFromGroup() {
    return (
      props.channel?.type === "Group" &&
      !props.user.self &&
      props.channel.owner?.id !== props.user.id &&
      (props.channel.havePermission("ManageChannel") ||
        props.channel.owner?.self)
    );
  }

  /**
   * Whether the user can transfer ownership of the current group
   */
  function canTransferGroup() {
    return (
      props.channel?.type === "Group" &&
      props.channel.owner?.self &&
      !props.user.self
    );
  }

  return (
    <ContextMenu class="UserContextMenu">
      {/* Voice controls */}
      <Show when={props.inVoice && !props.user.self && !props.isScreenshare}>
        {/* Konkord: one line, the slider unmutes and zero mutes */}
        <VolumeItem
          onpointerdown={(e) => e.stopImmediatePropagation()}
          on:click={keepFloatingOpen}
        >
          <VolumeTitle>Volume</VolumeTitle>
          <VolumeRow
            max={3}
            muted={state.voice.getUserMuted(props.user.id)}
            volume={state.voice.getUserVolume(props.user.id)}
            onMute={(muted) => state.voice.setUserMuted(props.user.id, muted)}
            onVolume={(volume) =>
              state.voice.setUserVolume(props.user.id, volume)
            }
          />
        </VolumeItem>
        <CameraSeenItem userId={props.user.id} />
        <HideVideoItem userId={props.user.id} />
        <MuteEffectsItem userId={props.user.id} />
        <ContextMenuDivider />
      </Show>
      <Show when={!props.user.self && !props.isScreenshare}>
        <DisconnectItem userId={props.user.id} onClose={props.onClose} />
      </Show>
      <Show when={props.isScreenshare && !props.user.self}>
        <VolumeItem
          onpointerdown={(e) => e.stopImmediatePropagation()}
          on:click={keepFloatingOpen}
        >
          <VolumeTitle>Volume da transmissão</VolumeTitle>
          <VolumeRow
            max={3}
            muted={state.voice.getScreenShareMuted(props.user.id)}
            volume={state.voice.getScreenShareVolume(props.user.id)}
            onMute={(muted) =>
              state.voice.setScreenShareMuted(props.user.id, muted)
            }
            onVolume={(volume) =>
              state.voice.setScreenShareVolume(props.user.id, volume)
            }
          />
        </VolumeItem>
        <Show when={props.onStopWatching}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>visibility_off</Symbol>
              </IconSlot>
            }
            onClick={() => props.onStopWatching?.()}
          >
            <Trans>Stop watching</Trans>
          </ContextMenuButton>
        </Show>
        <CameraSeenItem userId={props.user.id} />
        <HideVideoItem userId={props.user.id} />
        <ContextMenuDivider />
      </Show>

      {/* Quick actions: Profile, Message, Mention */}
      <Show when={!isProfileOpen()}>
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>account_circle</Symbol>
            </IconSlot>
          }
          onClick={openProfile}
        >
          Ver perfil completo
        </ContextMenuButton>
      </Show>
      <Show when={props.user.relationship === "Friend" || props.user.bot}>
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>chat</Symbol>
            </IconSlot>
          }
          onClick={openDm}
        >
          <Trans>Message</Trans>
        </ContextMenuButton>
      </Show>
      <Show when={props.channel?.type === "TextChannel"}>
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>alternate_email</Symbol>
            </IconSlot>
          }
          onClick={mention}
        >
          <Trans>Mention</Trans>
        </ContextMenuButton>
      </Show>

      {/* DM-specific section */}
      <Show when={props.channel?.type === "DirectMessage"}>
        <ContextMenuDivider />
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>close</Symbol>
            </IconSlot>
          }
          onClick={closeDm}
          destructive
        >
          <Trans>Close chat</Trans>
        </ContextMenuButton>
        <NotificationContextMenu channel={props.channel!} />
      </Show>

      {/* Server identity and roles */}
      <Show when={canEditIdentity() || canEditRoles()}>
        <ContextMenuDivider />
        <Show when={canEditIdentity()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>face</Symbol>
              </IconSlot>
            }
            onClick={editIdentity}
          >
            <Switch fallback={<Trans>Edit identity</Trans>}>
              <Match when={props.user.self}>
                <Trans>Edit your identity</Trans>
              </Match>
            </Switch>
          </ContextMenuButton>
        </Show>
        <Show when={canEditRoles()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>assignment_ind</Symbol>
              </IconSlot>
            }
            onClick={editRoles}
          >
            <Trans>Edit roles</Trans>
          </ContextMenuButton>
        </Show>
      </Show>

      {/* Social: friend requests */}
      <Show
        when={
          !props.user.self &&
          !props.user.bot &&
          (props.user.relationship === "None" ||
            props.user.relationship === "Incoming" ||
            props.user.relationship === "Outgoing")
        }
      >
        <ContextMenuDivider />
        <Show when={props.user.relationship === "None"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_add_alt</Symbol>
              </IconSlot>
            }
            onClick={addFriend}
          >
            <Trans>Add friend</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={props.user.relationship === "Incoming"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_add_alt</Symbol>
              </IconSlot>
            }
            onClick={addFriend}
          >
            <Trans>Accept friend request</Trans>
          </ContextMenuButton>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>cancel</Symbol>
              </IconSlot>
            }
            onClick={removeFriend}
            destructive
          >
            <Trans>Reject friend request</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={props.user.relationship === "Outgoing"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>cancel</Symbol>
              </IconSlot>
            }
            onClick={removeFriend}
            destructive
          >
            <Trans>Cancel friend request</Trans>
          </ContextMenuButton>
        </Show>
      </Show>

      {/* Moderation: kick, ban */}
      {/** TODO: #287 timeout users */}
      <Show
        when={
          canRemoveMemberFromGroup() ||
          (props.member && (canTimeout() || canKick() || canBan()))
        }
      >
        <ContextMenuDivider />
        <Show when={canRemoveMemberFromGroup()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_remove</Symbol>
              </IconSlot>
            }
            onClick={removeMember}
            destructive
          >
            <Trans>Remove Member</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={canTransferGroup()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_add_alt</Symbol>
              </IconSlot>
            }
            onClick={transferGroup}
            destructive
          >
            <Trans>Transfer Ownership</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={canTimeout() && !isInTimeout(props.member!)}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>timer</Symbol>
              </IconSlot>
            }
            onClick={timeoutMember}
            destructive
          >
            <Trans>Timeout Member</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={canTimeout() && isInTimeout(props.member!)}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>timer_off</Symbol>
              </IconSlot>
            }
            onClick={removeTimeout}
            destructive
          >
            <Trans>Remove Timeout</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={canKick()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_remove</Symbol>
              </IconSlot>
            }
            onClick={kickMember}
            destructive
          >
            <Trans>Kick member</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={canBan()}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>do_not_disturb_on</Symbol>
              </IconSlot>
            }
            onClick={banMember}
            destructive
          >
            <Trans>Ban member</Trans>
          </ContextMenuButton>
        </Show>
      </Show>
      <Show when={canBanNonMember()}>
        <ContextMenuDivider />
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>do_not_disturb_on</Symbol>
            </IconSlot>
          }
          onClick={banUser}
          destructive
        >
          <Trans>Ban user</Trans>
        </ContextMenuButton>
      </Show>

      {/* Safety: remove friend, block, report */}
      <Show when={!props.user.self}>
        <ContextMenuDivider />
        <Show when={props.user.relationship === "Friend"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>person_remove</Symbol>
              </IconSlot>
            }
            onClick={unfriend}
            destructive
          >
            <Trans>Remove friend</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={props.user.relationship !== "Blocked"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>block</Symbol>
              </IconSlot>
            }
            onClick={blockUser}
            destructive
          >
            <Trans>Block user</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={props.user.relationship === "Blocked"}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>add_circle_outline</Symbol>
              </IconSlot>
            }
            onClick={unblockUser}
          >
            <Trans>Unblock user</Trans>
          </ContextMenuButton>
        </Show>
        <Show when={!props.user.privileged}>
          <ContextMenuButton
            icon={
              <IconSlot>
                <Symbol size={16}>report</Symbol>
              </IconSlot>
            }
            onClick={reportUser}
            destructive
          >
            <Trans>Report user</Trans>
          </ContextMenuButton>
        </Show>
      </Show>

      {/* Developer tools */}
      <Show
        when={
          state.settings.getValue("advanced:admin_panel") ||
          state.settings.getValue("advanced:copy_id")
        }
      >
        <ContextMenuDivider />
      </Show>
      <Show when={state.settings.getValue("advanced:admin_panel")}>
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>admin_panel_settings</Symbol>
            </IconSlot>
          }
          onClick={openAdminPanel}
        >
          <Trans>Admin Panel</Trans>
        </ContextMenuButton>
      </Show>
      <Show when={state.settings.getValue("advanced:copy_id")}>
        <ContextMenuButton
          icon={
            <IconSlot>
              <Symbol size={16}>badge</Symbol>
            </IconSlot>
          }
          onClick={copyId}
        >
          <Trans>Copy user ID</Trans>
        </ContextMenuButton>
      </Show>
    </ContextMenu>
  );
}

/**
 * Provide floating user menus on this element
 * @param user User
 * @param member Server Member
 * @param contextMessage Message
 * @param contextGroup Group
 */
export function floatingUserMenus(
  user: User,
  member?: ServerMember,
  bot?: { owner: string },
  contextMessage?: Message,
  contextGroup?: Channel,
): JSX.Directives["floating"] & object {
  return {
    userCard: {
      user,
      member,
      bot,
      // we could use message to display masquerade info in user card
    },
    /**
     * Build user context menu
     */
    contextMenu() {
      return (
        <UserContextMenu
          user={user}
          member={member}
          contextMessage={contextMessage}
          channel={contextMessage?.channel ?? contextGroup}
        />
      );
    },
  };
}

export function floatingUserMenusFromMessage(message: Message) {
  return message.author
    ? floatingUserMenus(
        message.author!,
        message.member,
        message.author!.bot,
        message,
      )
    : {}; // TODO: webhook menu
}

const IconSlot = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "16px",
    height: "16px",
    flexShrink: 0,
  },
});

/**
 * Konkord: a volume line in the menu (not a button: clicks keep the menu open)
 */
const VolumeItem = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    padding: "4px 12px 6px 14px",
  },
});

const VolumeTitle = styled("div", {
  base: {
    fontSize: "12px",
    fontWeight: 600,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});
