import { Trans } from "@lingui/solid/macro";
import { Server } from "@stoat/lib";

import { useClient, useClientLifecycle } from "@revolt/client";
import { useInstance } from "@revolt/instance";
import { useUser } from "@revolt/markdown/users";
import { useModals } from "@revolt/modal";
import { ColouredText, Column, Symbol } from "@revolt/ui";

import { SettingsConfiguration } from ".";
import { AccountCard, BackCard } from "./user/_AccountCard";
import { AboutKonkordh } from "./user/AboutKonkordh";
import { MyAccount } from "./user/Account";
import AdvancedSettings from "./user/Advanced";
import { AppearanceMenu } from "./user/appearance";
import { MyBots, ViewBot } from "./user/bots";
import { Cosmetics } from "./user/Cosmetics";
import { Feedback } from "./user/Feedback";
import { InternetLive } from "./user/InternetLive";
import { KONKORDH_GROUP, useOpenKonkordhChannel } from "./user/konkordhGroup";
import { LanguageSettings } from "./user/Language";
import Native from "./user/Native";
import Notifications from "./user/notifications/Notifications";
import { EditProfile } from "./user/profile";
import { Sessions } from "./user/Sessions";
import { EditSubscription } from "./user/subscriptions";
import { Vip } from "./user/Vip";
import { VoiceSettings } from "./user/voice/VoiceSettings";

