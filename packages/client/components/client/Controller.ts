import { t } from "@lingui/core/macro";
import { useNavigate } from "@solidjs/router";
import { detect } from "detect-browser";
import { Accessor, Setter, createMemo, createSignal } from "solid-js";

import { API, Client, ConnectionState, ProtocolV1 } from "@stoat/lib";

import { useError } from "@revolt/i18n";
import { ModalControllerExtended } from "@revolt/modal";
import type { State as ApplicationState } from "@revolt/state";
import type { Session } from "@revolt/state/stores/Auth";
import { useSnackbar } from "@revolt/ui";

import { isAndroidApp } from "@revolt/common/lib/browserSupport";
import { relayActive } from "@revolt/common/lib/stoatRelay";
import { konkordVoice } from "@revolt/rtc/konkordVoice";

import Instance from "../instance/Instance";
import { killServiceWorkerSubscription } from "./NotificationsController";
import { keepFriendPresence } from "./friendPresence";
import { keepReadMarks } from "./readMarks";
import { OFFLINE_RETRY_SECONDS, reconnectDelay } from "./reconnectDelay";
import { sessionName } from "./sessionName";
import { keepTyping } from "./typingKeepAlive";

export enum State {
  Ready = "Ready",
  LoggingIn = "Logging In",
  Onboarding = "Onboarding",
  Error = "Error",
  Dispose = "Dispose",
  Connecting = "Connecting",
  Connected = "Connected",
  Disconnected = "Disconnected",
  Reconnecting = "Reconnecting",
  Offline = "Offline",
}

export enum TransitionType {
  LoginUncached = "uncached login",
  LoginCached = "cached login",
  SocketConnected = "socket connected",
  DeviceOffline = "device offline",
  DeviceOnline = "device online",
  PermanentFailure = "permanent failure",
  TemporaryFailure = "temporary failure",
  UserCreated = "user created",
  NoUser = "no user",
  Cancel = "cancel",
  Dispose = "dispose",
  DisposeOnly = "dispose only",
  Dismiss = "dismiss",
  Ready = "ready",
  Retry = "retry",
  Logout = "logout",
}

export type Transition =
  | {
      type: TransitionType.LoginUncached | TransitionType.LoginCached;
      session: Session;
      noOnboard?: boolean;
    }
  | {
      type: TransitionType.PermanentFailure;
      error: unknown;
    }
  | {
      type:
        | TransitionType.NoUser
        | TransitionType.UserCreated
        | TransitionType.TemporaryFailure
        | TransitionType.SocketConnected
        | TransitionType.DeviceOffline
        | TransitionType.DeviceOnline
        | TransitionType.Cancel
        | TransitionType.Dismiss
        | TransitionType.Ready
        | TransitionType.Retry
        | TransitionType.Dispose
        | TransitionType.DisposeOnly
        | TransitionType.Logout;
    };

/**
 * Drop browser-held references into the old UI.
 */
function clearDocumentSelection() {
  try {
    document.getSelection()?.removeAllRanges();
    (document.activeElement as HTMLElement | null)?.blur?.();
  } catch {
    // no-op
  }
}

type PolicyAttentionRequired = [
  ProtocolV1["types"]["policyChange"][],
  () => Promise<void>,
];

class Lifecycle {
  #controller: ClientController;

  readonly state: Accessor<State>;
  #setStateSetter: Setter<State>;

  readonly loadedOnce: Accessor<boolean>;
  #setLoadedOnce: Setter<boolean>;

  readonly policyAttentionRequired: Accessor<
    undefined | PolicyAttentionRequired
  >;
  #policyAttentionRequired: Setter<undefined | PolicyAttentionRequired>;

  private client: Client;

  #connectionFailures = 0;
  #permanentError: unknown | undefined;
  #retryTimeout: number | undefined;
  #nav;

  /**
   * Konkord: failed tries in a row and when the next one is, for the loading
   * screen (a photo of it then says where the app stopped)
   */
  readonly failures: Accessor<number>;
  #setFailures: Setter<number>;
  readonly retryAt: Accessor<number | undefined>;
  #setRetryAt: Setter<number | undefined>;

