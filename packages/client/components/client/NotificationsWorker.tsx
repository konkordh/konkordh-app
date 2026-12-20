import { createEffect, onCleanup } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import {
  CallStartedSystemMessage,
  ChannelEditSystemMessage,
  ChannelOwnershipChangeSystemMessage,
  ChannelRenamedSystemMessage,
  Message,
  MessagePinnedSystemMessage,
  TextSystemMessage,
  UserModeratedSystemMessage,
  UserSystemMessage,
} from "@stoat/lib";

import { bringAppToFront } from "@revolt/app/interface/settings/user/vipOrderWatch";
import {
  androidNotifyOnTap,
  androidNotifyPermission,
  androidNotifyQuiet,
  androidNotifyShow,
  hasAndroidNotify,
} from "@revolt/common/lib/androidNotify";
import { useNavigate, useSmartParams } from "@revolt/routing";
import { rings } from "@revolt/rtc/ringing";
import { useState } from "@revolt/state";

import { useClient, useNotifications, useSound } from ".";
import { quietList } from "./androidQuiet";
import { isCallAgain, isServerCall } from "./readMarks";

/**
 * Process and display desktop notifications
 */
export function NotificationsWorker() {
  const state = useState();
  const { t } = useLingui();
  const client = useClient();
  const navigate = useNavigate();
  const params = useSmartParams();
  const sound = useSound();

  const { initNotifications, startAndroidPush } = useNotifications();

  /**
   * Handle incoming messages
   * @param message Message
   */
  function onMessage(message: Message) {
    const us = client().user!;

    // Ignore if we are currently looking at the channel
    if (params().channelId === message.channelId && document.hasFocus()) return;

    // Ignore our own messages
    if (message.author?.self) return;

    // Konkord: someone entering a call in a group isn't a
    // message: no sound, no notification (the channel shows who is there)
    if (message.channel && isServerCall(message.channel, message)) return;
    if (isCallAgain(message)) return;

    // Ignore blocked users
    if (message.author?.relationship === "Blocked") return;

    // Ignore muted channels
    if (state.notifications.isMuted(message.channel)) return;

    // Check channel notification settings
    switch (state.notifications.computeForChannel(message.channel!)) {
      case "none":
        return; // ignore if muted/none
      case "mention":
        if (!message.mentioned) return; // ignore if not mentioned
    }

    // Ignore if we're busy or focused
    if (
      us.status?.presence === "Busy" ||
      (us.status?.presence === "Focus" && !message.mentioned)
    )
      return;

    // Generate the title
    let title;
    switch (message.channel!.type) {
      case "SavedMessages":
        return;
      // Konkord: said plainly, without the "@" (on the phone it read
      // "@Robô de teste 2 (#General, Testes Konkord (robôs))")
      case "DirectMessage":
        title = message.username;
        break;
      case "Group":
        if (message.author?.id === "00000000000000000000000000") {
          title = message.channel?.name;
        } else {
          title = `${message.username} em ${message.channel?.name}`;
        }
        break;
      case "TextChannel":
        title = `${message.username} em #${message.channel?.name} · ${message.channel?.server?.name}`;
        break;
    }

    // Find image if applicable
    const image = message.attachments?.find(
      (x) => x.metadata.type === "Image",
    )?.previewUrl;

    // Find body/icon
    let body, icon;
    if (message.content) {
      body = message.contentPlain;
      icon = message.avatarURL;
    } else if (message.systemMessage) {
      switch (message.systemMessage.type) {
        case "text":
          body = (message.systemMessage as TextSystemMessage).content;
          break;
        case "user_added":
          body = t`${
            (message.systemMessage as UserModeratedSystemMessage).user?.username
          } was added by ${
            (message.systemMessage as UserModeratedSystemMessage).by?.username
          }`;
          icon = (message.systemMessage as UserModeratedSystemMessage).user
            ?.avatarURL;
          break;
        case "user_remove":
          body = t`${
            (message.systemMessage as UserModeratedSystemMessage).user?.username
          } was removed by ${
            (message.systemMessage as UserModeratedSystemMessage).by?.username
          }`;
          icon = (message.systemMessage as UserModeratedSystemMessage).user
            ?.avatarURL;
          break;
        case "user_joined":
          body = t`${
            (message.systemMessage as UserSystemMessage).user?.username
          } joined`;
          icon = (message.systemMessage as UserSystemMessage).user?.avatarURL;
          break;
        case "user_left":
          body = t`${
            (message.systemMessage as UserSystemMessage).user?.username
          } left`;
          icon = (message.systemMessage as UserSystemMessage).user?.avatarURL;
          break;
        case "user_kicked":
          body = t`${
            (message.systemMessage as UserSystemMessage).user?.username
          } was kicked`;
          icon = (message.systemMessage as UserSystemMessage).user?.avatarURL;
          break;
        case "user_banned":
          body = t`${
            (message.systemMessage as UserSystemMessage).user?.username
          } was banned`;
          icon = (message.systemMessage as UserSystemMessage).user?.avatarURL;
          break;
        case "channel_renamed":
          body = t`${
            (message.systemMessage as ChannelRenamedSystemMessage).by?.username
          } renamed the channel`;
          icon = (message.systemMessage as ChannelRenamedSystemMessage).by
            ?.avatarURL;
          break;
        case "channel_description_changed":
          body = t`${
            (message.systemMessage as ChannelEditSystemMessage).by?.username
          } changed the channel description`;
          icon = (message.systemMessage as ChannelEditSystemMessage).by
            ?.avatarURL;
          break;
        case "channel_icon_changed":
          body = t`${
            (message.systemMessage as ChannelEditSystemMessage).by?.username
          } changed the channel icon`;
          icon = (message.systemMessage as ChannelEditSystemMessage).by
            ?.avatarURL;
          break;
        case "channel_ownership_changed":
          body = t`${
            (message.systemMessage as ChannelOwnershipChangeSystemMessage).from
              ?.username
          } made ${
            (message.systemMessage as ChannelOwnershipChangeSystemMessage).to
              ?.username
          } the new group owner`;
          icon = (message.systemMessage as ChannelOwnershipChangeSystemMessage)
            .from?.avatarURL;
          break;
        // Konkord: Stoat's "started a call" came with no text, only
        // the name
        case "call_started":
          body = t`Started a call`;
          icon = (message.systemMessage as CallStartedSystemMessage).by
            ?.avatarURL;
          break;
        case "message_pinned":
          body = t`${
            (message.systemMessage as MessagePinnedSystemMessage).by?.username
          } pinned a message`;
          icon = (message.systemMessage as MessagePinnedSystemMessage).by
            ?.avatarURL;
          break;
        case "message_unpinned":
          body = t`${
            (message.systemMessage as MessagePinnedSystemMessage).by?.username
          } unpinned a message`;
          icon = (message.systemMessage as MessagePinnedSystemMessage).by
            ?.avatarURL;
          break;
      }
    } else if (message.attachments?.length) {
      body = t`Sent ${message.attachments!.length} attachments`;
    }

    // Konkord: the
    // sound plays whether or not desktop notifications are on (it only played
    // with them allowed and granted); its own switch is in Settings → Sounds
    // (a call in a DM or group conversation rings instead,
    // src/interface/IncomingCall.tsx)
    if (
      !(
        message.systemMessage?.type === "call_started" && rings(message.channel)
      )
    )
      sound.playSound("message");

    // Konkord Android app: no web Notification in the WebView, use the native plugin
    // (tag = path, so the tap opens the channel)
    if (hasAndroidNotify()) {
      if (state.settings.desktopNotificationsState === "allowed")
        void androidNotifyShow(
          title!,
          body ?? "",
          message.path,
          "messages",
          icon,
        );
      return;
    }

    // Konkord: Safari on the iPhone has no Notification (only the app added
    // to the Home Screen does): reading it threw on every message
    if (!("Notification" in window)) return;

    // Don't continue if we don't have notification permissions
    if (
      typeof Notification === "undefined" ||
      Notification.permission !== "granted" ||
      state.settings.desktopNotificationsState !== "allowed"
    )
      return;

    const notification = new Notification(title!, {
      icon,
      // @ts-expect-error this does exist on some platforms
      image,
      body,
      timestamp: message.createdAt,
      tag: message.channelId,
      badge: "/assets/web/android-chrome-512x512.png",
      silent: true,
    });

    // Konkord: where it leads, worked out now: the notification may be
    // clicked hours later, with the message no longer kept (see
    // messageTrim.ts), and its path was then "undefined/<id>"
    const path = message.path;
    notification.addEventListener("click", () => {
      window.focus();
      // Konkord: in the desktop app window.focus() doesn't bring back a
      // minimized window or one in the tray; its own "come to the front" does
      bringAppToFront();
      navigate(path);
    });
  }

  // Konkord Android app: tap on a native notification opens the channel
  onCleanup(androidNotifyOnTap((path) => navigate(path)));

  createEffect(() => {
    const c = client();
    c.addListener("messageCreate", onMessage);
    onCleanup(() => c.removeListener("messageCreate", onMessage));
  });

  /**
   * Handle page click to request notifications
   */
  function tryRequest() {
    document.removeEventListener("click", tryRequest);

    initNotifications();
  }

  /**
   * Konkord Android app: the web flow (initNotifications) would mark them
   * "unsupported" (no Notification in the WebView); ask the native plugin
   * instead, once per start, unless the user turned them off; then also with
   * the app closed (Firebase, registered again on every start)
   */
  let androidAsked = false;
  async function androidAsk() {
    if (androidAsked) return;
    androidAsked = true;
    if (state.settings.desktopNotificationsState === "denied") return;
    const granted = await androidNotifyPermission();
    // setValue: the setter ignores changes once the state is "unsupported"
    state.settings.setValue(
      "notifications:desktop",
      granted ? "allowed" : "denied",
    );
    if (granted) void startAndroidPush();
  }

  createEffect(() => {
    if (!client().ready()) return;
    // Konkord: the desktop app, where
    // Windows never asks, has them on from the start, also opened straight
    // into the tray (they waited for a first click on the page); quiet with
    // Do not disturb or a muted channel
    if (window.native && state.settings.desktopNotificationsState !== "allowed")
      state.settings.setValue("notifications:desktop", "allowed");
    if (hasAndroidNotify()) void androidAsk();
    else document.addEventListener("click", tryRequest);
  });

  onCleanup(() => document.removeEventListener("click", tryRequest));

  // Konkord Android app: the mutes and "busy", for the
  // notifications that come with the app closed (Stoat's server sends every
  // conversation's), a moment after they change
  createEffect(() => {
    if (!hasAndroidNotify() || !client().ready()) return;
    const quiet = quietList(
      client().channels.toList(),
      state.notifications,
      client().user?.status?.presence === "Busy",
    );
    const timer = setTimeout(() => void androidNotifyQuiet(quiet), 1000);
    onCleanup(() => clearTimeout(timer));
  });

  return null;
}
