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
    // Konkord: off the screen counts as not shown. The phone slides
    // the call aside (the chat, the channel list) without removing it, and
    // the stream kept coming at full size for nobody (264 kbps, Android app)
    let onScreen = true;
    const report = () =>
      voice.reportDirectSize(
        props.identity,
        video,
        onScreen ? video.clientHeight * (window.devicePixelRatio || 1) : 0,
        props.camera,
      );
    const observer = new ResizeObserver(report);
    observer.observe(video);
    const seen =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            const last = entries[entries.length - 1];
            if (!last || last.isIntersecting === onScreen) return;
            onScreen = last.isIntersecting;
            report();
          })
        : undefined;
    seen?.observe(video);
    report();

    onCleanup(() => {
      observer.disconnect();
      seen?.disconnect();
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