  constructor(controller: ClientController) {
    this.#controller = controller;
    this.#nav = useNavigate();

    const [failures, setFailures] = createSignal(0);
    this.failures = failures;
    this.#setFailures = setFailures;
    const [retryAt, setRetryAt] = createSignal<number | undefined>();
    this.retryAt = retryAt;
    this.#setRetryAt = setRetryAt;

    // Konkord: nothing ever left the Offline state (no one sent DeviceOnline):
    // a failure while Windows said "no internet" left the app on
    // "Connecting…" for good
    try {
      window.addEventListener("online", () => {
        if (this.state() === State.Offline)
          this.transition({ type: TransitionType.DeviceOnline });
      });
    } catch {
      // no window (tests)
    }

    const [state, setState] = createSignal(State.Ready);
    this.state = state;
    this.#setStateSetter = setState;

    const [loadedOnce, setLoadedOnce] = createSignal(false);
    this.loadedOnce = loadedOnce;
    this.#setLoadedOnce = setLoadedOnce;

    const [policyAttentionRequired, setPolicyAttentionRequired] = createSignal<
      undefined | PolicyAttentionRequired
    >(undefined);

    this.policyAttentionRequired = policyAttentionRequired;
    this.#policyAttentionRequired = setPolicyAttentionRequired;

    this.client = null!;
    this.reset();
  }

  private reset() {
    this.client = this.#controller.instance.newClient();

    this.client.options.channelIsMuted = (ch) =>
      this.#controller.state.notifications.isMuted(ch);

    this.client.options.channelExclusiveMuted = (ch) =>
      this.#controller.state.notifications.isChannelMuted(ch);

    this.client.events.on("state", this.onState);
    this.client.on("ready", this.onReady);
    this.client.on("policyChanges", this.onPolicyChanges);
    // Konkord: what you send, or read on another device, is read here
    keepReadMarks(this.client);
    // Konkord: a user added with the app open shows online when they are
    keepFriendPresence(this.client);
    // Konkord: someone typing for long stays on "is typing"
    keepTyping(this.client);
    this.#setLoadedOnce(false);
  }

  #enter(nextState: State, noOnboard = false) {
    if (import.meta.env.DEV) {
      console.info("[lifecycle] entering state", nextState);
    }

    this.#setStateSetter(nextState);

    // Clean up retry timer
    if (this.#retryTimeout) {
      clearTimeout(this.#retryTimeout);
      this.#retryTimeout = undefined;
    }
    this.#setRetryAt(undefined);

    switch (nextState) {
      case State.LoggingIn:
        this.#controller.initUserState();
        return (async () => {
          try {
            //Wait for client to configure, then connect
            await this.client.initConfig();
            // Konkord: with the relay pass (the account exists: a saved session)
            if (noOnboard) return this.#connectWithRelayPass();
            const { onboarding } = await this.client.api.get("/onboard/hello");
            if (onboarding) this.transition({ type: TransitionType.NoUser });
            else this.#connectWithRelayPass();
          } catch (e) {
            //TODO Once we fix HTTP errors not being JSON, make sure this catches JSON 401 errors
            if (typeof e === "string" && e.includes("401")) {
              //Try to connect anyways (will likely fail; but show more accurate error)
              return this.client.connect();
            }
            this.showError(e);
          }
        })();
      case State.Connecting:
        this.#controller.initUserState();
        this.#connectWithRelayPass();
        break;
      case State.Reconnecting:
        this.client.connect();
        break;
      case State.Connected:
        this.#controller.state.auth.markValid();
        this.#setLoadedOnce(true);
        this.#connectionFailures = 0;
        this.#setFailures(0);
        break;
      case State.Dispose:
        // Konkord: signing out and back in starts counting failures again
        this.#connectionFailures = 0;
        this.#setFailures(0);
        clearDocumentSelection();
        setTimeout(clearDocumentSelection);
        this.reset();
        if (this.#controller.state.auth.getSession()) {
          this.#controller._login();
        } else {
          this.transition({ type: TransitionType.Ready });
        }
        break;
      case State.Disconnected:
        this.#connectionFailures++;
        this.#setFailures(this.#connectionFailures);

        if (!navigator.onLine) {
          this.transition({
            type: TransitionType.DeviceOffline,
          });
        } else {
          // Konkord: at most ~30 s apart (see reconnectDelay)
          this.#retryIn(reconnectDelay(this.#connectionFailures));
        }
        break;
      case State.Offline:
        // Konkord: the browser can believe Windows' "no internet" while it
        // works: try anyway now and then (the "online" event also comes back),
        // soon after the first drops like any other, then every 30 s
        this.#retryIn(
          Math.min(
            reconnectDelay(this.#connectionFailures),
            OFFLINE_RETRY_SECONDS,
          ),
        );
        break;
      case State.Error:
        this.#nav("/login");
    }
  }