const Config: SettingsConfiguration<{ server: Server }> = {
  /**
   * Page titles
   * @param key
   */
  title(ctx, key) {
    if (key.startsWith("bots/")) {
      const user = useUser(key.substring(5));
      return user()!.username;
    }

    return ctx.entries
      .flatMap((category) => category.entries)
      .find((entry) => entry.id === key)?.title as string;
  },

  /**
   * Render the current client settings page
   */
  // we take care of the reactivity ourselves
  /* eslint-disable solid/reactivity */
  /* eslint-disable solid/components-return-once */
  render(props) {
    const id = props.page();
    const client = useClient();

    if (id?.startsWith("bots/")) {
      const bot = client().bots.get(id.substring("bots/".length))!;
      return <ViewBot bot={bot!} />;
    }

    switch (id) {
      case "account":
        return <MyAccount onClose={props.onClose} />;
      case "appearance":
        return <AppearanceMenu />;
      case "advanced":
        return <AdvancedSettings />;
      case "profile":
        return <EditProfile />;
      case "sessions":
        return <Sessions />;
      case "bots":
        return <MyBots />;
      case "language":
        return <LanguageSettings />;
      case "feedback":
        return <Feedback />;
      case "vip":
        return <Vip />;
      case "cosmetics":
        return <Cosmetics />;
      case "subscribe":
        return <EditSubscription />;
      case "native":
        return <Native />;
      case "voice":
        return <VoiceSettings />;
      case "internet":
        return <InternetLive />;
      case "notifications":
        return <Notifications isDesktop={!!window.native} />;
      default:
        return null;
    }
  },
  /* eslint-enable solid/reactivity */
  /* eslint-enable solid/components-return-once */

  /**
   * Generate list of categories / entries for client settings
   * @returns List
   */
  list(_, onClose) {
    const { pop } = useModals();
    const { logout } = useClientLifecycle();
    const { limits, config } = useInstance();
    const openKonkordhChannel = useOpenKonkordhChannel();

    return {
      context: null!,
      prepend: (
        <Column gap="s">
          <BackCard onClose={onClose} />
          <AccountCard />
          <div />
        </Column>
      ),
      // Konkord: our versions, pages and the Stoat account's, in one card
      append: (
        <AboutKonkordh stoatLinks={config.features.legal_links || undefined} />
      ),
      entries: [
        {
          title: <Trans>User Settings</Trans>,
          entries: [
            {
              id: "account",
              icon: <></>,
              title: <></>,
              hidden: true,
            },
            {
              id: "profile",
              icon: <Symbol size={20}>account_circle</Symbol>,
              title: <Trans>Profile</Trans>,
            },
            {
              id: "sessions",
              icon: <Symbol size={20}>verified_user</Symbol>,
              title: <Trans>Sessions</Trans>,
            },
            // Konkord: profile customizations (decoration, nameplate, ...); above
            // Apoiador, as the two shortcuts in the conversations list (one order
            // there, the other here)
            {
              id: "cosmetics",
              icon: <Symbol size={20}>auto_awesome</Symbol>,
              title: <Trans>Customization</Trans>,
            },
            // Konkord: Apoiador, once VIP (the page id stays)
            {
              id: "vip",
              icon: (
                <Symbol size={20} fill color="#f5c542">
                  star
                </Symbol>
              ),
              title: "Apoiador",
            },
          ],
        },
        {
          // Konkord: the app is Konkord, bots and feedback belong to the platform
          title: <Trans>Platform</Trans>,
          entries: [
            {
              id: "bots",
              icon: <Symbol size={20}>smart_toy</Symbol>,
              title: <Trans>My Bots</Trans>,
            },
            {
              id: "feedback",
              icon: <Symbol size={20}>rate_review</Symbol>,
              title: <Trans>Feedback</Trans>,
            },
          ],
        },
        {
          title: <Trans>Subscriptions</Trans>,
          hidden: import.meta.env.PROD,
          entries: [
            {
              id: "subscribe",
              icon: <Symbol size={20}>workspace_premium</Symbol>,
              title: "[premium]",
            },
          ],
        },
        {
          title: <Trans>Client Settings</Trans>,
          entries: [
            // {
            //   id: "audio",
            //   icon: <Symbol size={20}>speaker</Symbol>,
            //   title: t("app.settings.pages.audio.title"),
            //   hidden:
            //     !getController("state").experiments.isEnabled("voice_chat"),
            // },
            {
              id: "voice",
              icon: <Symbol size={20}>mic</Symbol>,
              title: limits().video ? (
                <Trans>Voice & Video</Trans>
              ) : (
                <Trans>Voice</Trans>
              ),
            },
            // Konkord: how a stream works, and a test of this internet
            {
              id: "internet",
              icon: <Symbol size={20}>network_check</Symbol>,
              title: "Internet e lives",
              hidden: !limits().video,
            },
            {
              id: "appearance",
              icon: <Symbol size={20}>palette</Symbol>,
              title: <Trans>Appearance</Trans>,
            },
            // {
            //   id: "accessibility",
            //   icon: <Symbol size={20}>accessibility</Symbol>,
            //   title: t("app.settings.pages.accessibility.title"),
            // },
            // {
            //   id: "plugins",
            //   icon: <Symbol size={20}>extension</Symbol>,
            //   title: t("app.settings.pages.plugins.title"),
            //   hidden: !getController("state").experiments.isEnabled("plugins"),
            // },
            {
              id: "notifications",
              icon: <Symbol size={20}>notifications</Symbol>,
              title: <Trans>Notifications</Trans>,
            },
            // {
            //   id: "keybinds",
            //   icon: <Symbol size={20}>keyboard</Symbol>,
            //   title: t("app.settings.pages.keybinds.title"),
            // },
            {
              id: "language",
              icon: <Symbol size={20}>language</Symbol>,
              title: <Trans>Language</Trans>,
            },
            // {
            //   id: "sync",
            //   icon: <Symbol size={20}>sync</Symbol>,
            //   title: t("app.settings.pages.sync.title"),
            // },
            {
              id: "native",
              hidden: !window.native,
              icon: <Symbol size={20}>desktop_windows</Symbol>,
              title: <Trans>Desktop</Trans>,
            },
            // {
            //   id: "experiments",
            //   icon: <Symbol size={20}>science</Symbol>,
            //   title: <Trans>Experiments</Trans>,
            // },
          ],
        },
        {
          entries: [
            {
              // Konkord: our news are in the Konkordh group's #novidades
              // (Stoat's changelog is about Stoat's app)
              onClick: () => openKonkordhChannel(KONKORDH_GROUP.news),
              icon: <Symbol size={20}>campaign</Symbol>,
              title: <Trans>What's New</Trans>,
            },
            {
              // Konkord: our own source (AGPL-3.0, it says it comes from
              // Stoat's), not Stoat's organisation (it opened github.com/stoatchat)
              href: "https://github.com/konkordh/konkordh-app",
              icon: <Symbol size={20}>memory</Symbol>,
              title: <Trans>Source Code</Trans>,
            },
            {
              id: "advanced",
              icon: <Symbol size={20}>science</Symbol>,
              title: <Trans>Advanced</Trans>,
            },
            {
              id: "logout",
              icon: (
                <Symbol size={20} color="var(--md-sys-color-error)">
                  logout
                </Symbol>
              ),
              title: (
                <ColouredText colour="var(--md-sys-color-error)">
                  <Trans>Log Out</Trans>
                </ColouredText>
              ),
              onClick() {
                pop();
                logout();
              },
            },
          ],
        },
      ],
    };
  },
};

export default Config;
