import { type JSX, For, Show, createSignal } from "solid-js";
import { Dynamic } from "solid-js/web";

import { Trans } from "@lingui/solid/macro";
import { css, cva } from "styled-system/css";
import { styled } from "styled-system/jsx";

import {
  KONKORDH_GROUP,
  useOpenKonkordhChannel,
} from "@revolt/app/interface/settings/user/konkordhGroup";
import { IS_DEV, useClient } from "@revolt/client";
import { useModals } from "@revolt/modal";
import { useNavigate } from "@revolt/routing";
import type { HomeBlock } from "@revolt/state/stores/homeLayout";
import {
  Button,
  CategoryButton,
  Header,
  PhotosOnHover,
  Symbol,
  main,
} from "@revolt/ui";

import { HeaderIcon } from "./common/CommonHeader";
import { ActiveNow, GamesBlock, OnlineBlock } from "./home/Activity";
import {
  Customise,
  FavoritesBlock,
  Greeting,
  MyWeekBlock,
  YouBlock,
  useHomeLayout,
} from "./home/Blocks";

/**
 * Base layout of the home page (i.e. the header/background)
 */
const Base = styled("div", {
  base: {
    width: "100%",
    display: "flex",
    flexDirection: "column",

    color: "var(--md-sys-color-on-surface)",
  },
});

const hairline =
  "1px solid color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent)";

/**
 * Konkord: activity on the left, friends playing now on the right
 */
const layoutStyle = cva({
  base: {
    ...main.raw(),
    flexDirection: "row",
    paddingInline: 0,
  },
});

const feed = css({
  flexGrow: 1,
  minWidth: 0,
  overflowY: "auto",
  padding: "28px 28px 28px 32px",
  // Konkord: thin scroll bars in the theme's colours (a native grey one
  // showed in a small window; set here, not for every element: these
  // properties switch off the rules that hide other lists' bars)
  scrollbarWidth: "thin",
  scrollbarColor: "var(--md-sys-color-outline-variant) transparent",
});

const side = css({
  width: "340px",
  flexShrink: 0,
  padding: "16px",
  overflowY: "auto",
  scrollbarWidth: "thin",
  scrollbarColor: "var(--md-sys-color-outline-variant) transparent",
  borderLeft: hairline,
  "@media (max-width: 1100px)": {
    display: "none",
  },
});

/**
 * Shortcuts under the activity
 */
const Shortcuts = styled("div", {
  base: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
    gap: "8px",
    marginTop: "32px",
    // the shortcuts may be the first block now
    "&:first-child": { marginTop: "20px" },
  },
});

/**
 * Konkord: shortcuts (a block of the Home page)
 */
function ShortcutsBlock() {
  const { openModal } = useModals();
  const client = useClient();
  const openKonkordh = useOpenKonkordhChannel();

  return (
    <Shortcuts data-home-block="shortcuts">
      {/* Konkord: someone who isn't
          in the Konkordh group (came by the Android app, or from Stoat)
          gets there in one click: its invite, then #boas-vindas */}
      <Show when={!client()?.servers.get(KONKORDH_GROUP.server)}>
        <CategoryButton
          onClick={() => openKonkordh(KONKORDH_GROUP.welcome)}
          icon={<Symbol fill>waving_hand</Symbol>}
        >
          <span data-join-konkordh>Entrar no grupo Konkordh</span>
        </CategoryButton>
      </Show>
      <CategoryButton
        onClick={() =>
          openModal({
            type: "create_group_or_server",
            client: client()!,
          })
        }
        icon={<Symbol fill>add_circle</Symbol>}
      >
        <Trans>Create a group or server</Trans>
      </CategoryButton>
      <CategoryButton
        onClick={() => openModal({ type: "add_friend", client: client() })}
        icon={<Symbol fill>person_add</Symbol>}
      >
        <Trans>Add Friend</Trans>
      </CategoryButton>
      {/* Konkord: the shop, one click from the first page */}
      <CategoryButton
        onClick={() =>
          openModal({
            type: "settings",
            config: "user",
            context: { page: "cosmetics" },
          })
        }
        icon={<Symbol fill>auto_awesome</Symbol>}
      >
        <span data-shop-link="home">Loja de personalizações</span>
      </CategoryButton>
      <CategoryButton
        onClick={() => openModal({ type: "settings", config: "user" })}
        icon={<Symbol fill>settings</Symbol>}
      >
        <Trans>Open settings</Trans>
      </CategoryButton>
    </Shortcuts>
  );
}

/**
 * Konkord: the blocks of the main column; which show and in which order is
 * each person's choice ("Customise", see homeLayout.ts)
 */
const BLOCKS: Record<HomeBlock, () => JSX.Element> = {
  games: GamesBlock,
  you: YouBlock,
  myWeek: MyWeekBlock,
  favorites: FavoritesBlock,
  online: OnlineBlock,
  shortcuts: ShortcutsBlock,
};

export function HomePage() {
  const navigate = useNavigate();
  const [layout] = useHomeLayout();
  const [editing, setEditing] = createSignal(false);

  const shown = () =>
    layout().order.filter((id) => !layout().hidden.includes(id));

  return (
    <Base>
      <Header placement="primary">
        <HeaderIcon>
          <Symbol size={22} fill>
            home
          </Symbol>
        </HeaderIcon>
        <Trans>Home</Trans>
      </Header>
      {/* Konkord: ourselves, our week, friends' activity and a few shortcuts
          instead of the Stoat links (Lounge, donations and Discover stay in
          their places) */}
      <PhotosOnHover.Provider value={true}>
        <div class={layoutStyle()}>
          <div class={feed}>
            <Greeting
              editing={editing()}
              onEdit={() => setEditing((now) => !now)}
            />
            <Show when={editing()}>
              <Customise onClose={() => setEditing(false)} />
            </Show>
            <For each={shown()}>
              {(id) => <Dynamic component={BLOCKS[id]} />}
            </For>
            <Show when={IS_DEV}>
              <Button onPress={() => navigate("/dev")}>
                <Trans>Open development page</Trans>
              </Button>
            </Show>
          </div>
          <Show when={!layout().hidden.includes("activeNow")}>
            <aside class={side}>
              <ActiveNow />
            </aside>
          </Show>
        </div>
      </PhotosOnHover.Provider>
    </Base>
  );
}
