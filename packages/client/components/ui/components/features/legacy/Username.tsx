import { Show, splitProps } from "solid-js";

import { cosmeticsOf } from "@revolt/rtc/cosmetics";
import { typography } from "../../design/Text";
import { ColouredText } from "../../utils/ColouredText";
import { Symbol } from "../../utils/Symbol";
import { StyledName } from "../profiles/NameStyle";
import { VipBadge } from "../profiles/VipBadge";

type Props = {
  /**
   * Username
   */
  username?: string;

  /**
   * Text colour
   */
  colour?: string;

  /**
   * Konkord: owner of the server, a crown goes before the name
   */
  owner?: boolean;

  /**
   * Konkord: their name style (profile customization), over the role colour
   */
  nameStyle?: string;

  /**
   * Konkord: whether the name style moves now (lists: only under the pointer)
   */
  nameStylePlays?: boolean;

  /**
   * Konkord: whose name it is, for the VIP star after it
   */
  vipOf?: string;
};

/**
 * Username
 *
 * @deprecated this seems unideal
 */
export function Username(props: Props) {
  const [local, remote] = splitProps(props, [
    "username",
    "colour",
    "owner",
    "nameStyle",
    "nameStylePlays",
    "vipOf",
  ]);

  // (a VIP's name shrinks with "…" and the star stays in sight: a long
  // name used to hide it)
  const vip = () => !!local.vipOf && !!cosmeticsOf(local.vipOf)?.vip;

  return (
    <span
      {...remote}
      class={typography({ class: "label", size: "large" })}
      style={
        vip()
          ? {
              display: "inline-flex",
              "align-items": "center",
              "min-width": 0,
              "max-width": "100%",
            }
          : undefined
      }
    >
      <Show when={local.owner}>
        <span
          style={{
            display: "inline-flex",
            color: "#f5c542",
            "margin-right": "3px",
            "vertical-align": "-2px",
          }}
        >
          <Symbol fill size={14}>
            crown
          </Symbol>
        </span>
      </Show>
      <StyledName
        style={local.nameStyle}
        play={local.nameStylePlays}
        name={local.username}
        fallback={
          <ColouredText colour={local.colour!}>{local.username}</ColouredText>
        }
      />
      <VipBadge userId={local.vipOf} size={14} />
    </span>
  );
}
