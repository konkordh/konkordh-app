import {
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  onMount,
  useContext,
} from "solid-js";

import { Trans, useLingui } from "@lingui/solid/macro";
import { VirtualContainer } from "@minht11/solid-virtual-container";
import { createResizeObserver } from "@solid-primitives/resize-observer";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import type { Channel, Emoji, Server } from "@stoat/lib";

import { EmojiContextMenu } from "@revolt/app/menus/EmojiContextMenu";
import { useClient } from "@revolt/client";
import { debounce, useDevice } from "@revolt/common";
import {
  UNICODE_EMOJI_PACK_PUA,
  UnicodeEmoji,
  isRegionalIndicator,
} from "@revolt/markdown/emoji/UnicodeEmoji";
import { UNICODE_ZWNJ } from "@revolt/markdown/emoji/util";
import { useState } from "@revolt/state";
import { Avatar, Ripple, TextField } from "@revolt/ui/components/design";
import { Row } from "@revolt/ui/components/layout";
import { Symbol } from "@revolt/ui/components/utils";
import {
  EMOJI_LIST,
  EMOJI_SET,
  getEmojiByShorthand,
  isCustomEmoji,
} from "@revolt/ui/emojis";

import {
  CompositionMediaPickerContext,
  compositionContent,
} from "./CompositionMediaPicker";

type Item =
  | {
      /**
       * Server header
       */
      t: 0;
      server: Server;
    }
  | {
      /**
       * Spacing element
       */
      t: 1;
    }
  | {
      /**
       * Custom emoji
       */
      t: 2;
      emoji: Emoji;
      favourited: boolean;
    }
  | {
      /**
       * Title header
       */
      t: 3;
      title: string;
      id: string;
      symbol?: string;
      fill?: boolean;
    }
  | {
      /**
       * Unicode emoji
       */
      t: 4;
      name: string;
      text: string;
      favourited: boolean;
    };

const [hoveredItem, setHoveredItem] = createSignal<Item | null>(null);

/** Konkord: size of each cell, server emojis are bigger to see the animation */
const CELL = { custom: 48, unicode: 40 };

/**
 * Konkord: one tab is the servers' emojis ("Figurinhas"), the other the
 * standard ones, which used to sit under every server as "Default"
 */
