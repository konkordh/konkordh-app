import {
  type Decoration,
  type Ornament,
  type PhotoLook,
  AMOUNTS,
  EFFECTS,
  GLOWS,
  PHOTO_FILTERS,
  RINGS,
  SPEEDS,
  THICKNESSES,
} from "./effects";
import type { Rect } from "./source";

/**
 * Konkord: the photo under the decoration travels inside the decorated
 * picture itself, after its last byte, so the frame can be changed or taken
 * off on any device. Only GIF and WebP: Stoat keeps their bytes as they are
 * (it re-encodes PNG / JPEG, which would drop it), and image readers stop at
 * the picture's own end and never see what follows.
 *
 * Layout at the end of the file:
 *   [original bytes][JSON][JSON length u32][original length u32][MAGIC]
 */
const MAGIC = "KONKORD:DECOR:01";
const FOOTER = 8 + MAGIC.length;
/** the JSON is small (choices only); anything bigger is not ours */
const MAX_JSON = 16_384;

export interface Embedded {
  original: Blob;
  rect?: Rect;
  decoration: Decoration;
}

/** whether a picture of this type keeps what is added after its end */
export function canEmbed(type: string) {
  return type === "image/gif" || type === "image/webp";
}

/** `picture` with its original and choices added at the end */
export function embedOriginal(
  picture: Blob,
  original: Blob,
  decoration: Decoration,
  rect?: Rect,
): Blob {
  const json = new TextEncoder().encode(
    JSON.stringify({ decoration, rect, type: original.type }),
  );
  const sizes = new DataView(new ArrayBuffer(8));
  sizes.setUint32(0, json.length);
  sizes.setUint32(4, original.size);
  return new Blob(
    [picture, original, json, sizes, new TextEncoder().encode(MAGIC)],
    { type: picture.type },
  );
}

/** the original and choices added by `embedOriginal`, if there are any */
export async function readEmbedded(picture: Blob): Promise<Embedded | null> {
  if (picture.size < FOOTER) return null;
  const footer = new Uint8Array(
    await picture.slice(picture.size - FOOTER).arrayBuffer(),
  );
  if (new TextDecoder().decode(footer.subarray(8)) !== MAGIC) return null;
  const sizes = new DataView(footer.buffer, footer.byteOffset, 8);
  const jsonLength = sizes.getUint32(0);
  const originalLength = sizes.getUint32(4);
  const jsonStart = picture.size - FOOTER - jsonLength;
  const originalStart = jsonStart - originalLength;
  if (jsonLength > MAX_JSON || originalStart < 0) return null;
  try {
    const data = JSON.parse(
      await picture.slice(jsonStart, jsonStart + jsonLength).text(),
    ) as { decoration?: unknown; rect?: unknown; type?: unknown };
    const type =
      typeof data.type === "string" && data.type.startsWith("image/")
        ? data.type
        : "image/png";
    return {
      original: picture.slice(originalStart, jsonStart, type),
      rect: cleanRect(data.rect),
      decoration: cleanDecoration(data.decoration),
    };
  } catch {
    return null;
  }
}

const isColour = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

function oneOf<T extends string>(
  value: unknown,
  list: { id: T }[],
): T | undefined {
  return list.find((item) => item.id === value)?.id;
}

function cleanRect(value: unknown): Rect | undefined {
  if (typeof value !== "object" || value === null) return;
  const { x, y, w, h } = value as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === "number" && n >= 0)) return;
  if ((w as number) < 1 || (h as number) < 1) return;
  return { x, y, w, h } as Rect;
}

/**
 * A decoration read from a file: only known choices and sane numbers (a
 * file can say anything), the rest left at their defaults
 */
export function cleanDecoration(value: unknown): Decoration {
  const raw = (
    typeof value === "object" && value !== null ? value : {}
  ) as Record<string, unknown>;
  const palette = (v: unknown) =>
    v === "custom" || v === "original" ? v : undefined;
  const decoration: Decoration = {
    ring: oneOf(raw.ring, RINGS) ?? "none",
    effect: oneOf(raw.effect, EFFECTS) ?? "none",
    colour: isColour(raw.colour) ? raw.colour : "#a78bfa",
    colour2: isColour(raw.colour2) ? raw.colour2 : undefined,
    palette: palette(raw.palette),
    effectColour: isColour(raw.effectColour) ? raw.effectColour : undefined,
    effectColour2: isColour(raw.effectColour2) ? raw.effectColour2 : undefined,
    effectPalette: palette(raw.effectPalette),
    amount: oneOf(raw.amount, AMOUNTS),
    speed: oneOf(raw.speed, SPEEDS),
    thickness: oneOf(raw.thickness, THICKNESSES),
    glow: oneOf(raw.glow, GLOWS),
    reverse: raw.reverse === true || undefined,
  };
  if (typeof raw.ornament === "object" && raw.ornament !== null) {
    const o = raw.ornament as Record<string, unknown>;
    decoration.ornament = {
      x: clamp(o.x, -0.5, 0.5, 0),
      y: clamp(o.y, -0.5, 0.5, 0),
      angle: clamp(o.angle, -180, 180, 0),
      scale: clamp(o.scale, 0.4, 2, 1),
    } satisfies Ornament;
  }
  if (typeof raw.photo === "object" && raw.photo !== null) {
    const p = raw.photo as Record<string, unknown>;
    const zoom = clamp(p.zoom, 1, 3, 1);
    decoration.photo = {
      zoom,
      x: clamp(p.x, -1, 1, 0),
      y: clamp(p.y, -1, 1, 0),
      filter: oneOf(p.filter, PHOTO_FILTERS) ?? "none",
      brightness: clamp(p.brightness, 0.5, 1.5, 1),
      contrast: clamp(p.contrast, 0.5, 1.5, 1),
      saturation: clamp(p.saturation, 0, 2, 1),
    } satisfies PhotoLook;
  }
  // undefined fields out, so a decoration read back equals the one saved
  for (const key of Object.keys(decoration) as (keyof Decoration)[])
    if (decoration[key] === undefined) delete decoration[key];
  return decoration;
}
