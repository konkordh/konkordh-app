import { onCleanup } from "solid-js";

import { useLingui } from "@lingui/solid/macro";

import {
  EXIT_WINDOW_MS,
  confirmExit,
  decideBack,
  minimizeAndroidApp,
  setBackHandler,
} from "@revolt/common/lib/androidBack";
import { useModals } from "@revolt/modal";
import { paramsFromPathname, useLocation, useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";
import { dismissFloatingElements, useSnackbar } from "@revolt/ui";
import {
  closeMediaPicker,
  mediaPickerOpen,
} from "@revolt/ui/components/features/messaging/composition/picker/CompositionMediaPicker";
import { SlideState } from "@revolt/ui/components/navigation/SlideDrawer";
import { floatingElements } from "@revolt/ui/directives";

import {
  membersOpen,
  panelOpen,
  setMembersOpen,
  setPanelOpen,
} from "./channels/text/membersOpen";

/**
 * Konkord: back button of the Android app while signed in (decideBack in
 * common/lib/androidBack.ts): menu, emoji picker, settings page, modal,
 * members / pins / search, channel, server, then minimize
 */
export function useAndroidBackHandler() {
  const state = useState();
  const modals = useModals();
  const navigate = useNavigate();
  const location = useLocation();
  const snackbar = useSnackbar();
  const { t } = useLingui();
  // Konkord: Home asks for a second press before leaving (confirmExit)
  let lastWarn: number | undefined;
  let warnId: string | undefined;

  const shown = (s?: SlideState) =>
    s === SlideState.SHOWN || s === SlideState.SHOWING;

  onCleanup(
    setBackHandler(() => {
      const top = [...modals.modals].reverse().find((m) => m.show);
      const action = decideBack({
        floating: floatingElements().some((el) => el.show()),
        mediaPicker: mediaPickerOpen(),
        modal: top?.props.type,
        settingsPage: shown(state.diagDrawer()?.state),
        // Konkord: only while the channel (not the channel list) is on screen
        membersOpen: membersOpen() && shown(state.appDrawer()?.state),
        panelOpen: panelOpen() && shown(state.appDrawer()?.state),
        channelOpen: shown(state.appDrawer()?.state),
        inServer: !!paramsFromPathname(location.pathname).serverId,
      });
      if (action === "floating") dismissFloatingElements();
      else if (action === "media-picker") closeMediaPicker();
      else if (action === "settings-page") state.diagDrawer()?.setShown(false);
      else if (action === "modal") modals.pop();
      else if (action === "members") setMembersOpen(false);
      else if (action === "panel") setPanelOpen(false);
      else if (action === "channel-list") state.appDrawer()?.setShown(false);
      else if (action === "home") navigate("/app");
      else if (confirmExit(Date.now(), lastWarn) === "leave") {
        lastWarn = undefined;
        if (warnId) snackbar.dismiss(warnId);
        minimizeAndroidApp();
      } else {
        lastWarn = Date.now();
        if (warnId) snackbar.dismiss(warnId);
        warnId = snackbar.show({
          message: t`Press back again to leave`,
          placement: "bottom",
          autoCloseDelay: EXIT_WINDOW_MS,
        });
      }
    }),
  );
}