export function EmojiPicker(props: {
  kind: "custom" | "unicode";
  /** where it will be sent: other servers' emojis need a permission there */
  channel?: Channel;
}) {
  const client = useClient();
  const { favourites, ordering, settings } = useState();
  const { isMobile } = useDevice();
  const { t } = useLingui();

  const [filter, setFilter] = createSignal("");
  const [colCount, setColCount] = createSignal(0);
  // each tab mounts its own picker, so the kind never changes
  // eslint-disable-next-line solid/reactivity
  const cell = CELL[props.kind];
  const emojiServers = () => servers().filter((s) => s.emojis.length > 0);

  // each tab starts with its own first item in the preview
  setHoveredItem(null);

  let serverScrollTargetElement!: HTMLDivElement;
  let emojiScrollTargetElement!: HTMLDivElement;

  onMount(() =>
    createResizeObserver(emojiScrollTargetElement, ({ width }) =>
      setColCount(Math.floor(width / cell)),
    ),
  );

  // emoji from other servers need permission
  const servers = createMemo(() =>
    props.channel?.server && !props.channel.havePermission("UseExternalEmojis")
      ? [props.channel.server]
      : ordering.orderedServers(client()),
  );

  const favouriteEmojis = () =>
    favourites.emojis().filter((id) => {
      if (isCustomEmoji(id)) {
        const emoji = client().emojis.get(id);
        if (!emoji) {
          // If the emoji doesn't exist anymore just ignore it, it'll go away eventually.
          return false;
        }
      }
      return true;
    });

  // faster lookups for items below (expensive operation)
  const favSet = createMemo(() => new Set(favouriteEmojis()));

  // Konkord: all of them, in order; each tab keeps three rows of its own kind
  // (three rows of both kinds together left a tab with one or none)
  const topEmoji = () =>
    favourites.topEmoji(Infinity).filter((id) => {
      if (isCustomEmoji(id)) {
        const emoji = client().emojis.get(id);
        if (!emoji) {
          // If the emoji doesn't exist anymore just ignore it, it'll go away eventually.
          return false;
        }
      }
      return true;
    });

  // Konkord: each tab lists its own kind (the servers' / the standard ones)
  // eslint-disable-next-line solid/reactivity
  const custom = props.kind === "custom";

  // what a search finds, with no sections
  const searched = createMemo(() => {
    const filterText = filter().toLowerCase();
    if (!filterText || !colCount()) return undefined;

    const favEmojis = favSet();

    if (custom) {
      return emojiServers().flatMap((server) =>
        server.emojis
          .filter((emoji) => emoji.name.toLowerCase().includes(filterText))
          .map((emoji) => ({
            t: 2,
            emoji,
            favourited: favEmojis.has(emoji.id),
          })),
      ) as Item[];
    }

    return [
      ...EMOJI_SET.filter(
        (ed) =>
          ed.shorthands.filter((sh) => sh.toLowerCase().includes(filterText))
            .length > 0,
      ).map((ed) => ({
        t: 4,
        name: ed.shorthands[0],
        text: ed.emoji,
        favourited: favEmojis.has(ed.shorthands[0]),
      })),
    ] as Item[];
  });

  // the whole list, in sections (the side rail goes by these, also while
  // searching)
  const listed = createMemo(() => {
    const cols = colCount();
    if (!cols) return [];

    const favEmojis = favSet();

    const items: Item[] = [];

    const pad = () => {
      while (items.length % cols) {
        items.push({ t: 1 });
      }
    };

    // Konkord: favourites and the most used ones (Stoat's), each in the tab
    // of its kind; a server's emoji only where it may be sent
    const allowed = new Set(servers().map((server) => server.id));
    const group = (
      ids: Iterable<string>,
      header: Item & { t: 3 },
      limit = Infinity,
    ) => {
      const found: Item[] = [];
      for (const id of ids) {
        if (found.length >= limit) break;
        if (isCustomEmoji(id) !== custom) continue;
        if (custom) {
          const emoji = client().emojis.get(id);
          if (
            emoji &&
            (emoji.parent.type !== "Server" || allowed.has(emoji.parent.id))
          )
            found.push({ t: 2, emoji, favourited: favEmojis.has(id) });
        } else {
          const emoji = getEmojiByShorthand(id);
          // Stale emoji shorthand detection
          if (emoji)
            found.push({
              t: 4,
              name: emoji.shorthands[0],
              text: emoji.emoji,
              favourited: favEmojis.has(emoji.shorthands[0]),
            });
        }
      }
      if (!found.length) return;
      items.push(header);
      pad();
      items.push(...found);
      pad();
    };
    group(favEmojis, {
      t: 3,
      title: t`Favourites`,
      id: "favourites",
      symbol: "star",
      fill: true,
    });
    group(
      topEmoji(),
      {
        t: 3,
        title: t`Frequently Used`,
        id: "top",
        symbol: "history",
      },
      cols * 3,
    );

    if (!custom) {
      // (a title only when something sits above the list)
      if (items.length) {
        items.push({ t: 3, title: t`Default`, id: "default" });
        pad();
      }

      for (const emoji of EMOJI_LIST) {
        items.push({
          t: 4,
          name: emoji.shorthands[0],
          text: emoji.emoji,
          favourited: favEmojis.has(emoji.shorthands[0]),
        });
      }
      return items;
    }

    for (const server of emojiServers()) {
      const emojis = server.emojis;

      items.push({
        t: 0,
        server,
      });

      while (items.length % cols) {
        items.push({ t: 1 });
      }

      for (const emoji of emojis) {
        items.push({
          t: 2,
          emoji,
          favourited: favEmojis.has(emoji.id),
        });
      }

      while (items.length % cols) {
        items.push({ t: 1 });
      }
    }

    return items;
  });

  const items = () => searched() ?? listed();

  createEffect(() => {
    if (hoveredItem() !== null) return;
    const first = items().find((item) => item.t === 2 || item.t === 4) ?? null;
    setHoveredItem(first);
  });

  return (
    <Stack>
      <TextField
        autoFocus={!isMobile}
        variant="outlined"
        placeholder={
          props.kind === "custom"
            ? t`Search for stickers...`
            : t`Search for emojis...`
        }
        value={filter()}
        onInput={(e) => setFilter(e.currentTarget.value)}
        class={searchBar}
      />
      <Row gap={"none"} class={compositionContent()}>
        <Show when={props.kind === "custom"}>
          <div
            ref={serverScrollTargetElement}
            use:invisibleScrollable={{
              class: scrollContainer({ component: "serverRail" }),
            }}
          >
            <VirtualContainer
              items={[
                // (Stoat's: favourites and the most used ones first)
                ...listed()
                  .filter((item): item is Item & { t: 3 } => item.t === 3)
                  .map(
                    (item) =>
                      ({
                        type: "section",
                        id: item.id,
                        symbol: item.symbol ?? "mood",
                        fill: !!item.fill,
                      }) as SidebarSection,
                  ),
                ...emojiServers(),
              ]}
              scrollTarget={serverScrollTargetElement}
              itemSize={{ height: 40 }}
            >
              {(props) => (
                <ServerItem
                  style={props.style}
                  tabIndex={props.tabIndex}
                  item={props.item}
                  onClick={() => {
                    setFilter("");
                    const asSection = props.item as SidebarSection;
                    const isSection = asSection.type === "section";
                    const asServer = props.item as Server;

                    const idx = items().findIndex((item) => {
                      if (isSection) {
                        return item.t === 3 && item.id === asSection.id;
                      }
                      return item.t === 0 && item.server.id === asServer.id;
                    });
                    if (idx !== -1 && emojiScrollTargetElement) {
                      emojiScrollTargetElement.scrollTop =
                        Math.floor(idx / colCount()) * cell;
                    }
                  }}
                />
              )}
            </VirtualContainer>
          </div>
        </Show>

        <EmojiListColumn>
          <div
            ref={emojiScrollTargetElement}
            use:invisibleScrollable={{
              class: scrollContainer({ component: "emoji" }),
            }}
          >
            <VirtualContainer
              items={items()}
              scrollTarget={emojiScrollTargetElement}
              itemSize={{ height: cell, width: cell }}
              crossAxisCount={colCount}
            >
              {EmojiItem}
            </VirtualContainer>
          </div>

          <Show when={props.kind === "custom" && !emojiServers().length}>
            <Empty>
              <Trans>
                None of your servers has stickers yet. Server owners add them in
                the server settings, under Emojis.
              </Trans>
            </Empty>
          </Show>

          <EmojiPreviewBar>
            <Show when={hoveredItem()}>
              {(item) => (
                <>
                  <Row align gap="sm" style={{ flex: 1, "min-width": 0 }}>
                    <PreviewEmoji>
                      <Switch>
                        <Match when={item().t === 2}>
                          <img
                            src={(item() as Item & { t: 2 }).emoji.url}
                            alt={`:${(item() as Item & { t: 2 }).emoji.name}:`}
                          />
                        </Match>
                        <Match when={item().t === 4}>
                          <UnicodeEmoji
                            emoji={(item() as Item & { t: 4 }).text}
                            pack={settings.getValue("appearance:unicode_emoji")}
                          />
                        </Match>
                      </Switch>
                    </PreviewEmoji>
                    <div>
                      <PreviewName>
                        <Switch>
                          <Match when={item().t === 2}>
                            <Row align gap="sm">
                              <Show
                                when={(item() as Item & { t: 2 }).favourited}
                              >
                                <Symbol fill={true}>star</Symbol>
                              </Show>
                              <span>
                                :{(item() as Item & { t: 2 }).emoji.name}:
                              </span>
                            </Row>
                          </Match>
                          <Match when={item().t === 4}>
                            <Row align gap="sm">
                              <Show
                                when={(item() as Item & { t: 4 }).favourited}
                              >
                                <Symbol fill={true}>star</Symbol>
                              </Show>
                              <span>:{(item() as Item & { t: 4 }).name}:</span>
                            </Row>
                          </Match>
                        </Switch>
                      </PreviewName>
                      <Show when={item().t === 2}>
                        <PreviewFrom>
                          <Trans>from </Trans>
                          <strong>
                            {(() => {
                              const parent = (item() as Item & { t: 2 }).emoji
                                .parent;
                              return parent.type === "Server"
                                ? (client().servers.get(parent.id)?.name ??
                                    t`Unknown Server`)
                                : t`Unknown Server`;
                            })()}
                          </strong>
                        </PreviewFrom>
                      </Show>
                    </div>
                  </Row>

                  {/* Extracted Server Avatar logic */}
                  <Show
                    when={
                      item().t === 2 &&
                      (item() as Item & { t: 2 }).emoji.parent.type === "Server"
                    }
                  >
                    {(() => {
                      const parent = (item() as Item & { t: 2 }).emoji.parent;

                      const server =
                        parent.type === "Server"
                          ? client().servers.get(parent.id)
                          : null;

                      return (
                        <Avatar
                          size={24}
                          src={server?.animatedIconURL}
                          fallback={server?.name ?? ""}
                        />
                      );
                    })()}
                  </Show>
                </>
              )}
            </Show>
          </EmojiPreviewBar>
        </EmojiListColumn>
      </Row>
    </Stack>
  );
}

