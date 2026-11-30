import {
  type JSX,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  untrack,
} from "solid-js";

import { css, cva } from "styled-system/css";

import { ColourWheel } from "@revolt/ui/components/design/ColourWheel";
import { Slider } from "@revolt/ui/components/design/Slider";

import {
  type Decoration,
  type Ornament,
  type Palette,
  type PhotoLook,
  AMOUNTS,
  COLOUR2,
  COLOURS,
  DEFAULT_ORNAMENT,
  DEFAULT_PHOTO,
  EFFECTS,
  GLOWS,
  LOOKS,
  PALETTES,
  PHOTO_FILTERS,
  RINGS,
  SPEEDS,
  THICKNESSES,
  canFilter,
  drawDecorated,
  effectColouring,
  effectColours,
  hasOrnament,
  isAnimated,
  isPlainPhoto,
  photoReach,
  ringColouring,
} from "./effects";
import { type Source, effectTime, frameAt, isAnimatedSource } from "./source";

/** where the thumbnails are drawn in the loop (most effects are visible) */
const THUMB_T = 0.3;
const THUMB_PX = 52;

type Tab = "look" | "ring" | "effect" | "photo";

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Konkord: dress up a round picture: a ready-made look, a frame (with its
 * colours, thickness, glow and, on crown / ears / wings, where the ornament
 * sits), an effect with colours of its own, and the photo itself (zoom,
 * position, filter, light). Live preview, big and at the sizes it shows.
 */
