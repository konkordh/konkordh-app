import { createSignal, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useVoice } from "@revolt/rtc";
import { Button } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";

/**
 * Konkord: shown while our call fell back to Stoat's voice server. Everyone
 * still hears us (the others' apps bridge Stoat's call, stoatBridge.ts), but
 * streams and cameras are lighter there: say it and offer a retry.
 */
export function FallbackBanner() {
  const voice = useVoice();
  const { t } = useLingui();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);

  async function retry() {
    setBusy(true);
    setFailed(false);
    try {
      await voice.retryKonkord();
    } catch (err) {
      console.warn("[konkord] retry on our voice server failed", err);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Banner>
      <Symbol size={20}>call_split</Symbol>
      <Text>
        {t`You are on Stoat's voice server (ours didn't answer). You still hear everyone and they hear you.`}
        <Show when={failed()}>
          {" "}
          <strong>{t`Konkordh+ is still unavailable.`}</strong>
        </Show>
      </Text>
      <Button
        size="sm"
        variant="tonal"
        isDisabled={busy()}
        onPress={() => void retry()}
      >
        {busy() ? t`Trying…` : t`Try Konkordh+ again`}
      </Button>
    </Banner>
  );
}

const Banner = styled("div", {
  base: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: "var(--gap-md)",
    marginInline: "var(--gap-md)",
    padding: "var(--gap-sm) var(--gap-md)",
    borderRadius: "var(--borderRadius-md)",
    background: "var(--md-sys-color-error-container)",
    color: "var(--md-sys-color-on-error-container)",
    fontSize: "14px",
  },
});

const Text = styled("span", {
  base: {
    flexGrow: 1,
    minWidth: 0,
  },
});
