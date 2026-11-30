import { Trans } from "@lingui/solid/macro";
import { Show } from "solid-js";

import { androidPushOk, useNotifications } from "@revolt/client";
import { isAndroidApp } from "@revolt/common/lib/browserSupport";
import { useState } from "@revolt/state";
import { CategoryButton, Checkbox, Column, Symbol } from "@revolt/ui";

import Sounds from "./Sounds";

/**
 * Notifications Page
 */
export default function Notifications(props: { isDesktop: boolean }) {
  const { settings } = useState();

  const { toggleNotificationPermission, togglePushPermission } =
    useNotifications();

  return (
    <Column gap="lg">
      <Column>
        <CategoryButton.Group>
          <Show when={settings.desktopNotificationsState !== "unsupported"}>
            <CategoryButton
              action={
                <Checkbox
                  checked={settings.desktopNotificationsState === "allowed"}
                />
              }
              onClick={() => toggleNotificationPermission(true)}
              icon={<Symbol size={22}>notifications</Symbol>}
              description={
                // Konkord Android app: with the app closed once Firebase
                // answered (androidPush.ts), else only while it is alive
                isAndroidApp() ? (
                  androidPushOk() ? (
                    <Trans>
                      Receive notifications on this phone, even with the app
                      closed.
                    </Trans>
                  ) : (
                    <Trans>
                      Receive notifications on this phone while the app is open
                      or in the background.
                    </Trans>
                  )
                ) : props.isDesktop ? (
                  <Trans>
                    Receive notifications while the app is open and in the
                    background.
                  </Trans>
                ) : (
                  <Trans>Receive notifications while the tab is open.</Trans>
                )
              }
            >
              <Trans>Enable Desktop Notifications</Trans>
            </CategoryButton>
          </Show>
          {/* Konkord: not in the Android app: its WebView has no Push API
              (always "Failed to enable push notifications"); the app's own
              notifications are the row above */}
          <Show when={!props.isDesktop && !isAndroidApp()}>
            <CategoryButton
              action={
                <Checkbox
                  checked={settings.pushNotificationsState === "allowed"}
                />
              }
              onClick={() => togglePushPermission(true)}
              icon={<Symbol size={22}>mark_unread_chat_alt</Symbol>}
              description={
                <Trans>
                  Receive push notifications while the app is closed.
                </Trans>
              }
            >
              <Trans>Enable Push Notifications</Trans>
            </CategoryButton>
          </Show>
        </CategoryButton.Group>
      </Column>
      <Sounds />
    </Column>
  );
}