const Stack = styled("div", {
  base: {
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    gap: "var(--gap-md)",
  },
});

const searchBar = css({
  paddingInline: "var(--gap-md)",
});

const scrollContainer = cva({
  base: {},
  variants: {
    component: {
      serverRail: {
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        width: "40px",
        gap: "var(--gap-sm)",
      },
      emoji: {
        flexGrow: 1,
      },
    },
  },
});

type SidebarSection = {
  type: "section";
  id: string;
  symbol: string;
  fill: boolean;
};

const ServerItem = (props: {
  style: unknown;
  tabIndex: number;
  item: Server | SidebarSection;
  onClick: (e: MouseEvent) => void;
}) => {
  const asSection = () => props.item as SidebarSection;
  const asServer = () => props.item as Server;
  const isSection = () => asSection().type === "section";

  return (
    <ServerOption
      style={props.style as never}
      tabIndex={props.tabIndex}
      role="listitem"
      onClick={(e) => {
        e.stopPropagation();
        props.onClick(e);
      }}
    >
      <Show
        when={isSection()}
        fallback={
          <Avatar
            size={32}
            src={asServer().animatedIconURL}
            fallback={asServer().name}
          />
        }
      >
        <Symbol fill={asSection().fill} size={32}>
          {asSection().symbol}
        </Symbol>
      </Show>
    </ServerOption>
  );
};

