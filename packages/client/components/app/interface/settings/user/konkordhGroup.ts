import { useNavigate } from "@solidjs/router";

import { PublicChannelInvite } from "@stoat/lib";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";

/**
 * Konkord: the Konkordh group everyone is put in, where help, ideas and news
 * live (instead of Stoat's GitHub and Lounge)
 */
export const KONKORDH_GROUP = {
  server: "01M6GRQP6V3NM58EME028QF4CZ",
  invite: "4FkzFEBM",
  help: "01M6GRS29JNKK5B75HPM5RZY2Y",
  ideas: "01M6GRS2YQS011YHJF5GKPAGKH",
  news: "01M6GRRR24FKBK0MHXD41HY5AH",
  welcome: "01M6GRRNZW96JDHG5AZ5XGW8MK",
} as const;

/**
 * Open a channel of the Konkordh group, closing settings; someone who left
 * the group gets its invite instead
 */
export function useOpenKonkordhChannel() {
  const navigate = useNavigate();
  const client = useClient();
  const { openModal, pop } = useModals();

  return (channel: string) => {
    const path = `/server/${KONKORDH_GROUP.server}/channel/${channel}`;
    // (settings close first: the invite used to open over them and stay
    // under them once joined)
    pop();
    if (client().servers.get(KONKORDH_GROUP.server)) {
      navigate(path);
      return;
    }

    // not in the group: its invite, then straight to the channel asked for;
    // the
    // invite's own page if it can't be read (it used to do nothing)
    client()
      .api.get(`/invites/${KONKORDH_GROUP.invite}`)
      .then((invite) => PublicChannelInvite.from(client(), invite))
      .then((invite) => openModal({ type: "invite", invite, then: path }))
      .catch(() => navigate(`/invite/${KONKORDH_GROUP.invite}`));
  };
}
