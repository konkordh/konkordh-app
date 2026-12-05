import { Show } from "solid-js";

import { Channel } from "@stoat/lib";
import { css } from "styled-system/css";

import { useUser } from "@revolt/markdown/users";
import { useKonkordRoom, useStreamPictures } from "@revolt/rtc";
import { Avatar } from "@revolt/ui/components/design";

import { streamThumbnail } from "./streamThumbnail";

/**
 * Konkord: whose stream it is and its latest picture (dimmed behind the
 * prompt to watch it), so two streams can be told apart before watching
 * either. Its own file: it needs the voice gateway, which WatchControls
 * (and its tests) don't
 */
export function StreamerPreview(props: { id: string; channel: Channel }) {
  const user = useUser(props.id);
  // who streams: the same call preview the sidebar polls
  useKonkordRoom(() => props.channel);
  // the picture: asked for while this shows (which is what makes the
  // streamer's app make it), this stream's only: someone else streaming in
  // the call and being watched makes none for it
  const previews = useStreamPictures(
    () => props.channel,
    () => props.id,
  );
  const image = () => streamThumbnail(previews()[props.id]);

  return (
    <>
      <Show when={image()}>
        {(src) => (
          <img class={backdrop} src={src()} alt="" draggable={false} />
        )}
      </Show>
      <span class={streamerName} title={user().username ?? props.id}>
        <Avatar
          size={20}
          src={user().avatar}
          fallback={user().username}
          interactive={false}
        />
        <bdi>{user().username ?? props.id}</bdi>
      </span>
    </>
  );
}

// out of the flow: the picture never changes the tile's size
const backdrop = css({
  position: "absolute",
  inset: 0,
  zIndex: -1,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  filter: "brightness(0.35)",
  pointerEvents: "none",
  userSelect: "none",
});

const streamerName = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  maxWidth: "100%",
  padding: "3px 8px",
  borderRadius: "6px",
  fontSize: "14px",
  fontWeight: 600,
  color: "#fff",
  background: "#00000080",
  "& bdi": {
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
  },
});
