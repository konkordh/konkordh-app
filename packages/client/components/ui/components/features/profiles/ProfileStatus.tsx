import { Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { User } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { Text, typography } from "../../design";

import { ProfileCard } from "./ProfileCard";

export function ProfileStatus(props: { user: User; plain?: boolean }) {
  const { t } = useLingui();

  const message = () =>
    props.user.statusMessage((s) =>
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

  return (
    <Show when={props.user.status?.text}>
      <Show
        when={!props.plain}
        fallback={
          <Show when={message()}>
            <Status>{message()}</Status>
          </Show>
        }
      >
        <ProfileCard>
          <Text class="title" size="large">
            <Trans>Status</Trans>
          </Text>
          <Status>{message()}</Status>
        </ProfileCard>
      </Show>
    </Show>
  );
}

const Status = styled("span", {
  base: {
    ...typography.raw(),
    userSelect: "text",
  },
});