const ServerOption = styled("div", {
  base: {
    width: "100%",
    cursor: "pointer",
    display: "flex",
    justifyContent: "center",
  },
});

const EmojiPreviewBar = styled("div", {
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "var(--gap-xs) var(--gap-md)",
    minHeight: "64px",
    flexShrink: 0,
    gap: "var(--gap-sm)",
  },
});

const Empty = styled("div", {
  base: {
    padding: "var(--gap-lg)",
    textAlign: "center",
    fontSize: "0.875rem",
    color: "var(--colour-foreground-muted)",
  },
});

const EmojiListColumn = styled("div", {
  base: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
});

/** Konkord: big enough to see the sticker (was 24px) */
const PreviewEmoji = styled("div", {
  base: {
    width: "56px",
    height: "56px",
    flexShrink: 0,
    "--emoji-size": "56px",

    "& img": {
      width: "100%",
      height: "100%",
      objectFit: "contain",
    },
  },
});

const PreviewName = styled("span", {
  base: {
    display: "block",
    fontSize: "0.875rem",
    fontWeight: 600,
    color: "var(--colour-foreground)",
    lineHeight: 1.2,
  },
});

const PreviewFrom = styled("span", {
  base: {
    display: "block",
    fontSize: "0.75rem",
    color: "var(--colour-foreground-muted)",
    marginTop: "1px",

    "& strong": {
      color: "var(--colour-foreground-secondary)",
      fontWeight: 500,
    },
  },
});