export function DecoratePanel(props: {
  source: Source;
  decoration: Decoration;
  onChange: (decoration: Decoration) => void;
  /** the photo under the current frame is not known (see DecorateStart) */
  noOriginal?: boolean;
}) {
  let canvas!: HTMLCanvasElement;
  let profile!: HTMLCanvasElement;
  let chat!: HTMLCanvasElement;
  let frame = 0;
  // the first tab only (where the picture starts)
  const [tab, setTab] = createSignal<Tab>(
    untrack(() =>
      props.noOriginal
        ? "photo"
        : props.decoration.ring !== "none"
          ? "ring"
          : "look",
    ),
  );
  /** what dragging on the preview moves, when both can */
  const [moving, setMoving] = createSignal<"ornament" | "photo">("ornament");

  createEffect(() => {
    const context = canvas.getContext("2d")!;
    const minis = [profile, chat].map((mini) => {
      const c = mini.getContext("2d")!;
      c.imageSmoothingQuality = "high";
      return [mini, c] as const;
    });
    const decoration = props.decoration;
    const source = props.source;
    const animated = isAnimated(decoration) || isAnimatedSource(source);
    cancelAnimationFrame(frame);
    const draw = (now: number) => {
      drawDecorated(
        context,
        frameAt(source, now),
        canvas.width,
        effectTime(source, decoration, now),
        decoration,
      );
      for (const [mini, c] of minis) {
        c.clearRect(0, 0, mini.width, mini.height);
        c.drawImage(canvas, 0, 0, mini.width, mini.height);
      }
      if (animated) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  });
  onCleanup(() => cancelAnimationFrame(frame));

  const d = () => props.decoration;
  const set = (change: Partial<Decoration>) =>
    props.onChange({ ...props.decoration, ...change });

  const photo = (): PhotoLook => d().photo ?? DEFAULT_PHOTO;
  const ornament = (): Ornament => d().ornament ?? DEFAULT_ORNAMENT;
  const setPhoto = (change: Partial<PhotoLook>) => {
    const next = { ...photo(), ...change };
    // zooming out pulls a moved photo back so it still covers everything
    const reach = photoReach(next.zoom);
    next.x = clamp(next.x, -reach, reach);
    next.y = clamp(next.y, -reach, reach);
    set({ photo: isPlainPhoto(next) ? undefined : next });
  };
  const setOrnament = (change: Partial<Ornament>) =>
    set({ ornament: { ...ornament(), ...change } });

  const withOrnament = () => hasOrnament(d());
  const canMovePhoto = () => photo().zoom > 1;
  /** what the preview moves now: null when nothing can move */
  const target = () =>
    withOrnament() && (moving() === "ornament" || !canMovePhoto())
      ? "ornament"
      : canMovePhoto()
        ? "photo"
        : null;

  // dragging on the preview moves the ornament or the photo; the wheel
  // resizes the ornament or zooms the photo
  let drag: {
    x: number;
    y: number;
    what: "ornament" | "photo";
    from: { x: number; y: number };
  } | null = null;
  const onPointerDown = (event: PointerEvent) => {
    const what = target();
    if (!what || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    const from = what === "ornament" ? ornament() : photo();
    drag = { x: event.clientX, y: event.clientY, what, from: { ...from } };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag) return;
    const box = canvas.getBoundingClientRect();
    const dx = (event.clientX - drag.x) / box.width;
    const dy = (event.clientY - drag.y) / box.height;
    if (drag.what === "ornament")
      setOrnament({
        x: clamp(drag.from.x + dx, -0.5, 0.5),
        y: clamp(drag.from.y + dy, -0.5, 0.5),
      });
    else setPhoto({ x: drag.from.x + dx, y: drag.from.y + dy });
  };
  const onPointerUp = () => (drag = null);
  const onWheel = (event: WheelEvent) => {
    const what =
      withOrnament() && moving() === "ornament" ? "ornament" : "photo";
    event.preventDefault();
    const step = -Math.sign(event.deltaY) * 0.05;
    if (what === "ornament")
      setOrnament({ scale: clamp(ornament().scale + step, 0.4, 2) });
    else setPhoto({ zoom: clamp(photo().zoom + step, 1, 3) });
  };

  const ring = () => RINGS.find((r) => r.id === d().ring);
  const ringMoves = () => ring()?.animated ?? false;
  const effectOn = () => d().effect !== "none";
  const anyMotion = () => isAnimated(d());

  const reset = () =>
    props.onChange({
      ring: "none",
      effect: "none",
      colour: d().colour,
      colour2: d().colour2,
    });

  return (
    <div class={layout}>
      <div class={stage}>
        <canvas
          ref={canvas}
          width={320}
          height={320}
          class={preview({ grab: !!target() })}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
        />
        <div class={sizes}>
          <figure class={size}>
            <canvas ref={profile} width={128} height={128} class={miniBig} />
            <figcaption>Perfil</figcaption>
          </figure>
          <figure class={size}>
            <canvas ref={chat} width={64} height={64} class={miniSmall} />
            <figcaption>Chat</figcaption>
          </figure>
        </div>
        <Show when={withOrnament() && canMovePhoto()}>
          <div class={segmented}>
            <Segment
              on={moving() === "ornament"}
              onClick={() => setMoving("ornament")}
            >
              Mover enfeite
            </Segment>
            <Segment
              on={moving() === "photo"}
              onClick={() => setMoving("photo")}
            >
              Mover foto
            </Segment>
          </div>
        </Show>
        <span class={hint}>
          {target() === "ornament"
            ? "Arraste o enfeite na prévia. Roda do mouse muda o tamanho."
            : target() === "photo"
              ? "Arraste a foto na prévia. Roda do mouse aproxima."
              : "Roda do mouse na prévia aproxima a foto."}
        </span>
        <button type="button" class={textButton} onClick={reset}>
          Tirar tudo
        </button>
      </div>

      <div class={controls}>
        <Show when={props.noOriginal}>
          <div class={banner}>
            <span>
              Esta foto foi salva sem a original guardada (antes desta versão ou
              em outro aparelho). Se ela já tem uma moldura gravada, dá para
              cortar a borda aproximando a foto, ou enviar a foto de novo.
            </span>
            <button
              type="button"
              class={textButton}
              onClick={() => {
                setTab("photo");
                // our thickest frames reach ~12% in from the edge
                setPhoto({ zoom: Math.max(photo().zoom, 1.25), x: 0, y: 0 });
              }}
            >
              Cortar borda
            </button>
          </div>
        </Show>

        <div class={segmented} role="tablist">
          <For
            each={
              [
                ["look", "Modelos"],
                ["ring", "Moldura"],
                ["effect", "Efeito"],
                ["photo", "Foto"],
              ] as [Tab, string][]
            }
          >
            {([id, label]) => (
              <Segment role="tab" on={tab() === id} onClick={() => setTab(id)}>
                {label}
              </Segment>
            )}
          </For>
        </div>

        <div class={grid} role="tabpanel">
          <Show when={tab() === "look"}>
            <For each={LOOKS}>
              {(look) => (
                <Tile
                  label={look.label}
                  on={
                    d().ring === look.look.ring &&
                    d().effect === look.look.effect &&
                    d().colour === look.look.colour &&
                    d().colour2 === look.look.colour2
                  }
                  onPick={() =>
                    set({
                      palette: "custom",
                      reverse: false,
                      amount: undefined,
                      glow: undefined,
                      thickness: undefined,
                      ornament: undefined,
                      // the effect gets the look's colours as its own
                      effectColour: look.look.colour,
                      effectColour2: look.look.colour2,
                      effectPalette: "custom",
                      ...look.look,
                    })
                  }
                  source={props.source}
                  decoration={{
                    ring: "none",
                    effect: "none",
                    colour: "#ffffff",
                    palette: "custom",
                    effectPalette: "custom",
                    ...look.look,
                  }}
                />
              )}
            </For>
          </Show>
          <Show when={tab() === "ring"}>
            <For each={RINGS}>
              {(item) => (
                <Tile
                  label={item.label}
                  on={d().ring === item.id}
                  onPick={() => set({ ring: item.id })}
                  source={props.source}
                  decoration={{
                    ring: item.id,
                    effect: "none",
                    colour: d().colour,
                    colour2: d().colour2,
                    palette: d().palette,
                    thickness: d().thickness,
                  }}
                />
              )}
            </For>
          </Show>
          <Show when={tab() === "effect"}>
            <For each={EFFECTS}>
              {(item) => (
                <Tile
                  label={item.label}
                  on={d().effect === item.id}
                  onPick={() =>
                    // from now on the effect's colours are its own (changing
                    // the frame's no longer changes them)
                    set({
                      effect: item.id,
                      effectColour: effectColours(d()).colour,
                      effectColour2: effectColours(d()).colour2,
                      effectPalette: effectColours(d()).palette,
                    })
                  }
                  source={props.source}
                  decoration={{
                    ring: "none",
                    effect: item.id,
                    colour: d().colour,
                    ...pick(effectColours(d())),
                    amount: d().amount,
                  }}
                />
              )}
            </For>
          </Show>
          <Show when={tab() === "photo"}>
            <Show
              when={canFilter}
              fallback={
                <span class={hint}>
                  Este navegador não aplica filtros na foto; o zoom funciona.
                </span>
              }
            >
              <For each={PHOTO_FILTERS}>
                {(filter) => (
                  <Tile
                    label={filter.label}
                    on={photo().filter === filter.id}
                    onPick={() => setPhoto({ filter: filter.id })}
                    source={props.source}
                    decoration={{
                      ring: "none",
                      effect: "none",
                      colour: d().colour,
                      photo: { ...photo(), filter: filter.id },
                    }}
                  />
                )}
              </For>
            </Show>
          </Show>
        </div>

        <div class={settings}>
          <Show when={tab() === "look"}>
            <span class={hint}>
              Um modelo escolhe moldura, efeito e cores juntos. Depois dá para
              mudar cada parte nas outras abas.
            </span>
          </Show>

          <Show when={tab() === "ring"}>
            <Show
              when={d().ring !== "none"}
              fallback={<span class={hint}>Sem moldura.</span>}
            >
              <Colours
                colouring={ringColouring(d())}
                palette={d().palette}
                colour={d().colour}
                colour2={d().colour2 ?? COLOUR2}
                onChange={set}
              />
              <Field label="Espessura">
                <Choices
                  list={THICKNESSES}
                  value={d().thickness ?? "thin"}
                  onPick={(thickness) => set({ thickness })}
                />
              </Field>
              <Field label="Brilho em volta">
                <Choices
                  list={GLOWS}
                  value={d().glow ?? "off"}
                  onPick={(glow) => set({ glow })}
                />
              </Field>
              <Show when={withOrnament()}>
                <Field label="Tamanho do enfeite">
                  <Range
                    value={Math.round(ornament().scale * 100)}
                    min={40}
                    max={200}
                    unit="%"
                    onInput={(value) => setOrnament({ scale: value / 100 })}
                  />
                </Field>
                <Field label="Girar enfeite">
                  <Range
                    value={Math.round(ornament().angle)}
                    min={-180}
                    max={180}
                    unit="°"
                    onInput={(angle) => setOrnament({ angle })}
                  />
                </Field>
                <Field label="">
                  <button
                    type="button"
                    class={textButton}
                    disabled={!d().ornament}
                    onClick={() => set({ ornament: undefined })}
                  >
                    Voltar enfeite ao lugar
                  </button>
                </Field>
              </Show>
              <Show when={ringMoves()}>
                <Field label="Sentido">
                  <div class={segmented}>
                    <Segment
                      on={!d().reverse}
                      onClick={() => set({ reverse: false })}
                    >
                      Horário
                    </Segment>
                    <Segment
                      on={!!d().reverse}
                      onClick={() => set({ reverse: true })}
                    >
                      Anti-horário
                    </Segment>
                  </div>
                </Field>
              </Show>
            </Show>
          </Show>

          <Show when={tab() === "effect"}>
            <Show
              when={effectOn()}
              fallback={<span class={hint}>Sem efeito.</span>}
            >
              <Colours
                colouring={effectColouring(d())}
                {...effectColours(d())}
                onChange={(change) =>
                  set({
                    effectColour: change.colour ?? effectColours(d()).colour,
                    effectColour2: change.colour2 ?? effectColours(d()).colour2,
                    effectPalette: change.palette ?? effectColours(d()).palette,
                  })
                }
              />
              <Field label="Quantidade">
                <Choices
                  list={AMOUNTS}
                  value={d().amount ?? "mid"}
                  onPick={(amount) => set({ amount })}
                />
              </Field>
            </Show>
          </Show>

          <Show when={(tab() === "ring" || tab() === "effect") && anyMotion()}>
            <Field label="Velocidade">
              <Choices
                list={SPEEDS}
                value={d().speed ?? "normal"}
                onPick={(speed) => set({ speed })}
              />
            </Field>
          </Show>

          <Show when={tab() === "photo"}>
            <Field label="Aproximar">
              <Range
                value={Math.round(photo().zoom * 100)}
                min={100}
                max={300}
                unit="%"
                onInput={(value) => setPhoto({ zoom: value / 100 })}
              />
            </Field>
            <Show when={canFilter}>
              <Field label="Brilho">
                <Range
                  value={Math.round(photo().brightness * 100)}
                  min={50}
                  max={150}
                  unit="%"
                  onInput={(value) => setPhoto({ brightness: value / 100 })}
                />
              </Field>
              <Field label="Contraste">
                <Range
                  value={Math.round(photo().contrast * 100)}
                  min={50}
                  max={150}
                  unit="%"
                  onInput={(value) => setPhoto({ contrast: value / 100 })}
                />
              </Field>
              <Field label="Cor">
                <Range
                  value={Math.round(photo().saturation * 100)}
                  min={0}
                  max={200}
                  unit="%"
                  onInput={(value) => setPhoto({ saturation: value / 100 })}
                />
              </Field>
            </Show>
            <Field label="">
              <button
                type="button"
                class={textButton}
                disabled={isPlainPhoto(d().photo)}
                onClick={() => set({ photo: undefined })}
              >
                Desfazer ajustes da foto
              </button>
            </Field>
          </Show>

          <span class={note}>
            {isAnimatedSource(props.source)
              ? "A foto continua se mexendo, com a decoração por cima."
              : anyMotion()
                ? "Com moldura ou efeito que se mexe, a foto é salva como GIF (menos cores). Sem movimento, fica em alta qualidade."
                : "Foto parada, salva em alta qualidade."}
          </span>
        </div>
      </div>
    </div>
  );
}

/** only the fields set (so the tile's decoration has no undefined ones) */
function pick(colours: ReturnType<typeof effectColours>): Partial<Decoration> {
  return {
    effectColour: colours.colour,
    effectColour2: colours.colour2,
    effectPalette: colours.palette,
  };
}

/** a name and its controls on one line */
function Field(props: { label: string; children: JSX.Element }) {
  return (
    <>
      <span class={heading}>{props.label}</span>
      <div class={fieldBody}>{props.children}</div>
    </>
  );
}

function Segment(props: {
  on: boolean;
  onClick: () => void;
  role?: JSX.HTMLAttributes<HTMLButtonElement>["role"];
  title?: string;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      role={props.role}
      aria-selected={props.role === "tab" ? props.on : undefined}
      aria-pressed={props.role === "tab" ? undefined : props.on}
      title={props.title}
      class={segment({ on: props.on })}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

function Choices<T extends string>(props: {
  list: { id: T; label: string }[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div class={segmented}>
      <For each={props.list}>
        {(item) => (
          <Segment
            on={props.value === item.id}
            onClick={() => props.onPick(item.id)}
          >
            {item.label}
          </Segment>
        )}
      </For>
    </div>
  );
}

/** a slider that changes the picture while it moves */
function Range(props: {
  value: number;
  min: number;
  max: number;
  unit: string;
  onInput: (value: number) => void;
}) {
  return (
    <div class={rangeRow}>
      <Slider
        class={slider}
        value={props.value}
        min={props.min}
        max={props.max}
        step={1}
        labelFormatter={(value) => `${value}${props.unit}`}
        onInput={(event) => props.onInput(Number(event.currentTarget.value))}
      />
      <span class={rangeValue}>
        {props.value}
        {props.unit}
      </span>
    </div>
  );
}

/**
 * The colours of the frame or of the effect. One with colours of its own
 * (gold, fire, confetti...) keeps them until "Escolher" is picked; any
 * swatch then applies right away.
 */
function Colours(props: {
  colouring: { colours: 1 | 2; own?: "fixed" | "shades" };
  palette?: Palette;
  colour: string;
  colour2: string;
  onChange: (change: {
    colour?: string;
    colour2?: string;
    palette?: Palette;
  }) => void;
}) {
  const custom = () => !props.colouring.own || props.palette === "custom";
  const two = () => custom() && props.colouring.colours === 2;
  return (
    <>
      <Show when={props.colouring.own}>
        <Field label="Cores">
          <div class={segmented}>
            <Segment
              on={!custom()}
              title={
                props.colouring.own === "fixed"
                  ? "As cores dela (ouro, fogo, arco-íris...)"
                  : "Tons feitos a partir de uma cor"
              }
              onClick={() => props.onChange({ palette: "original" })}
            >
              {props.colouring.own === "fixed"
                ? "Cores dela"
                : "Tons automáticos"}
            </Segment>
            <Segment
              on={custom()}
              title="Usar as cores que você escolher"
              onClick={() => props.onChange({ palette: "custom" })}
            >
              Escolher
            </Segment>
          </div>
        </Field>
      </Show>
      <Show when={custom() || props.colouring.own === "shades"}>
        <ColourChoice
          label={
            two()
              ? "Cor 1"
              : props.colouring.own && !custom()
                ? "Cor base"
                : "Cor"
          }
          value={props.colour}
          onChange={(colour) => props.onChange({ colour })}
        />
      </Show>
      <Show when={two()}>
        <ColourChoice
          label="Cor 2"
          value={props.colour2}
          onChange={(colour2) => props.onChange({ colour2 })}
        />
        <Field label="Combinações">
          <div class={row}>
            <For each={PALETTES}>
              {(palette) => (
                <button
                  type="button"
                  aria-label={palette.label}
                  title={palette.label}
                  class={swatch({
                    on:
                      props.colour === palette.colour &&
                      props.colour2 === palette.colour2,
                  })}
                  style={{
                    background: `linear-gradient(135deg, ${palette.colour} 50%, ${palette.colour2} 50%)`,
                  }}
                  onClick={() =>
                    props.onChange({
                      colour: palette.colour,
                      colour2: palette.colour2,
                      palette: "custom",
                    })
                  }
                />
              )}
            </For>
          </div>
        </Field>
      </Show>
    </>
  );
}

/**
 * A colour: the usual swatches, or any colour from the wheel ("Outra cor")
 */
function ColourChoice(props: {
  label: string;
  value: string;
  onChange: (colour: string) => void;
}) {
  const [wheel, setWheel] = createSignal(false);
  const other = () => !COLOURS.includes(props.value);
  return (
    <>
      <Field label={props.label}>
        <div class={row}>
          <For each={COLOURS}>
            {(colour) => (
              <button
                type="button"
                aria-label={colour}
                title={colour}
                class={swatch({ on: props.value === colour })}
                style={{ background: colour }}
                onClick={() => props.onChange(colour)}
              />
            )}
          </For>
          <button
            type="button"
            aria-label="Outra cor"
            aria-expanded={wheel()}
            title="Outra cor"
            class={swatch({ on: other() || wheel(), custom: true })}
            style={other() ? { background: props.value } : undefined}
            onClick={() => setWheel(!wheel())}
          />
        </div>
      </Field>
      <div class={reveal({ open: wheel() })}>
        <Show when={wheel()}>
          <ColourWheel
            value={props.value}
            onChange={(colour) => props.onChange(colour)}
            size={120}
          />
        </Show>
      </div>
    </>
  );
}

/**
 * One choice with a still thumbnail of it on the picture (drawn again only
 * when what it shows changes)
 */
function Tile(props: {
  label: string;
  on: boolean;
  onPick: () => void;
  source: Source;
  decoration: Decoration;
}) {
  let canvas!: HTMLCanvasElement;
  const key = createMemo(() => JSON.stringify(props.decoration));
  createEffect(
    on(key, () =>
      drawDecorated(
        canvas.getContext("2d")!,
        props.source.frames[0],
        canvas.width,
        THUMB_T,
        untrack(() => props.decoration),
      ),
    ),
  );
  return (
    <button
      type="button"
      class={tile({ on: props.on })}
      aria-pressed={props.on}
      title={props.label}
      onClick={() => props.onPick()}
    >
      <canvas
        ref={canvas}
        width={THUMB_PX * 2}
        height={THUMB_PX * 2}
        class={thumb}
      />
      <span class={tileLabel}>{props.label}</span>
    </button>
  );
}

const layout = css({
  display: "flex",
  gap: "var(--gap-lg)",
  width: "min(728px, 100%)",
  flexWrap: "wrap",
  alignItems: "flex-start",
});

const stage = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "var(--gap-sm)",
  width: "196px",
  flexShrink: 0,
  marginInline: "auto",
});

const preview = cva({
  base: {
    width: "184px",
    height: "184px",
    borderRadius: "50%",
    background: "var(--md-sys-color-surface-container-high)",
    boxShadow: "0 6px 24px rgba(0, 0, 0, 0.35)",
    touchAction: "none",
  },
  variants: {
    grab: {
      true: { cursor: "grab", "&:active": { cursor: "grabbing" } },
    },
  },
});

const sizes = css({
  display: "flex",
  alignItems: "flex-end",
  gap: "var(--gap-md)",
});

const size = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "2px",
  margin: 0,
  fontSize: "11px",
  color: "var(--md-sys-color-on-surface-variant)",
});

