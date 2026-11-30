import { JSX, Show, createEffect, onCleanup } from "solid-js";

import { LocalVideoTrack, Track } from "livekit-client";
import { css } from "styled-system/css";

/**
 * Konkord: our own stream as we see it, filling its tile like anyone's
 * (the small copy with a note looked unfinished). It plays
 * live: a choppy preview looked broken. Viewers always get the full stream.
 *
 * `reshaped` changes when the stream's resolution or frame rate is changed
 * on the running capture: the picture is then drawn by a new <video>. A user
 * went 1080p → 720p (then 60 → 30 FPS) and his own preview turned
 * black while viewers saw it fine, until the call view was opened again
 * (which makes a new <video>): the same track changing size mid-way left the
 * old element showing nothing.
 */
export function OwnStreamPreview(props: {
  track?: Track;
  reshaped?: number;
  style?: JSX.CSSProperties;
  ref?: (element: HTMLVideoElement) => void;
  onResize?: () => void;
}) {
  return (
    <div
      class={holder}
      title="Sua prévia. Quem assiste recebe na qualidade cheia."
    >
      <Show when={`${props.reshaped ?? 0}`} keyed>
        {(_) => (
          <Picture
            track={props.track}
            ref={props.ref}
            onResize={props.onResize}
          />
        )}
      </Show>
    </div>
  );
}

function Picture(props: {
  track?: Track;
  ref?: (element: HTMLVideoElement) => void;
  onResize?: () => void;
}) {
  let video!: HTMLVideoElement;

  // the capture may be replaced (switching screens): follow it
  createEffect(() => {
    const track =
      props.track instanceof LocalVideoTrack
        ? props.track.mediaStreamTrack
        : undefined;
    const current = (
      video.srcObject as MediaStream | null
    )?.getVideoTracks()[0];
    if (track && current !== track) {
      video.srcObject = new MediaStream([track]);
      void video.play().catch(() => {});
    }
  });
  onCleanup(() => (video.srcObject = null));

  return (
    <video
      ref={(element) => {
        video = element;
        props.ref?.(element);
      }}
      muted
      playsinline
      class={picture}
      on:resize={() => props.onResize?.()}
    />
  );
}

const holder = css({
  gridArea: "1/1",
  minHeight: 0,
  overflow: "hidden",
});

const picture = css({
  width: "100%",
  height: "100%",
  objectFit: "contain",
});
