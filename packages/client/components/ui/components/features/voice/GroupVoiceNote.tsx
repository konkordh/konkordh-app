import { Show, createSignal } from "solid-js";

import { css } from "styled-system/css";

import { useClient } from "@revolt/client";
import { konkordVoice } from "@revolt/rtc";
import { groupStillNew } from "@revolt/rtc/konkordGroups";
import { inviteRobot } from "@revolt/rtc/robots";
import { KonkordGlyph } from "@revolt/ui/components/design/KonkordGlyph";

/**
 * Konkord: which voice server a group's calls use, where a group is created
 * or edited: a group created in Konkordh is a Konkordh group,
 * its calls always on our server; a group created in Stoat's app is a Stoat
 * group, its calls always on Stoat's, for everyone in it.
 * @param creating the group is being created here (it will be a Konkordh group)
 * @param serverId the group being edited
 * @param owner whoever looks is its owner (a new group whose marking failed
 * can be marked again while it is new)
 */
export function GroupVoiceNote(props: {
  creating?: boolean;
  serverId?: string;
  owner?: boolean;
}) {
  const client = useClient();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const ours = () => props.creating || konkordVoice.enabled(props.serverId);

  return (
    <div class={box} data-group-voice={ours() ? "konkordh" : "stoat"}>
      <Show
        when={ours()}
        fallback={
          <>
            <span class={text}>
              <strong>Grupo do Stoat.</strong> As calls deste grupo usam o
              servidor de voz do Stoat, para todo mundo: quem entra pelo
              Konkordh e quem entra pelo app do Stoat fica na mesma call. Só os
              grupos criados no Konkordh usam o servidor de voz do Konkordh.
            </span>
            <Show
              when={
                props.owner && props.serverId && groupStillNew(props.serverId)
              }
            >
              <button
                type="button"
                class={button}
                disabled={busy()}
                onClick={async () => {
                  setBusy(true);
                  setFailed(false);
                  const ok = await konkordVoice.registerGroup(props.serverId!);
                  if (ok)
                    void inviteRobot(client().api as never, props.serverId!);
                  setBusy(false);
                  setFailed(!ok);
                }}
              >
                Usar o servidor de voz do Konkordh
              </button>
              <Show when={failed()}>
                <span class={text}>
                  Não deu agora. Confira a internet e tente de novo.
                </span>
              </Show>
            </Show>
          </>
        }
      >
        <KonkordGlyph size={20} tone="gold" />
        <span class={text}>
          <strong>Grupo do Konkordh.</strong>{" "}
          {props.creating
            ? "As calls deste grupo vão usar o servidor de voz do Konkordh (no Brasil, com transmissão de tela em alta qualidade)."
            : "As calls deste grupo usam o servidor de voz do Konkordh (no Brasil, com transmissão de tela em alta qualidade)."}{" "}
          Quem usa o app do Stoat precisa abrir o Konkordh (mesmo login) para
          entrar nelas.
        </span>
      </Show>
    </div>
  );
}

const box = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
  padding: "10px 12px",
  borderRadius: "8px",
  background: "var(--md-sys-color-surface-container-high)",
  color: "var(--md-sys-color-on-surface)",
});

const text = css({
  flex: "1 1 220px",
  fontSize: "13px",
  lineHeight: "1.4",
});

const button = css({
  padding: "6px 12px",
  borderRadius: "6px",
  border: "none",
  cursor: "pointer",
  background: "var(--md-sys-color-primary)",
  color: "var(--md-sys-color-on-primary)",
  "&:disabled": { opacity: 0.6, cursor: "default" },
});