const miniBig = css({
  width: "64px",
  height: "64px",
  borderRadius: "50%",
  background: "var(--md-sys-color-surface-container-high)",
});

const miniSmall = css({
  width: "32px",
  height: "32px",
  borderRadius: "50%",
  background: "var(--md-sys-color-surface-container-high)",
});

const controls = css({
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-md)",
  flex: 1,
  minWidth: "300px",
});

const banner = css({
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-md)",
  padding: "8px 12px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-tertiary-container)",
  color: "var(--md-sys-color-on-tertiary-container)",
  fontSize: "12px",
  lineHeight: 1.35,
});

const settings = css({
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "center",
  gap: "8px 12px",
  padding: "10px 12px",
  borderRadius: "var(--borderRadius-md)",
  background: "var(--md-sys-color-surface-container)",
});

const heading = css({
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--md-sys-color-on-surface-variant)",
  whiteSpace: "nowrap",
});

const fieldBody = css({
  display: "flex",
  minWidth: 0,
});

const row = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

const rangeRow = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  width: "100%",
});

const slider = css({
  flex: 1,
  minWidth: 0,
});

const rangeValue = css({
  width: "44px",
  textAlign: "right",
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums",
  color: "var(--md-sys-color-on-surface-variant)",
});

const reveal = cva({
  base: {
    gridColumn: "1 / -1",
    display: "grid",
    gridTemplateRows: "0fr",
    overflow: "hidden",
    transition: "grid-template-rows .2s ease-out",
    "& > *": { minHeight: 0 },
  },
  variants: {
    open: { true: { gridTemplateRows: "1fr" } },
  },
});

