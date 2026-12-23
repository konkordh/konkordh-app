import { For, Show, Suspense, createSignal, onCleanup } from "solid-js";

import { Trans } from "@lingui/solid/macro";
import { API, Channel } from "@stoat/lib";
import { useQuery } from "@tanstack/solid-query";
import { css } from "styled-system/css";

import { Message } from "@revolt/app";
import { useMessageCache } from "@revolt/app/interface/channels/text/MessageCache";
import { Button, CircularProgress, Row } from "@revolt/ui";

/**
 * Message search sidebar
 */
export function TextSearchSidebar(props: {
  channel: Channel;
  query: Omit<API.DataMessageSearch, "include_users">;
}) {
  const [sort, setSort] = createSignal<API.DataMessageSearch["sort"]>("Latest");

  const query = useQuery(() => ({
    queryKey: ["search", props.channel.id, props.query, sort()],
    queryFn: () =>
      props.channel
        .searchWithUsers(
          props.query.sort
            ? props.query
            : {
                ...props.query,
                sort: sort(),
              },
        )
        .then((result) => result.messages),
    // Konkord: not kept after the panel closes (5 minutes by default): by
    // then nothing holds these messages, and the ones dropped meanwhile
    // (messageTrim.ts) showed as empty rows on opening the panel again
    gcTime: 0,
  }));

  // Konkord: the results on screen stay in the SDK's collection (the
  // messages nothing uses are dropped from it, see messageTrim.ts)
  const cache = useMessageCache();
  onCleanup(cache?.hold(() => query.data) ?? (() => {}));

  return (
    <>
      <Show when={!props.query.sort}>
        <Row gap="xs" justify="stretch">
          <Button
            group="connected-start"
            groupActive={sort() === "Relevance"}
            onPress={() => setSort("Relevance")}
          >
            <Trans>Relevance</Trans>
          </Button>
          <Button
            group="connected"
            groupActive={sort() === "Latest"}
            onPress={() => setSort("Latest")}
          >
            <Trans>Latest</Trans>
          </Button>
          <Button
            group="connected-end"
            groupActive={sort() === "Oldest"}
            onPress={() => setSort("Oldest")}
          >
            <Trans>Oldest</Trans>
          </Button>
        </Row>
      </Show>
      <Suspense fallback={<CircularProgress />}>
        <For
          each={query.data}
          fallback={
            // Konkord: the panel was left blank with nothing found
            <Show when={query.isSuccess}>
              <p
                class={css({
                  textAlign: "center",
                  padding: "24px",
                  color: "var(--md-sys-color-on-surface-variant)",
                })}
              >
                <Trans>No results</Trans>
              </p>
            </Show>
          }
        >
          {(message) => (
            <a href={message.path}>
              <Message message={message} isLink />
            </a>
          )}
        </For>
      </Suspense>
    </>
  );
}
