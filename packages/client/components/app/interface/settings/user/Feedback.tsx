import { Trans } from "@lingui/solid/macro";
import { PublicChannelInvite } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { CategoryButton, Column, Symbol } from "@revolt/ui";

import { KONKORDH_GROUP, useOpenKonkordhChannel } from "./konkordhGroup";

/**
 * Feedback
 *
 * Konkord: ideas and problems go to the Konkordh group's channels, where we
 * read them (Stoat's GitHub and Lounge are about Stoat, not our app)
 */
export function Feedback() {
  const openChannel = useOpenKonkordhChannel();

  return (
    <Column gap="lg">
      <CategoryButton.Group>
        <CategoryButton
          action="chevron"
          icon={<Symbol size={22}>star</Symbol>}
          onClick={() => openChannel(KONKORDH_GROUP.ideas)}
          description={
            <Trans>
              Tell us what you want to see in Konkordh, in #sugestões.
            </Trans>
          }
        >
          <Trans>Suggest an idea</Trans>
        </CategoryButton>
        <CategoryButton
          action="chevron"
          icon={<Symbol size={22}>bug_report</Symbol>}
          onClick={() => openChannel(KONKORDH_GROUP.help)}
          description={
            <Trans>
              Something broke or you have a question? Ask in #ajuda.
            </Trans>
          }
        >
          <Trans>Report a problem</Trans>
        </CategoryButton>
      </CategoryButton.Group>
    </Column>
  );
}
