import { createEffect, createSignal, For, on, onCleanup, Show } from "solid-js";

import { useLingui } from "@lingui/solid/macro";
import { styled } from "styled-system/jsx";

import { useUser } from "@revolt/markdown/users";
import { useVoice } from "@revolt/rtc";
import { Avatar } from "@revolt/ui/components/design";

/**
 * Konkord: chat for the people connected to the call. Messages go through our voice
 * server only, are not stored anywhere and disappear when the call ends.
 */
export function CallChat() {
  const voice = useVoice();
  const { t } = useLingui();
  const [draft, setDraft] = createSignal("");
  let listRef: HTMLDivElement | undefined;

  // messages only count as unread while this chat is not on screen
  onCleanup(voice.showingCallChat());

  // Keep the newest message in view
  createEffect(
    on(
      () => voice.callMessages().at(-1)?.id,
      () => listRef?.scrollTo({ top: listRef.scrollHeight }),
    ),
  );

  function send() {
    const text = draft();
    if (!text.trim()) return;
    setDraft("");
    voice.sendCallMessage(text).catch((err) => {
      console.error("[konkord] call chat message not sent", err);
      setDraft(text);
    });
  }

  return (
    <Chat>
      <List ref={listRef}>
        <Show
          when={voice.callMessages().length}
          fallback={
            <Empty>
              {t`Only people in the call see these messages. They are not saved and disappear when the call ends.`}
            </Empty>
          }
        >
          <For each={voice.callMessages()}>
            {(message) => (
              <Message
                from={message.from}
                text={message.text}
                at={message.at}
              />
            )}
          </For>
        </Show>
      </List>
      <Show
        when={voice.callChatAvailable()}
        fallback={
          <Empty>{t`The call chat needs Konkordh+ (our voice server).`}</Empty>
        }
      >
        <Input
          value={draft()}
          placeholder={t`Message the call`}
          maxLength={2000}
          rows={1}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
        />
      </Show>
    </Chat>
  );
}

/**
 * Konkord: hour and minute a call chat message arrived (they live only for the call)
 */
const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Message(props: { from: string; text: string; at: number }) {
  // eslint-disable-next-line solid/reactivity
  const user = useUser(props.from);

  return (
    <Row>
      <Avatar src={user().avatar} fallback={user().username} size={28} />
      <div>
        <Author>
          {user().username ?? props.from}
          <Time>{time(props.at)}</Time>
        </Author>
        <Text>{props.text}</Text>
      </div>
    </Row>
  );
}

const Chat = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    minHeight: 0,
    gap: "var(--gap-md)",
    paddingBottom: "var(--gap-md)",
  },
});

const List = styled("div", {
  base: {
    flexGrow: 1,
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
    padding: "var(--gap-md) 0",
  },
});

const Row = styled("div", {
  base: {
    display: "flex",
    gap: "var(--gap-md)",
    alignItems: "flex-start",
  },
});

const Author = styled("div", {
  base: {
    fontWeight: 600,
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Time = styled("span", {
  base: {
    marginLeft: "var(--gap-sm)",
    fontSize: "11px",
    fontWeight: 400,
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Text = styled("div", {
  base: {
    fontSize: "14px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    color: "var(--md-sys-color-on-surface)",
  },
});

const Empty = styled("div", {
  base: {
    margin: "auto 0",
    padding: "var(--gap-md)",
    textAlign: "center",
    fontSize: "13px",
    color: "var(--md-sys-color-on-surface-variant)",
  },
});

const Input = styled("textarea", {
  base: {
    resize: "none",
    padding: "var(--gap-md) var(--gap-lg)",
    borderRadius: "var(--borderRadius-lg)",
    border: "none",
    outline: "none",
    fontSize: "14px",
    fontFamily: "inherit",
    color: "var(--md-sys-color-on-surface)",
    background: "var(--md-sys-color-surface-container-high)",
  },
});
