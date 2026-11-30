import { Show } from "solid-js";

import { KonkordGlyph } from "@revolt/ui/components/design/KonkordGlyph";

/**
 * Konkord: where a call's voice goes, by the call controls and voice
 * channels: gold on our server in Brazil, grey on Stoat's in Europe (a
 * server not set up for Konkord, or ours being down for a moment)
 *
 * Only Konkord groups show it. A group created in Stoat's app
 * uses Stoat's voice server for everyone, and shows nothing.
 */
export type VoiceRoute = "konkord" | "stoat" | "fallback";

const TOOLTIPS: Record<Exclude<VoiceRoute, "stoat">, string> = {
  konkord: "Servidor do Konkordh: voz no Brasil, com pouco atraso",
  fallback:
    "O servidor do Konkordh está fora do ar agora: a voz passa pelo Stoat (Europa) até ele voltar",
};

export function KonkordVoiceBadge(props: { route: VoiceRoute; size?: number }) {
  return (
    <Show when={props.route !== "stoat"}>
      <span
        style={{ display: "inline-flex", "flex-shrink": 0 }}
        use:floating={{
          tooltip: {
            placement: "top",
            content: TOOLTIPS[props.route as Exclude<VoiceRoute, "stoat">],
          },
        }}
      >
        <KonkordGlyph
          size={props.size ?? 16}
          tone={props.route === "konkord" ? "gold" : "grey"}
        />
      </span>
    </Show>
  );
}
