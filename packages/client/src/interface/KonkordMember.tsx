import { batch, createEffect, onCleanup, onMount } from "solid-js";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useLocation, useNavigate } from "@revolt/routing";
import { konkordVoice } from "@revolt/rtc/konkordVoice";

/** Konkord: asked again this often (just in case) */
const EVERY_MS = 10 * 60_000;
/** ...and soon while our server hasn't answered (session not ready yet) */
const RETRY_MS = 15_000;
/** after joining a server, once the membership exists on Stoat's side */
const AFTER_JOIN_MS = 1500;
/** the home screen, where a new person with no server lands */
const HOME = /^\/(app)?\/?$/;
/** time for an invite link opened with the app to show its window */
const INVITE_GRACE_MS = 2000;
/** most seconds the starter group waits for an open invite window */
const INVITE_WAIT_MAX = 600;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Konkord: using our app or site gives the Konkord role in Konkord servers,
 * whose channels show only to it (people on Stoat's own app see only a
 * channel telling them to come to Konkord). Asked when the app opens and
 * right after joining a server (an invite opened here), so the channels show
 * at once.
 *
 * The first time an account asks, the answer also carries the starter
 * group's invite: the app joins it, and someone with no other server is
 * taken there, so the first screen shows how everything works.
 */
export function KonkordMember() {
  const client = useClient();
  const navigate = useNavigate();
  const location = useLocation();
  const modals = useModals();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const joinStarter = async (code: string) => {
    // a user's invite opened at the same time comes first: wait until its
    // window is closed (it may even be this same group)
    await sleep(INVITE_GRACE_MS);
    for (let i = 0; i < INVITE_WAIT_MAX && modals.isOpen("invite"); i++) {
      await sleep(1000);
    }
    const current = client();
    if (!current) return;
    const alone = current.servers.size() === 0;
    try {
      const invite = await current.api.post(`/invites/${code as ""}`);
      if (invite.type !== "Server") return;
      batch(() => {
        for (const channel of invite.channels) {
          current.channels.getOrCreate(channel._id, channel);
        }
        current.servers.getOrCreate(invite.server._id, invite.server, true);
      });
      // the role that shows the channels first, then the group itself
      await sleep(AFTER_JOIN_MS);
      await konkordVoice.claimMember();
      // only from the empty home screen: someone who came by a user's
      // invite stays on it (the group is still in their list)
      if (alone && HOME.test(location.pathname)) {
        navigate(`/server/${invite.server._id}`);
      }
    } catch {
      // already in it, banned or the invite is gone: nothing to do
    }
  };

  const claim = async () => {
    clearTimeout(timer);
    const { ok, starter } = await konkordVoice.claimMember();
    if (starter) void joinStarter(starter);
    timer = setTimeout(claim, ok ? EVERY_MS : RETRY_MS);
  };

  onMount(() => void claim());
  onCleanup(() => clearTimeout(timer));

  createEffect(() => {
    const current = client();
    if (!current) return;
    const joined = () => {
      clearTimeout(timer);
      timer = setTimeout(claim, AFTER_JOIN_MS);
    };
    current.on("serverCreate", joined);
    onCleanup(() => current.off("serverCreate", joined));
  });

  return null;
}