const segmented = css({
  display: "inline-flex",
  flexWrap: "wrap",
  alignSelf: "flex-start",
  padding: "2px",
  gap: "2px",
  borderRadius: "var(--borderRadius-full)",
  background: "var(--md-sys-color-surface-container-high)",
});

const segment = cva({
  base: {
    padding: "3px 12px",
    border: "none",
    borderRadius: "var(--borderRadius-full)",
    background: "transparent",
    color: "inherit",
    fontSize: "13px",
    cursor: "pointer",
    transition: "background-color .15s ease-out, color .15s ease-out",
    "&:hover": { background: "var(--md-sys-color-surface-container-highest)" },
  },
  variants: {
    on: {
      true: {
        background: "var(--md-sys-color-primary-container)",
        color: "var(--md-sys-color-on-primary-container)",
        "&:hover": { background: "var(--md-sys-color-primary-container)" },
      },
    },
  },
});

const textButton = css({
  padding: "4px 10px",
  border: "none",
  borderRadius: "var(--borderRadius-full)",
  background: "transparent",
  color: "var(--md-sys-color-primary)",
  fontSize: "13px",
  fontWeight: 500,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "background-color .15s ease-out",
  "&:hover:not(:disabled)": {
    background: "var(--md-sys-color-surface-container-highest)",
  },
  "&:disabled": { opacity: 0.4, cursor: "default" },
});

