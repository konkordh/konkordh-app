/**
 * Configure contexts and render App
 */
import "./sentry";

import { desktopLog, pageLoadKind } from "@revolt/common/lib/desktopLog";

import { JSX, createEffect, on, onMount } from "solid-js";
import { render } from "solid-js/web";

import { attachDevtoolsOverlay } from "@solid-devtools/overlay";
import { Navigate, Route, Router, useParams } from "@solidjs/router";
import { PublicBot, PublicChannelInvite } from "@stoat/lib";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import "mdui/mdui.css";

// Konkord: only the outlined icons are used (the whole package preloaded all
// three styles, 12 MB), and only those the app shows (src/fonts/icons.css)
import "./fonts/icons.css";

import { Titlebar } from "@revolt/app/interface/desktop/Titlebar";
import FlowCheck from "@revolt/auth/src/flows/FlowCheck";
import FlowConfirmReset from "@revolt/auth/src/flows/FlowConfirmReset";
import FlowCreate from "@revolt/auth/src/flows/FlowCreate";
import FlowDeleteAccount from "@revolt/auth/src/flows/FlowDelete";
import FlowLogin from "@revolt/auth/src/flows/FlowLogin";
import FlowResend from "@revolt/auth/src/flows/FlowResend";
import FlowReset from "@revolt/auth/src/flows/FlowReset";
import FlowVerify from "@revolt/auth/src/flows/FlowVerify";
import { ClientContext, SoundContext, useClient } from "@revolt/client";
import { CONFIGURATION, DeviceContext } from "@revolt/common";
import { I18nProvider } from "@revolt/i18n";
import { InstanceContext } from "@revolt/instance";
import { KeybindContext } from "@revolt/keybinds";
import { ModalContext, ModalRenderer, useModals } from "@revolt/modal";
import { VoiceContext } from "@revolt/rtc";
import { StateContext, SyncWorker, useState } from "@revolt/state";
import {
  FloatingManager,
  LoadTheme,
  NativeTitles,
  SnackbarController,
  SnackbarProvider,
  setLoadingScreenBar,
} from "@revolt/ui";

/* @refresh reload */
import "@revolt/ui/styles";

import { AndroidNag } from "./AndroidNag";
import AuthPage from "./Auth";
import Interface from "./Interface";
import { WebKitNotice } from "./WebKitNotice";
import "./index.css";
import { DevelopmentPage } from "./interface/Development";
import { Discover } from "./interface/Discover";
import { Friends } from "./interface/Friends";
import { HomePage } from "./interface/Home";
import { ServerHome } from "./interface/ServerHome";
import { ChannelPage } from "./interface/channels/ChannelPage";
import "./serviceWorkerInterface";

import { installAndroidBackButton } from "@revolt/common/lib/androidBack";
import { installAndroidSave } from "@revolt/common/lib/share";
import { installStoatPatience } from "@revolt/common/lib/stoatPatience";
import { installErrorReports, reportLevel } from "@revolt/rtc/errorReports";
import { installGraphicsReports } from "@revolt/rtc/graphicsReport";
import { konkordVoice } from "@revolt/rtc/konkordVoice";
import { gpuName } from "@revolt/rtc/streamCrash";

// Konkord: Stoat's "too fast" answer waited out (moderators acting in a row),
// see common/lib/stoatPatience.ts; before the reports, so they see only what
// still failed
installStoatPatience();
// Konkord: back button of the Android app, see common/lib/androidBack.ts
installAndroidBackButton();
// Konkord: "save" links of the Android app (a picture into the gallery)
installAndroidSave();
// Konkord: reports of what breaks, see rtc/errorReports.ts
installErrorReports((report) => konkordVoice.reportError(report));
// Konkord: what the app runs on (graphics card, screens, processor)
installGraphicsReports({
  send: (report) => konkordVoice.reportError(report),
  canSend: () => konkordVoice.canReport(),
  full: () => reportLevel() === "full",
  gpu: gpuName,
  native: (window as { native?: object }).native,
  browser: window,
});

attachDevtoolsOverlay();

/**
 * Redirect PWA start to the last active path
 */
function PWARedirect() {
  const state = useState();
  return <Navigate href={state.layout.getLastActivePath()} />;
}

/**
 * Open settings and redirect to last active path
 */
function SettingsRedirect() {
  const { openModal } = useModals();

  onMount(() => openModal({ type: "settings", config: "user" }));
  return <PWARedirect />;
}

/**
 * Open invite and redirect to last active path
 */
function InviteRedirect() {
  const params = useParams();
  const client = useClient();
  const { openModal, showError } = useModals();

  onMount(() => {
    if (params.code) {
      client()
        // TODO: add a helper to stoat.js for this
        .api.get(`/invites/${params.code as ""}`)
        .then((invite) => PublicChannelInvite.from(client(), invite))
        .then((invite) => {
          // Konkord: the invite's page opened (counted for its maker)
          konkordVoice.inviteNote("opened", { code: params.code! });
          openModal({ type: "invite", invite });
        })
        .catch(showError);
    }
  });

  return <PWARedirect />;
}