  /**
   * Konkord: try connecting again after this many seconds
   */
  #retryIn(seconds: number) {
    console.info("Will try to reconnect in", seconds.toFixed(2), "seconds!");
    this.#setRetryAt(Date.now() + seconds * 1e3);
    this.#retryTimeout = setTimeout(() => {
      this.#retryTimeout = undefined;
      this.transition({
        type: TransitionType.Retry,
      });
    }, seconds * 1e3) as never;
  }

  /**
   * Konkord: why the live connection last closed, in a few words ("socket",
   * "revolt:InvalidSession", "protocol"), for the loading screen's report
   */
  lastErrorText() {
    try {
      const error = this.client?.events.lastError;
      if (!error) return undefined;
      if (error.type === "revolt") return `revolt:${error.data.type}`;
      return error.type;
    } catch {
      return undefined;
    }
  }

  private dispose(logout = false) {
    if (logout) this.client.logout();

    this.client.dispose();
    this.#enter(State.Dispose);
  }

  transition(transition: Transition) {
    console.debug("Received transition", transition.type);

    switch (transition.type) {
      case TransitionType.DisposeOnly:
        if (this.#retryTimeout) {
          clearTimeout(this.#retryTimeout);
          this.#retryTimeout = undefined;
        }
        this.client.dispose();
        return;
      case TransitionType.Dispose:
        this.#enter(State.Dispose);
        return;
      case TransitionType.Logout:
        this.dispose(true);
        return;
      case TransitionType.PermanentFailure:
        this.#permanentError = transition.error;
        this.#enter(State.Error);
        return;
    }

    const currentState = this.state();
    switch (currentState) {
      case State.Dispose:
        if (transition.type === TransitionType.Ready) {
          this.#enter(State.Ready);
        }
      // eslint-disable-next-line no-fallthrough
      case State.Ready:
        switch (transition.type) {
          case TransitionType.LoginUncached:
            this.client.useExistingSession({
              ...transition.session,
              user_id: transition.session.userId,
            });
            this.#enter(State.LoggingIn, transition.noOnboard);
            break;
          case TransitionType.LoginCached:
            this.client.useExistingSession({
              ...transition.session,
              user_id: transition.session.userId,
            });
            this.#enter(State.Connecting);
        }
        break;
      case State.LoggingIn:
        switch (transition.type) {
          case TransitionType.SocketConnected:
            return this.#connectedOnceLoaded(currentState);
          case TransitionType.NoUser:
            this.#enter(State.Onboarding);
            break;
        }
        break;
      case State.Onboarding:
        if (transition.type === TransitionType.UserCreated) {
          this.#enter(State.Connecting);
        } else if (transition.type === TransitionType.Cancel) {
          this.dispose();
        }
        break;
      case State.Error:
        if (transition.type === TransitionType.Dismiss) this.dispose();
        break;
      case State.Connecting:
        switch (transition.type) {
          case TransitionType.SocketConnected:
            return this.#connectedOnceLoaded(currentState);
          case TransitionType.TemporaryFailure:
            this.#enter(State.Disconnected);
            break;
        }
        break;
      case State.Connected:
        switch (transition.type) {
          case TransitionType.TemporaryFailure:
            this.#enter(State.Disconnected);
            break;
        }
        break;
      case State.Disconnected:
        switch (transition.type) {
          case TransitionType.DeviceOffline:
            this.#enter(State.Offline);
            break;
          case TransitionType.Retry:
            this.#enter(State.Reconnecting);
            break;
        }
        break;
      case State.Reconnecting:
        switch (transition.type) {
          case TransitionType.SocketConnected:
            // Konkord: also after the account's data (an app opening with
            // no connection gets here on its first tries)
            return this.#connectedOnceLoaded(currentState);
          case TransitionType.TemporaryFailure:
            this.#enter(State.Disconnected);
            break;
        }
        break;
      case State.Offline:
        switch (transition.type) {
          case TransitionType.DeviceOnline:
            this.#enter(State.Reconnecting);
            break;
          case TransitionType.Retry:
            this.#enter(State.Reconnecting);
            break;
        }
        break;
    }

    if (currentState === this.state()) {
      console.error(
        "An unhandled transition occurred!",
        transition,
        "was received on",
        currentState,
      );
    }
  }

  /**
   * The socket connected: the app counts as connected once the account's
   * saved data is loaded.
   * Konkord: and only if nothing happened meanwhile. The connection dropping
   * before the data was in left the app "connected" on a dead socket, with
   * the retry it had armed cancelled (reachable now that an app opening
   * with its saved session retries instead of showing an error).
   */
  #connectedOnceLoaded(from: State) {
    return this.#controller
      .afterState()
      .then(() => {
        if (this.state() === from) this.#enter(State.Connected);
      })
      .catch(() => {});
  }

  /**
   * Konkord: through our server, the pictures need the relay pass
   * (stoatRelay.ts): asked on each opening once the account exists (not
   * while signing up: Stoat refuses a session without an account, and our
   * server would then refuse it for a minute), before connecting; a slow
   * answer waits a little at most
   */
  #connectWithRelayPass() {
    const [header, token] = this.client.authenticationHeader;
    if (!relayActive() || header !== "X-Session-Token" || !token) {
      this.client.connect();
      return;
    }
    // (signed out meanwhile: a new client without a session, left alone)
    const client = this.client;
    let connected = false;
    const connect = () => {
      if (connected) return;
      connected = true;
      const state = this.state();
      if (
        client === this.client &&
        (state === State.LoggingIn || state === State.Connecting)
      )
        client.connect();
    };
    setTimeout(connect, 3000);
    void konkordVoice.keepRelayPass(token, true).finally(connect);
  }

  private onReady = () => {
    this.transition({
      type: TransitionType.SocketConnected,
    });
    this.#nameSession();
  };

  /**
   * Konkord: logins made before carry Stoat's name ("Stoat for Web (chrome on
   * Windows 10)", even our desktop app): renamed once per device, so
   * Settings → Sessions tells them apart
   */
  #nameSession() {
    const session = this.#controller.state.auth.getSession();
    if (!session?._id) return;
    // (a list: with several accounts on the device, each change of account
    // renamed the session again, over a name the person may have given it)
    const done = "konkord.sessionNamed";
    let named: string[];
    try {
      named = (localStorage.getItem(done) ?? "").split(",").filter(Boolean);
      if (named.includes(session._id)) return;
    } catch {
      return;
    }
    const friendly_name = sessionName(
      detect() as { name: string; os?: string | null } | null,
      !!(window as { native?: unknown }).native,
      navigator.maxTouchPoints,
      isAndroidApp(),
    );
    // the logged-in connection (the controller's own is for logging in),
    // called as its method (a detached patch loses its connection)
    const api = this.client.api as unknown as {
      patch(path: string, body: object): Promise<unknown>;
    };
    void api
      .patch(`/auth/session/${session._id}`, { friendly_name })
      .then(() => {
        try {
          localStorage.setItem(
            done,
            [...named, session._id].slice(-20).join(","),
          );
        } catch {
          // tried again next time
        }
      })
      .catch(() => {});
  }

  private onPolicyChanges = (
    changes: ProtocolV1["types"]["policyChange"][],
    ack: () => Promise<void>,
  ) =>
    this.#policyAttentionRequired([
      changes,
      () => ack().then(() => this.#policyAttentionRequired(undefined)),
    ]);

  private onState = (state: ConnectionState) => {
    if (state === ConnectionState.Disconnected) {
      //Stoat error
      if (this.client.events.lastError?.type === "revolt")
        return this.showError(this.client.events.lastError.data);

      //Disconnect during early init
      // Konkord: only while signing in or changing accounts. An app opening
      // with its saved session keeps trying by itself (the PC's internet
      // still coming up, a short drop): the loading screen says where it is
      if (!this.loadedOnce() && this.state() === State.LoggingIn)
        return this.showError({ type: "SocketError" });

      //Temporary disconnect
      this.transition({ type: TransitionType.TemporaryFailure });
    }
  };

  /**
   * Get the permanent error
   */
  get permanentError() {
    return this.#permanentError;
  }

  /** Redirect to client error page */
  showError(e: unknown) {
    this.transition({
      type: TransitionType.PermanentFailure,
      error: e,
    });
  }
}

