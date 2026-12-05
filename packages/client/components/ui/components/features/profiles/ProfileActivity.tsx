import { Show } from "solid-js";

import { useNavigate } from "@solidjs/router";
import type { User } from "@stoat/lib";
import { css } from "styled-system/css";

import { useClient } from "@revolt/client";
import { konkordVoice, useVoice } from "@revolt/rtc";
import { friendGame } from "@revolt/rtc/friendsActivity";
import type { RoomInfo } from "@revolt/rtc/konkordVoice";

import { Button } from "../../design";
import { Symbol } from "../../utils/Symbol";

/**
 * Konkord: the call someone is in, among those this app knows about
 */
export function callOf(rooms: Record<string, RoomInfo>, userId: string) {
  for (const [channelId, room] of Object.entries(rooms)) {
    const person = room.participants.find(({ id }) => id === userId);
    if (person) return { channelId, streaming: person.streaming };
  }
}

/**
 * Konkord: what someone is doing now: the call they're in (one click to join
 * them) and the game they're playing
 */
export function ProfileActivity(props: { user: User; onClose?: () => void }) {
  const client = useClient();
  const voice = useVoice();
  const navigate = useNavigate();

  const call = () => callOf(konkordVoice.rooms(), props.user.id);
  const channel = () => {
    const id = call()?.channelId;
    return id ? client().channels.get(id) : undefined;
  };
  const sameCall = () => !!channel() && voice.channel()?.id === channel()?.id;
  const canJoin = () =>
    !props.user.self && !sameCall() && !!channel()?.havePermission("Connect");
  const game = () => friendGame(client, props.user);

  function join() {
    const target = channel();
    if (!target) return;
    void voice.connect(target);
    navigate(target.path);
    props.onClose?.();
  }

  // Konkord: nothing to say about our own call, or about
  // someone in the call we're in (we already know): only someone elsewhere
  const shownCall = () =>
    props.user.self || sameCall() ? undefined : channel();

  return (
    <>
      <Show when={shownCall()}>
        {(where) => (
          <div class={row} data-profile-call>
            <Symbol size={18}>
              {call()?.streaming ? "desktop_windows" : "volume_up"}
            </Symbol>
            <div class={text}>
              <span class={title}>
                {call()?.streaming ? "Transmitindo agora" : "Em chamada"}
              </span>
              <span class={detail}>
                {where().name}
                <Show when={where().server}>
                  {(server) => <> · {server().name}</>}
                </Show>
              </span>
            </div>
            <Show when={canJoin()}>
              <Button size="sm" variant="tonal" onPress={join}>
                Entrar
              </Button>
            </Show>
          </div>
        )}
      </Show>
      <Show when={game()}>
        {(playing) => (
          <div class={row} data-profile-game>
            <Show
              when={playing().icon}
              fallback={<Symbol size={18}>sports_esports</Symbol>}
            >
              <img src={playing().icon} alt="" class={icon} />
            </Show>
            <div class={text}>
              <span class={title}>Jogando</span>
              <span class={detail}>{playing().name}</span>
            </div>
          </div>
        )}
      </Show>
    </>
  );
}

const row = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  minWidth: 0,
  gridColumn: "1 / -1",
  padding: "8px 10px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container)",
});

const text = css({
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  minWidth: 0,
});

const title = css({
  fontSize: "13px",
  fontWeight: 600,
});

const detail = css({
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const icon = css({
  width: "18px",
  height: "18px",
  borderRadius: "4px",
  flexShrink: 0,
});
