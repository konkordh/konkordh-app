import { JSX, createEffect, onCleanup, onMount } from "solid-js";

import { useVoice } from "@revolt/rtc";

/**
 * Konkord: a stream's picture coming straight from the streamer (peer to
 * peer), telling them how big we show it so they send no more than that
 */
export function DirectVideo(props: {
  identity: string;
  stream: MediaStream;
  /** Konkord: a camera, not a screen share */
  camera?: boolean;
  style?: JSX.CSSProperties;
  ref?: (element: HTMLVideoElement) => void;
  onResize?: () => void;
}) {
  const voice = useVoice();
  let video!: HTMLVideoElement;

  createEffect(() => {
    if (video.srcObject !== props.stream) {
      video.srcObject = props.stream;
      void video.play().catch(() => {});
    }
  });

  onMount(() => {
    const report = () =>
      voice.reportDirectSize(
        props.identity,
        video,
        video.clientHeight * (window.devicePixelRatio || 1),
        props.camera,
      );
    const observer = new ResizeObserver(report);
    observer.observe(video);
    report();

    onCleanup(() => {
      observer.disconnect();
      voice.reportDirectSize(props.identity, video, 0, props.camera);
      video.srcObject = null;
    });
  });

  return (
    <video
      ref={(element) => {
        video = element;
        props.ref?.(element);
      }}
      autoplay
      muted
      playsinline
      style={props.style}
      on:resize={() => props.onResize?.()}
    />
  );
}
