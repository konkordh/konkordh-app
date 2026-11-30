import { Show, splitProps } from "solid-js";

import { typography } from "../../design/Text";
import { ColouredText } from "../../utils/ColouredText";
import { Symbol } from "../../utils/Symbol";
import { StyledName } from "../profiles/NameStyle";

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
  ]);

  return (
    <span {...remote} class={typography({ class: "label", size: "large" })}>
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
    </span>
  );
}
