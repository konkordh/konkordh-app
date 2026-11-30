import { createEffect, createSignal } from "solid-js";

import { css } from "styled-system/css";

/**
 * Konkord: colour wheel — drag inside the circle for hue (angle) and
 * saturation (distance from the centre), the bar below for brightness, or
 * type the hex code
 */
export function ColourWheel(props: {
  value: string;
  onChange: (hex: string) => void;
  /** diameter in px */
  size?: number;
}) {
  const [hsv, setHsv] = createSignal(hexToHsv(props.value));
  const [text, setText] = createSignal(props.value);

  // follow outside changes (another swatch picked) without fighting a drag
  createEffect(() => {
    const value = props.value.toLowerCase();
    if (value !== hsvToHex(hsv())) {
      setHsv(hexToHsv(value));
    }
    setText(value);
  });

  const size = () => props.size ?? 168;

  function emit(next: Hsv) {
    setHsv(next);
    const hex = hsvToHex(next);
    setText(hex);
    props.onChange(hex);
  }

  function pickOnWheel(event: PointerEvent, wheel: HTMLElement) {
    const box = wheel.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const radius = box.width / 2;
    const angle = (Math.atan2(x, -y) * 180) / Math.PI;
    emit({
      h: (angle + 360) % 360,
      s: Math.min(1, Math.hypot(x, y) / radius),
      v: hsv().v || 1,
    });
  }

  function pickOnBar(event: PointerEvent, bar: HTMLElement) {
    const box = bar.getBoundingClientRect();
    const v = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    emit({ ...hsv(), v });
  }

  /**
   * Pointer capture keeps the drag going outside the element
   */
  function drag(pick: (event: PointerEvent, el: HTMLElement) => void) {
    return (event: PointerEvent) => {
      const el = event.currentTarget as HTMLElement;
      el.setPointerCapture(event.pointerId);
      pick(event, el);
      const move = (e: PointerEvent) => pick(e, el);
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    };
  }

  function onKey(event: KeyboardEvent, axis: "h" | "s" | "v") {
    const step = event.shiftKey ? 10 : 1;
    const delta =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? step
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -step
          : 0;
    if (!delta) return;
    event.preventDefault();
    const now = hsv();
    if (axis === "h") emit({ ...now, h: (now.h + delta + 360) % 360 });
    else emit({ ...now, [axis]: clamp(now[axis] + delta / 100) });
  }

  const marker = () => {
    const { h, s } = hsv();
    const angle = (h * Math.PI) / 180;
    const radius = size() / 2;
    return {
      left: `${radius + Math.sin(angle) * s * radius}px`,
      top: `${radius - Math.cos(angle) * s * radius}px`,
      background: hsvToHex(hsv()),
    };
  };

  return (
    <div class={layout}>
      <div
        class={wheel}
        role="slider"
        tabIndex={0}
        aria-label="Matiz"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv().h)}
        style={{
          width: `${size()}px`,
          height: `${size()}px`,
          // brightness is laid over the hues as a black veil
          "--veil": String(1 - hsv().v),
        }}
        onPointerDown={drag(pickOnWheel)}
        onKeyDown={(e) => onKey(e, "h")}
      >
        <span class={thumb} style={marker()} />
      </div>

      <div
        class={bar}
        role="slider"
        tabIndex={0}
        aria-label="Brilho"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv().v * 100)}
        style={{
          width: `${size()}px`,
          background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv(), v: 1 })})`,
        }}
        onPointerDown={drag(pickOnBar)}
        onKeyDown={(e) => onKey(e, "v")}
      >
        <span
          class={barThumb}
          style={{
            left: `${hsv().v * 100}%`,
            background: hsvToHex(hsv()),
          }}
        />
      </div>

      <label class={hexRow} style={{ width: `${size()}px` }}>
        <span
          class={swatch}
          style={{ background: hsvToHex(hsv()) }}
          aria-hidden="true"
        />
        <input
          class={hexInput}
          value={text()}
          maxLength={7}
          spellcheck={false}
          aria-label="Código hex"
          onInput={(e) => {
            let value = e.currentTarget.value.trim().toLowerCase();
            if (!value.startsWith("#")) value = "#" + value;
            setText(value);
            if (/^#[0-9a-f]{6}$/.test(value)) {
              setHsv(hexToHsv(value));
              props.onChange(value);
            } else if (/^#[0-9a-f]{3}$/.test(value)) {
              const long = "#" + [...value.slice(1)].map((c) => c + c).join("");
              setHsv(hexToHsv(long));
              props.onChange(long);
            }
          }}
          onBlur={() => setText(hsvToHex(hsv()))}
        />
      </label>
    </div>
  );
}

type Hsv = { h: number; s: number; v: number };

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Konkord: "#rrggbb" (or "#rgb") to hue 0-360, saturation and value 0-1
 */
export function hexToHsv(hex: string): Hsv {
  let clean = hex.replace("#", "");
  if (clean.length === 3) clean = [...clean].map((c) => c + c).join("");
  const n = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return { h: 0, s: 0, v: 1 };
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

/**
 * Konkord: hue, saturation and value back to "#rrggbb"
 */
export function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return (
    "#" +
    [f(5), f(3), f(1)]
      .map((c) =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

const layout = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "12px",
});

const wheel = css({
  position: "relative",
  borderRadius: "50%",
  cursor: "crosshair",
  touchAction: "none",
  flexShrink: 0,
  // white in the middle (no saturation), hues around the edge, darker as
  // the brightness goes down
  background:
    "radial-gradient(circle closest-side, rgba(0,0,0,var(--veil)), rgba(0,0,0,var(--veil))), radial-gradient(circle closest-side, #fff, transparent), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
  boxShadow: "0 0 0 1px rgba(128,128,128,.3)",
  _focusVisible: {
    outline: "2px solid var(--md-sys-color-primary)",
    outlineOffset: "3px",
  },
});

const thumb = css({
  position: "absolute",
  width: "16px",
  height: "16px",
  marginLeft: "-8px",
  marginTop: "-8px",
  borderRadius: "50%",
  border: "2px solid #fff",
  boxShadow: "0 0 0 1px rgba(0,0,0,.5), 0 1px 4px rgba(0,0,0,.4)",
  pointerEvents: "none",
});

const bar = css({
  position: "relative",
  height: "14px",
  borderRadius: "7px",
  cursor: "pointer",
  touchAction: "none",
  boxShadow: "0 0 0 1px rgba(128,128,128,.3)",
  _focusVisible: {
    outline: "2px solid var(--md-sys-color-primary)",
    outlineOffset: "3px",
  },
});

const barThumb = css({
  position: "absolute",
  top: "50%",
  width: "18px",
  height: "18px",
  marginLeft: "-9px",
  marginTop: "-9px",
  borderRadius: "50%",
  border: "2px solid #fff",
  boxShadow: "0 0 0 1px rgba(0,0,0,.5), 0 1px 4px rgba(0,0,0,.4)",
  pointerEvents: "none",
});

const hexRow = css({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  padding: "4px 8px",
  borderRadius: "8px",
  background: "var(--md-sys-color-surface-container-high)",
  border: "1px solid var(--md-sys-color-outline-variant)",
});

const swatch = css({
  width: "20px",
  height: "20px",
  borderRadius: "6px",
  flexShrink: 0,
  boxShadow: "inset 0 0 0 1px rgba(128,128,128,.4)",
});

const hexInput = css({
  flex: 1,
  minWidth: 0,
  border: 0,
  outline: "none",
  background: "transparent",
  color: "var(--md-sys-color-on-surface)",
  fontFamily: "var(--fonts-monospace)",
  fontSize: "14px",
  textTransform: "lowercase",
});
