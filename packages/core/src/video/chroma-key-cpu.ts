// DLT Cafe: the one chroma keyer, used by the preview and by export (VideoEngine), so what
// an agent previews is what gets exported. It works in YCbCr chroma: a pixel's distance from
// the key colour's chroma, divided by how saturated the key is, so 0 = the key, about 1 = a
// neutral grey/white, higher = other hues. Lighting changes the screen's brightness but not
// much its chroma, so shadows on the screen still key out.
//
//   tolerance    0..1  distance (in key-saturation units) under which a pixel is fully keyed
//   edgeSoftness 0..1  width of the soft edge on each side of tolerance
//   spillSuppression 0..1  how much key-coloured spill to pull out of the kept pixels
//
// Baseline it was checked against (the GoalGen green screen, RGB 46,164,79): OpenCV HSV
// hue 35-90 / sat 70-255 / val 60-255, 5 px matte blur, despill g = min(g, max(r,b)+6).
import type { ChromaKeySettings } from "../types/timeline";

export interface RgbUnit {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const HEX = /^#?([0-9a-f]{6})$/i;

/** {r,g,b} in 0..1 from "#RRGGBB" or an {r,g,b} object (0..1, or 0..255 when any value > 1). */
export function parseKeyColor(value: unknown): RgbUnit | null {
  if (typeof value === "string") {
    const m = HEX.exec(value.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
  }
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const r = Number(o.r), g = Number(o.g), b = Number(o.b);
    if (![r, g, b].every((v) => Number.isFinite(v) && v >= 0)) return null;
    const scale = r > 1 || g > 1 || b > 1 ? 255 : 1;
    if (r / scale > 1 || g / scale > 1 || b / scale > 1) return null;
    return { r: r / scale, g: g / scale, b: b / scale };
  }
  return null;
}

export function keyColorToHex(c: RgbUnit): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export const CHROMA_KEY_FIELDS = ["enabled", "keyColor", "tolerance", "edgeSoftness", "spillSuppression"] as const;

/**
 * Validate and normalise a chroma-key payload (from an agent or the UI). Unknown fields are an
 * error that names the valid ones; keyColor may be "#RRGGBB" or {r,g,b}. Missing fields take the
 * defaults (or the clip's current values when `current` is given).
 */
export function normalizeChromaKey(
  input: unknown,
  current?: ChromaKeySettings,
): { ok: true; value: ChromaKeySettings } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: `chromaKey must be an object with ${CHROMA_KEY_FIELDS.join(", ")}` };
  }
  const o = input as Record<string, unknown>;
  const unknown = Object.keys(o).filter((k) => !(CHROMA_KEY_FIELDS as readonly string[]).includes(k));
  if (unknown.length) {
    return { ok: false, error: `Unknown chromaKey field${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}. Valid fields: ${CHROMA_KEY_FIELDS.join(", ")}` };
  }
  const base: ChromaKeySettings = current ?? { enabled: true, keyColor: { r: 0, g: 1, b: 0 }, tolerance: 0.4, edgeSoftness: 0.1, spillSuppression: 0.5 };
  let keyColor = base.keyColor;
  if (o.keyColor !== undefined) {
    const c = parseKeyColor(o.keyColor);
    if (!c) return { ok: false, error: 'keyColor must be "#RRGGBB" or {r,g,b} with values 0..1' };
    keyColor = c;
  }
  const num = (k: "tolerance" | "edgeSoftness" | "spillSuppression"): number | string => {
    const v = o[k];
    if (v === undefined) return base[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1) return `${k} must be a number from 0 to 1`;
    return v;
  };
  const tolerance = num("tolerance"), edgeSoftness = num("edgeSoftness"), spillSuppression = num("spillSuppression");
  for (const v of [tolerance, edgeSoftness, spillSuppression]) if (typeof v === "string") return { ok: false, error: v };
  if (o.enabled !== undefined && typeof o.enabled !== "boolean") return { ok: false, error: "enabled must be true or false" };
  return {
    ok: true,
    value: {
      enabled: o.enabled === undefined ? (current ? current.enabled : true) : (o.enabled as boolean),
      keyColor,
      tolerance: tolerance as number,
      edgeSoftness: edgeSoftness as number,
      spillSuppression: spillSuppression as number,
    },
  };
}

function chroma(r: number, g: number, b: number): [number, number] {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [(b - y) * 0.564, (r - y) * 0.713];
}

/** Key RGBA pixels in place. Values 0..255. */
export function chromaKeyPixels(data: Uint8ClampedArray, s: ChromaKeySettings): void {
  if (!s.enabled) return;
  const k = s.keyColor;
  const [kcb, kcr] = chroma(k.r, k.g, k.b);
  const kMag = Math.hypot(kcb, kcr) || 1e-3;
  const lo = Math.max(0, s.tolerance - s.edgeSoftness);
  const hi = s.tolerance + s.edgeSoftness + 1e-4;
  const spill = Math.max(0, Math.min(1, s.spillSuppression));
  // Which channel is the key's dominant one (green screens: g; blue screens: b).
  const dom = k.g >= k.r && k.g >= k.b ? 1 : k.b >= k.r ? 2 : 0;
  const inv = 1 / 255;
  for (let i = 0; i < data.length; i += 4) {
    const a0 = data[i + 3];
    if (a0 === 0) continue;
    const r = data[i] * inv, g = data[i + 1] * inv, b = data[i + 2] * inv;
    const [cb, cr] = chroma(r, g, b);
    const d = Math.hypot(cb - kcb, cr - kcr) / kMag;
    let alpha = 1;
    if (d <= lo) alpha = 0;
    else if (d < hi) {
      const t = (d - lo) / (hi - lo);
      alpha = t * t * (3 - 2 * t);
    }
    if (alpha === 0) {
      data[i + 3] = 0;
      continue;
    }
    if (spill > 0) {
      // Despill: pull the dominant channel down toward the other two.
      const c = [data[i], data[i + 1], data[i + 2]];
      const others = dom === 1 ? Math.max(c[0], c[2]) : dom === 2 ? Math.max(c[0], c[1]) : Math.max(c[1], c[2]);
      if (c[dom] > others) data[i + dom] = Math.round(c[dom] - (c[dom] - others) * spill);
    }
    data[i + 3] = Math.round(a0 * alpha);
  }
}

/** Key a frame. Returns a new ImageBitmap (the input is left open for the caller to close). */
export async function chromaKeyBitmap(frame: ImageBitmap, s: ChromaKeySettings): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(frame.width, frame.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return frame;
  ctx.drawImage(frame, 0, 0);
  const img = ctx.getImageData(0, 0, frame.width, frame.height);
  chromaKeyPixels(img.data, s);
  ctx.putImageData(img, 0, 0);
  return createImageBitmap(canvas);
}