const grid = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))",
  gap: "6px",
  maxHeight: "clamp(104px, calc(100vh - 620px), 232px)",
  overflowY: "auto",
  paddingRight: "4px",
  scrollbarWidth: "thin",
  scrollbarColor: "var(--md-sys-color-outline-variant) transparent",
});

const tile = cva({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    padding: "6px 4px",
    minWidth: 0,
    border: "1px solid transparent",
    borderRadius: "var(--borderRadius-md)",
    background: "transparent",
    color: "inherit",
    cursor: "pointer",
    transition: "background-color .15s ease-out, border-color .15s ease-out",
    "&:hover": { background: "var(--md-sys-color-surface-container-high)" },
  },
  variants: {
    on: {
      true: {
        borderColor: "var(--md-sys-color-primary)",
        background: "var(--md-sys-color-primary-container)",
        color: "var(--md-sys-color-on-primary-container)",
        "&:hover": { background: "var(--md-sys-color-primary-container)" },
      },
    },
  },
});

const thumb = css({
  width: `${THUMB_PX}px`,
  height: `${THUMB_PX}px`,
  borderRadius: "50%",
  background: "var(--md-sys-color-surface-container-high)",
});

const tileLabel = css({
  maxWidth: "100%",
  fontSize: "11px",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const swatch = cva({
  base: {
    width: "22px",
    height: "22px",
    borderRadius: "50%",
    border: "2px solid transparent",
    cursor: "pointer",
    transition: "border-color .15s ease-out, transform .15s ease-out",
    "&:hover": { transform: "scale(1.1)" },
  },
  variants: {
    on: {
      true: { borderColor: "var(--md-sys-color-on-surface)" },
    },
    custom: {
      true: {
        background:
          "conic-gradient(#f87171, #fbbf24, #4ade80, #22d3ee, #a78bfa, #f472b6, #f87171)",
      },
    },
  },
});

const hint = css({
  gridColumn: "1 / -1",
  fontSize: "12px",
  textAlign: "center",
  color: "var(--md-sys-color-on-surface-variant)",
});

const note = css({
  gridColumn: "1 / -1",
  fontSize: "12px",
  color: "var(--md-sys-color-on-surface-variant)",
  opacity: 0.85,
});
