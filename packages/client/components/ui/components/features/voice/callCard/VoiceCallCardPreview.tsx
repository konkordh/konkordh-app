import { createSignal, For, onCleanup, Show } from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { Channel } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { useUser, useUsers } from "@revolt/markdown/users";
import { useKonkordRoom, useStreamPictures, useVoice } from "@revolt/rtc";
import { shownThumbnails } from "@revolt/rtc/hiddenVideo";
import { isPerson } from "@revolt/rtc/robots";
import { useState } from "@revolt/state";
import { Avatar, Button, typography } from "@revolt/ui/components/design";
import { Symbol } from "@revolt/ui/components/utils/Symbol";
import { css } from "styled-system/css";

/**
 * Call card (preview)
 */
export function VoiceCallCardPreview(props: { channel: Channel }) {
  const voice = useVoice();
  const state = useState();
  const { t } = useLingui();

  // Konkord: calls on our voice server come from the gateway, not from Stoat
  const room = useKonkordRoom(() => props.channel);
  // (not our robot: it sits in Stoat's call for a few minutes after ours
  // empties, and the card read "with Konkordh" with nobody there)
  const ids = () =>
    (
      room()?.participants.map((participant) => participant.id) ?? [
        ...props.channel.voiceParticipants.keys(),
      ]
    ).filter(isPerson);
  const users = useUsers(ids);

  const [now, setNow] = createSignal(Date.now());
  const clock = setInterval(() => setNow(Date.now()), 30_000);
  onCleanup(() => clearInterval(clock));

  const activeFor = () => {
    const since = room()?.since;
    if (!since) return;
    const minutes = Math.max(0, Math.floor((now() - since) / 60_000));
    return minutes < 60
      ? t`Call active for ${minutes} min`
      : t`Call active for ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  };

  // Konkord: the streams' pictures, asked for while this page shows (which
  // is what makes the streamers' apps make them); not the stream of someone
  // whose video the viewer left out
  const previews = useStreamPictures(() => props.channel);
  const streams = () =>
    shownThumbnails(previews(), (id) => state.voice.getUserVideoHidden(id));

  function subtext() {
    const names = users()
      .map((user) => user?.username)
      .filter((x) => x);

    if (names.length > 3) {
      return t`with ${names.length} others`;
    } else if (names.length && names.length !== 0) {
      return t`with ${names.join(", ")}`;
    } else {
      return t`Start the call`;
    }
  }

  return (
    <Preview onClick={() => voice.connect(props.channel)}>
      <Avatars>
        <For each={users()} fallback={<Symbol size={24}>voice_chat</Symbol>}>
          {(user) => (
            <Avatar size={24} src={user?.avatar} fallback={user?.username} />
          )}
        </For>
      </Avatars>
      {/* Konkord: a real button (it read as a title); its press doesn't reach
          the card's own click, so it joins once */}
      <div class={css({ alignSelf: "flex-start" })}>
        <Button onPress={() => voice.connect(props.channel)}>
          <Show
            when={voice.state() === "READY"}
            fallback={<Trans>Switch to this voice channel</Trans>}
          >
            <Trans>Join the voice channel</Trans>
          </Show>
        </Button>
      </div>
      <p class={css(typography.raw({ class: "body" }), LineClampText)}>
        {subtext()}
      </p>
      <Show when={activeFor()}>
        <p class={css(typography.raw({ class: "body" }))}>{activeFor()}</p>
      </Show>
      <Show when={streams().length}>
        <Streams>
          <For each={streams()}>
            {(stream) => (
              <StreamThumbnail id={stream.id} image={stream.image} />
            )}
          </For>
        </Streams>
      </Show>
    </Preview>
  );
}

const Preview = styled("div", {
  base: {
    borderRadius: "var(--borderRadius-lg)",

    minHeight: "118px",
    justifyContent: "center",

    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-sm)",
    padding: "var(--gap-lg)",
  },
});

const Avatars = styled("div", {
  base: {
    display: "flex",
    flexShrink: 0,
    height: "fit-content",

    "& :not(:first-child)": {
      marginInlineStart: "-9px",
    },
  },
});

const LineClampText = css.raw({
  lineClamp: "2",
  overflow: "hidden",
  display: "-webkit-box",
});

/**
 * Konkord: preview of someone's stream before joining the call
 */
function StreamThumbnail(props: { id: string; image: string }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.id);

  return (
    <Thumbnail>
      <img src={props.image} alt="" />
      <span title={user().username}>
        <Symbol size={14}>screen_share</Symbol>
        <bdi>{user().username}</bdi>
      </span>
    </Thumbnail>
  );
}

const Streams = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-sm)",
    flexWrap: "wrap",
    justifyContent: "center",
  },
});

const Thumbnail = styled("div", {
  base: {
    position: "relative",
    // two side by side in the card (one under the other didn't fit in it)
    flex: "1 1 140px",
    minWidth: 0,
    maxWidth: "240px",
    borderRadius: "var(--borderRadius-md)",
    overflow: "hidden",
    background: "#000",

    "& img": {
      display: "block",
      width: "100%",
    },

    // only the label: the icon inside it is a span too, and sat over the name
    "& > span": {
      position: "absolute",
      left: "var(--gap-sm)",
      bottom: "var(--gap-sm)",
      maxWidth: "calc(100% - 2 * var(--gap-sm))",
      display: "flex",
      alignItems: "center",
      gap: "4px",
      padding: "2px 6px",
      borderRadius: "var(--borderRadius-sm)",
      fontSize: "12px",
      color: "#fff",
      background: "#000a",
    },

    "& bdi": {
      minWidth: 0,
      overflow: "hidden",
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
    },
  },
});