/**
 * Controls lifecycle of clients
 */
export default class ClientController {
  /**
   * API Client
   */
  readonly api: API.API;

  /**
   * Lifecycle
   */
  readonly lifecycle: Lifecycle;

  /**
   * Reference to application state
   */
  readonly state: ApplicationState;

  isLoggedIn: Accessor<boolean>;
  #setReady: Setter<boolean>;
  #waitState?: Promise<void>;
  #swapping = false;

  /** Stoat instance the client belongs to. Also accessible via `useInstance()` */
  readonly instance: Instance;

  /**
   * Construct new client controller
   */
  constructor(
    state: ApplicationState,
    instance: Instance,
    setReady: Setter<boolean>,
  ) {
    this.state = state;
    this.instance = instance;
    this.#setReady = setReady;
    this.api = new API.API({
      baseURL: instance.apiUrl,
    });

    this.lifecycle = new Lifecycle(this);

    //A memo to prevent isLoggedIn from bouncing when reconnecting
    this.isLoggedIn = createMemo(() =>
      [
        State.Connecting,
        State.Connected,
        State.Disconnected,
        State.Offline,
        State.Reconnecting,
      ].includes(this.lifecycle.state()),
    );

    if (this.state.auth.globalError) {
      this.lifecycle.showError(this.state.auth.globalError);
      this.#setReady(true);
    }

    if (location.hash.startsWith("#uid=")) {
      //User switch request
      const error = useError();
      try {
        this.state.auth.swapSession(location.hash.slice(5));
      } catch (e) {
        useSnackbar().show({
          message: error(e),
          placement: "bottom",
          closeable: true,
          autoCloseDelay: 30000,
        });
        this.state.auth.holdSession();
      }
      location.hash = "";
    }

    this._login(true);
  }