const EmojiItem = (props: { style: unknown; tabIndex: number; item: Item }) => {
  const { settings, favourites } = useState();
  const { onTextReplacement } = useContext(CompositionMediaPickerContext);

  // Debounce usage tracking to prevent spamclicks from counting as use
  const debouncedRecordUse = debounce(
    (id: string) => favourites.recordUse(id),
    1000,
  );

  return (
    <EmojiOption
      style={props.style as never}
      type={props.item.t}
      tabIndex={props.tabIndex}
      role="listitem"
      onClick={(e) => {
        if (props.item.t === 2) {
          // Toggle favourability if alt is held down.
          if (e.altKey) {
            favourites.toggleEmoji(props.item.emoji.id);
            return;
          }
          onTextReplacement(`:${props.item.emoji.id}:`);
          debouncedRecordUse(props.item.emoji.id);
        }

        if (props.item.t === 4) {
          // Toggle favourability if alt is held down.
          if (e.altKey) {
            favourites.toggleEmoji(props.item.name);
            return;
          }
          onTextReplacement(
            `${UNICODE_EMOJI_PACK_PUA[settings.getValue("appearance:unicode_emoji")!] ?? ""}${isRegionalIndicator(props.item.text) ? UNICODE_ZWNJ + props.item.text : props.item.text}`,
          );
          debouncedRecordUse(props.item.name);
        }
      }}
      onMouseEnter={() => {
        if (props.item.t === 2 || props.item.t === 4)
          setHoveredItem(props.item);
      }}
    >
      <Switch>
        <Match when={props.item.t === 0}>
          <ServerHeader server={(props.item as Item & { t: 0 }).server} />
        </Match>
        <Match when={props.item.t === 2}>
          <Ripple />
          <Show keyed when={(props.item as Item & { t: 2 }).emoji.id}>
            <img
              use:floating={{
                contextMenu: () => (
                  <EmojiContextMenu
                    id={(props.item as Item & { t: 2 }).emoji.id}
                  />
                ),
              }}
              src={(props.item as Item & { t: 2 }).emoji.url}
              alt={`:${(props.item as Item & { t: 2 }).emoji.name}:`}
            />
          </Show>
        </Match>
        <Match when={props.item.t === 3}>
          <Row align>
            <Show when={(props.item as Item & { t: 3 }).symbol}>
              <Symbol fill={(props.item as Item & { t: 3 }).fill}>
                {(props.item as Item & { t: 3 }).symbol}
              </Symbol>
            </Show>
            <span>{(props.item as Item & { t: 3 }).title}</span>
          </Row>
        </Match>
        <Match when={props.item.t === 4}>
          <Ripple />
          <Show keyed when={(props.item as Item & { t: 4 }).text}>
            <span
              use:floating={{
                contextMenu: () => (
                  <EmojiContextMenu id={(props.item as Item & { t: 4 }).name} />
                ),
              }}
            >
              <UnicodeEmoji
                emoji={(props.item as Item & { t: 4 }).text}
                pack={settings.getValue("appearance:unicode_emoji")}
              />
            </span>
          </Show>
        </Match>
      </Switch>
    </EmojiOption>
  );
};

const EmojiOption = styled("div", {
  base: {},
  variants: {
    type: {
      0: {},
      1: {},
      2: {},
      3: {},
      4: {},
    },
  },
  compoundVariants: [
    {
      type: [0, 3],
      css: {
        position: "absolute",
        left: 0,
        width: "100% !important",
        display: "flex",
        alignItems: "center",
        paddingInline: "var(--gap-md)",
        zIndex: 1,
      },
    },
    {
      type: [2, 4],
      css: {
        width: "100%",
        cursor: "pointer",
        position: "relative",
        padding: "var(--gap-sm)",
        borderRadius: "var(--borderRadius-sm)",

        "--emoji-size": "100%",
        "& img": {
          width: "100%",
          height: "100%",
          objectFit: "contain",
        },
      },
    },
  ],
});

function ServerHeader(props: { server: Server }) {
  return (
    <Row align>
      <Avatar
        size={24}
        src={props.server.animatedIconURL}
        fallback={props.server.name}
      />
      <span>{props.server.name}</span>
    </Row>
  );
}
