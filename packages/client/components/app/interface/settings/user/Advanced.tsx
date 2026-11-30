import { Trans } from "@lingui/solid/macro";
import { css } from "styled-system/css";

import { forgetMyGames } from "@revolt/rtc/friendsActivity";
import { useState } from "@revolt/state";
import { Checkbox, Column } from "@revolt/ui";

import { DiagnosticsSettings } from "./Diagnostics";

/**
 * Advanced settings
 *
 * Konkord: only what does something stays on this page, in three
 * blocks: diagnostics, our games and the options for developers. Gone from
 * it: Stoat's experiments (two placeholders, "not available yet"), the
 * shortcuts to Stoat's own admin panel (only Stoat's staff gets in; see
 * Settings.ts) and the compact mode, which is about how messages look and
 * went to Appearance.
 */
export default function AdvancedSettings() {
  const state = useState();

  return (
    <Column gap="xl">
      {/* Konkord: see rtc/errorReports.ts */}
      <DiagnosticsSettings />
      {/* Konkord: our games, counted in our week and shown to friends
          (desktop app); here and not on the Home card */}
      <div class={section} data-settings-games>
        <strong>Seus jogos</strong>
        <Checkbox
          checked={state.settings.getValue("konkord:share_activity")}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            state.settings.setValue("konkord:share_activity", on);
            // Konkord: only here, by the user's hand (see forgetMyGames)
            if (!on) forgetMyGames();
          }}
        >
          <Trans>Show friends the game I'm playing</Trans>
        </Checkbox>
        <span class={hint}>
          Ligado, o app do computador conta o tempo de cada jogo na sua semana
          (no Início) e seus amigos veem o que você está jogando. Desligado,
          nada é contado e o que já foi guardado é apagado.
        </span>
      </div>
      <div class={section} data-settings-developer>
        <strong>Para desenvolvedores</strong>
        <span class={hint}>
          Opções técnicas. Para usar o app no dia a dia, pode deixar tudo
          desligado.
        </span>
        <Checkbox
          checked={state.settings.getValue("advanced:copy_id")}
          onChange={(e) =>
            state.settings.setValue("advanced:copy_id", e.currentTarget.checked)
          }
        >
          <Trans>Show 'copy ID' in context menus</Trans>
        </Checkbox>
        <span class={hint}>
          Ao clicar com o botão direito em um servidor, canal, pessoa ou
          mensagem, aparece "Copiar ID": o código que identifica aquilo.
        </span>
        {/* Konkord: developer numbers for streams, off for everyone else */}
        <Checkbox
          checked={state.settings.getValue("advanced:konkord_dev")}
          onChange={(e) =>
            state.settings.setValue(
              "advanced:konkord_dev",
              e.currentTarget.checked,
            )
          }
        >
          Mostrar números técnicos da live
        </Checkbox>
        <span class={hint}>
          Nas estatísticas da live aparecem também resolução, taxa de dados,
          codificador e perda; na sua própria live, o quanto ela pesa neste
          computador.
        </span>
      </div>
    </Column>
  );
}

const section = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "6px",
});

const hint = css({
  display: "block",
  fontSize: "13px",
  color: "color-mix(in srgb, var(--md-sys-color-on-surface) 70%, transparent)",
});