  isError = () => this.lifecycle.state() === State.Error;

  /** Session login */
  _login(cached = false) {
    const session = this.state.auth.getSession();
    if (!session) return this.initUserState();
    this.lifecycle.transition({
      type: cached ? TransitionType.LoginCached : TransitionType.LoginUncached,
      session,
      noOnboard: true,
    });
  }

  /** Hydrate user state */
  initUserState() {
    this.#waitState = (async () => {
      try {
        await this.state.hydrate();
      } catch (e) {
        this.lifecycle.showError(e);
        throw e;
      } finally {
        this.#swapping = false;
        this.#setReady(true);
      }
    })();
  }

  /** Ensure state is done hydrating */
  async afterState() {
    return this.#waitState;
  }

  /**
   * Login given a set of credentials
   * @param credentials Credentials
   */
  login = async (
    credentials: API.DataLogin,
    modals: ModalControllerExtended,
  ) => {
    // Konkord: a name that tells our app and each browser apart (see sessionName)
    const friendly_name = sessionName(
      detect() as { name: string; os?: string | null } | null,
      !!(window as { native?: unknown }).native,
      navigator.maxTouchPoints,
      isAndroidApp(),
    );

    // Try to login with given credentials
    let session = await this.api.post("/auth/session/login", {
      ...credentials,
      friendly_name,
    });

    // Prompt for MFA verification if necessary
    if (session.result === "MFA") {
      const { allowed_methods } = session;
      while (session.result === "MFA") {
        const mfa_response: API.MFAResponse | undefined = await new Promise(
          (callback) =>
            modals.openModal({
              type: "mfa_flow",
              state: "unknown",
              available_methods: allowed_methods,
              callback,
            }),
        );

        if (typeof mfa_response === "undefined") {
          break;
        }

        try {
          session = await this.api.post("/auth/session/login", {
            mfa_response,
            mfa_ticket: session.ticket,
            friendly_name,
          });
        } catch (err) {
          console.error("Failed login:", err);
        }
      }

      if (session.result === "MFA") throw "Cancelled";
    }

    if (session.result === "Disabled") {
      throw t`This account is disabled.`;
    }

    const createdSession = {
      _id: session._id,
      token: session.token,
      userId: session.user_id,
      valid: false,
    };

    this.state.auth.addSession(createdSession);
    this.lifecycle.transition({
      type: TransitionType.LoginUncached,
      session: createdSession,
    });
    return true;
  };

  selectUsername = async (username: string) => {
    await this.instance.client.api.post("/onboard/complete", {
      username,
    });
    this.lifecycle.transition({
      type: TransitionType.UserCreated,
    });
  };

  #cacheUserInfo() {
    const user = this.instance.client.user;
    if (user) this.state.auth.cacheUserInfo(user);
  }

  /** True if the user session is about to be swapped */
  isSwapping = () => this.#swapping;

  #swapSession(userId: string) {
    this.#cacheUserInfo();
    this.state.auth.swapSession(userId);
  }

  /** Swap to a saved account */
  swapAccount = (userId: string) => {
    this.#swapping = true;
    try {
      this.#swapSession(userId);
      this.lifecycle.transition({
        type: TransitionType.Dispose,
      });
    } catch (e) {
      this.#swapping = false;
      throw e;
    }
  };

  /** Stow current session and display the login screen */
  stow = (dispose = true) => {
    this.#swapping = true;
    try {
      this.#cacheUserInfo();
      this.state.auth.holdSession();
      if (dispose)
        this.lifecycle.transition({
          type: TransitionType.Dispose,
        });
    } catch (e) {
      this.#swapping = false;
      throw e;
    }
  };

  logout = () => {
    this.state.settings.resetNotificationsState();
    killServiceWorkerSubscription(this.instance.client, true);
    this.state.auth.removeSession();
    this.lifecycle.transition({
      type: TransitionType.Logout,
    });
  };

  dispose() {
    this.#cacheUserInfo();
    this.lifecycle.transition({
      type: TransitionType.DisposeOnly,
    });
  }
}
