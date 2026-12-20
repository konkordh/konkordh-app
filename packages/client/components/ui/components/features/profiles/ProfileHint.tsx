import { Match, Switch } from "solid-js";

import type { User } from "@stoat/lib";
import { styled } from "styled-system/jsx";

/**
 * Konkord: why there's no "Message" button (the server only lets friends
 * message each other). On its own line under the name: beside the photo it was
 * squeezed into a column and cut the button's text
 */
export function ProfileHint(props: { user: User }) {
  return (
    <Switch>
      <Match when={props.user.relationship === "None" && !props.user.bot}>
        <Hint>Só amigos trocam mensagens.</Hint>
      </Match>
      <Match when={props.user.relationship === "Outgoing"}>
        <Hint>Vocês conversam quando o pedido for aceito.</Hint>
      </Match>
    </Switch>
  );
}

const Hint = styled("span", {
  base: {
    marginTop: "var(--gap-sm)",
    fontSize: "12px",
    lineHeight: "1.3",
    color:
      "color-mix(in srgb, var(--md-sys-color-on-surface) 70%, transparent)",
  },
});
