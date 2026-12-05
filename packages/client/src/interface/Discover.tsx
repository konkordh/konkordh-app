import { Show, createSignal, onCleanup, onMount } from "solid-js";

import { PublicBot, PublicChannelInvite } from "@stoat/lib";
import { styled } from "styled-system/jsx";

import { useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { paramsFromPathname, useLocation, useNavigate } from "@revolt/routing";
import { useState } from "@revolt/state";

import { discoverFramed } from "./discoverLink";

/**
 * stt.gg wrapper
 */
export function Discover() {
  const state = useState();
  const client = useClient();
  const location = useLocation();
  const navigate = useNavigate();
  // Konkord: a Discover path kept from before (it can't be framed here) goes home
  const framed = discoverFramed();
  onMount(() => !framed && navigate("/", { replace: true }));
  const { openModal } = useModals();
  const [ref, setRef] = createSignal<HTMLIFrameElement>();

  async function onMessage(message: MessageEvent) {
    const frame = ref();
    if (!frame) return;

    const url = new URL(message.origin);
    if (url.origin !== "https://stt.gg") return;

    const data = JSON.parse(message.data);
    console.info(data);
    if (data.source === "discover") {
      switch (data.type) {
        case "init": {
          frame.contentWindow?.postMessage(
            JSON.stringify({
              source: "revolt",
              type: "theme",
              theme: {},
            }),
            "*",
          );
          break;
        }
        case "path": {
          if (data.path.endsWith("?")) {
            data.path = data.path.substring(0, data.path.length - 1);
          }

          navigate(data.path);
          state.layout.setLastActivePath(data.path);
          break;
        }
        case "navigate": {
          const url = new URL(data.url);
          const params = paramsFromPathname(url.pathname);

          if (params.inviteId) {
            const invite = await client()
              .api.get(`/invites/${params.inviteId as ""}`)
              .then((invite) => PublicChannelInvite.from(client(), invite));

            openModal({
              type: "invite",
              invite,
            });
          } else if (params.botId) {
            client()
              .api.get(`/bots/${params.botId as ""}/invite`)
              .then((bot) => new PublicBot(client(), bot))
              .then((bot) => openModal({ type: "add_bot", invite: bot }));
          } else {
            alert("Este link do Descobrir ainda não abre no Konkordh: " + data.url);
          }

          break;
        }
        case "applyTheme": {
          alert("Temas do Revite não funcionam no Konkordh.");
          break;
        }
      }
    }
  }

  window.addEventListener("message", onMessage);
  onCleanup(() => window.removeEventListener("message", onMessage));

  // Render the URL once, update path in browser through messaging
  const query = new URLSearchParams(location.query as Record<string, string>);
  query.set("embedded", "true");
  const src = `https://stt.gg/${location.pathname}?${query}`;

  return (
    <Show when={framed}>
      <Base ref={setRef} src={src} />
    </Show>
  );
}

const Base = styled("iframe", {
  base: {
    minWidth: 0,
    flexGrow: 1,
    display: "flex",
    position: "relative",
    flexDirection: "column",
  },
});