/**
 * Konkord: /convite, the short link for friends, opens our server's invite
 * (signed out, it waits through signing up or in)
 */
function KonkordInvite() {
  const code = CONFIGURATION.KONKORD_INVITE;
  return <Navigate href={code ? `/invite/${code}` : "/"} />;
}

/**
 * Open bot invite and redirect to last active path
 */
function BotRedirect() {
  const params = useParams();
  const client = useClient();
  const { openModal, showError } = useModals();

  onMount(() => {
    if (params.code) {
      client()
        // TODO: add a helper to stoat.js for this
        .api.get(`/bots/${params.code as ""}/invite`)
        .then((invite) => new PublicBot(client(), invite))
        .then((invite) => openModal({ type: "add_bot", invite }))
        .catch(showError);
    }
  });

  return <PWARedirect />;
}

/**
 * Drop cached queries whenever the active client is replaced, so they no longer
 * hold into old data.
 */
function QueryCacheReset(props: { client: QueryClient }) {
  const client = useClient();
  createEffect(on(client, () => props.client.clear(), { defer: true }));
  return null;
}

function MountContext(props: { children?: JSX.Element }) {
  const client = new QueryClient();

  return (
    <StateContext>
      <KeybindContext>
        <ModalContext>
          <ClientContext preLoad={<LoadTheme />}>
            <SoundContext>
              {/* Konkord: around the voice context too, the call's floating
                  window is rendered there and its tiles fetch profiles */}
              <QueryClientProvider client={client}>
                <QueryCacheReset client={client} />
                <VoiceContext>
                  {props.children}
                  <ModalRenderer />
                  <FloatingManager />
                  <NativeTitles />
                  <AndroidNag />
                  <WebKitNotice />
                </VoiceContext>
              </QueryClientProvider>
            </SoundContext>
            <SyncWorker />
          </ClientContext>
        </ModalContext>
      </KeybindContext>
    </StateContext>
  );
}

const routes = () => (
  <Route component={MountContext}>
    <Route path="/login" component={AuthPage as never}>
      <Route path="/delete/:token" component={FlowDeleteAccount} />
      <Route path="/check" component={FlowCheck} />
      <Route path="/create" component={FlowCreate} />
      <Route path="/create/:code" component={FlowCreate} />
      <Route path="/auth" component={FlowLogin} />
      <Route path="/resend" component={FlowResend} />
      <Route path="/reset" component={FlowReset} />
      <Route path="/verify/:token" component={FlowVerify} />
      <Route path="/reset/:token" component={FlowConfirmReset} />
      <Route path="/*" component={FlowLogin} />
    </Route>
    <Route path="/" component={Interface as never}>
      <Route path="/pwa" component={PWARedirect} />
      <Route path="/dev" component={DevelopmentPage} />
      <Route path="/discover/*" component={Discover} />
      <Route path="/settings" component={SettingsRedirect} />
      <Route path="/invite/:code" component={InviteRedirect} />
      <Route path="/convite" component={KonkordInvite} />
      <Route path="/bot/:code" component={BotRedirect} />
      <Route path="/friends" component={Friends} />
      <Route path="/server/:server/*">
        <Route path="/channel/:channel/*" component={ChannelPage} />
        <Route path="/*" component={ServerHome} />
      </Route>
      <Route path="/channel/:channel/*" component={ChannelPage} />
      <Route path="/*" component={HomePage} />
    </Route>
  </Route>
);

const snackbarCtrl = new SnackbarController();

// Konkord: when the page loaded and how (a reload nobody asked for shows here)
desktopLog(
  `page loaded (${pageLoadKind()}, ${document.hidden ? "hidden" : "on screen"})`,
);

/**
 * Move into top window if the client was loaded inside itself
 */
function escapeSelfEmbed() {
  if (window.self === window.top) return false;

  try {
    // reading a cross-origin parent's location throws, leave those embeds be
    if (window.top!.location.origin !== window.location.origin) return false;
  } catch {
    return false;
  }

  window.top!.location.href = window.location.href;
  return true;
}

// Konkord: the desktop title bar on the screens before the app is up
setLoadingScreenBar(() => <Titlebar />);

if (!escapeSelfEmbed())
  render(
    () => (
      <DeviceContext>
        <I18nProvider>
          <SnackbarProvider controller={snackbarCtrl}>
            <Router>
              <Route path="/i/:host" component={InstanceContext}>
                {routes()}
              </Route>
              <Route path="/" component={InstanceContext}>
                {routes()}
              </Route>
            </Router>
            {/* <ReportBug /> */}
          </SnackbarProvider>
        </I18nProvider>
      </DeviceContext>
    ),
    document.getElementById("root") as HTMLElement,
  );
