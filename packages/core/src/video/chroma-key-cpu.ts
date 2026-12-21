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

/**
 * Key RGBA pixels in place. Values 0..255. Allocation-free inner loop (runs per preview frame).
 *
 * A pixel's distance from the key is the smaller of two measures, in key-saturation units:
 *  - absolute chroma (as before), and
 *  - chroma relative to brightness, so a shadowed, darker patch of the screen (whose raw chroma
 *    is small) still reads as the key. Neutral darks (hair, black clothes) have ~0 chroma either
 *    way and stay far from it.
 * In the soft edge the key colour is taken back out of the pixel (un-mixed by its alpha) before
 * despill, so hair edges keep their own colour instead of turning dark teal.
 * With `width`, the outermost 2 rows and columns are never more opaque than the pixels just inside
 * them: decoded frames often carry off-colour edge rows that would show as a line once scaled.
 */
export function chromaKeyPixels(data: Uint8ClampedArray, s: ChromaKeySettings, width?: number): void {
  if (!s.enabled) return;
  const k = s.keyColor;
  const [kcb, kcr] = chroma(k.r, k.g, k.b);
  const kMag = Math.hypot(kcb, kcr) || 1e-3;
  // Work in 0..255 units and compare squared distances (no sqrt / divide per pixel on the fast path).
  const kcb255 = kcb * 255, kcr255 = kcr * 255, kMag255 = kMag * 255;
  const kr255 = k.r * 255, kg255 = k.g * 255, kb255 = k.b * 255;
  const ky255 = 0.299 * kr255 + 0.587 * kg255 + 0.114 * kb255;
  const LUMA_PAD = 24; // keeps near-black noise from looking saturated
  const kRelCb = kcb255 / (ky255 + LUMA_PAD), kRelCr = kcr255 / (ky255 + LUMA_PAD);
  const kRelMag = Math.hypot(kRelCb, kRelCr) || 1e-3;
  const loT = Math.max(0, s.tolerance - s.edgeSoftness);
  const hiT = s.tolerance + s.edgeSoftness + 1e-3;
  const lo = loT * kMag255, hi = hiT * kMag255;
  const lo2 = lo * lo, hi2 = hi * hi;
  const loRel2 = (loT * kRelMag) ** 2, hiRel2 = (hiT * kRelMag) ** 2;
  const spill = Math.max(0, Math.min(1, s.spillSuppression));
  const dom = k.g >= k.r && k.g >= k.b ? 1 : k.b >= k.r ? 2 : 0;
  const o1 = dom === 0 ? 1 : 0, o2 = dom === 2 ? 1 : 2;
  for (let i = 0; i < data.length; i += 4) {
    const a0 = data[i + 3];
    if (a0 === 0) continue;
    let r = data[i], g = data[i + 1], b = data[i + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = (b - y) * 0.564, cr = (r - y) * 0.713;
    const dcb = cb - kcb255, dcr = cr - kcr255;
    const d2 = dcb * dcb + dcr * dcr;
    const inv = 1 / (y + LUMA_PAD);
    const rcb = cb * inv - kRelCb, rcr = cr * inv - kRelCr;
    const r2 = rcb * rcb + rcr * rcr;
    if (d2 <= lo2 || r2 <= loRel2) {
      data[i + 3] = 0;
      continue;
    }
    // Position in the soft edge, 0 (key) .. 1 (kept), by whichever measure is closer to the key.
    let t = 1;
    if (d2 < hi2) t = (Math.sqrt(d2) - lo) / (hi - lo);
    if (r2 < hiRel2) t = Math.min(t, (Math.sqrt(r2) - loT * kRelMag) / ((hiT - loT) * kRelMag));
    const alpha = t < 1 ? t * t * (3 - 2 * t) : 1;
    if (alpha < 1 && alpha > 0.02) {
      // Un-mix: the edge pixel is alpha*foreground + (1-alpha)*key.
      // Capped at the pixel's own brightest channel, so noise can't overshoot into a white halo.
      const ia = 1 / alpha, ka = 1 - alpha;
      const cap = r > g ? (r > b ? r : b) : g > b ? g : b;
      r = Math.max(0, Math.min(cap, (r - ka * kr255) * ia));
      g = Math.max(0, Math.min(cap, (g - ka * kg255) * ia));
      b = Math.max(0, Math.min(cap, (b - ka * kb255) * ia));
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
    if (spill > 0) {
      const c = data[i + dom];
      const others = data[i + o1] > data[i + o2] ? data[i + o1] : data[i + o2];
      if (c > others) data[i + dom] = c - (c - others) * spill;
    }
    if (alpha < 1) data[i + 3] = a0 * alpha;
  }
  if (width && width > 4) clampEdgeAlpha(data, width, Math.floor(data.length / 4 / width));
}

/** The outer 2 rows/columns take at most the alpha of the pixel 2 in from them. */
function clampEdgeAlpha(data: Uint8ClampedArray, w: number, h: number): void {
  if (h <= 4) return;
  const A = (x: number, y: number) => (y * w + x) * 4 + 3;
  for (let x = 0; x < w; x++) {
    for (const [y, inner] of [[0, 2], [1, 2], [h - 1, h - 3], [h - 2, h - 3]]) {
      const ai = A(x, y);
      const lim = data[A(x, inner)];
      if (data[ai] > lim) data[ai] = lim;
    }
  }
  for (let y = 0; y < h; y++) {
    for (const [x, inner] of [[0, 2], [1, 2], [w - 1, w - 3], [w - 2, w - 3]]) {
      const ai = A(x, y);
      const lim = data[A(inner, y)];
      if (data[ai] > lim) data[ai] = lim;
    }
  }
}

/** Key a frame. Returns a new ImageBitmap (the input is left open for the caller to close). */
export async function chromaKeyBitmap(frame: ImageBitmap, s: ChromaKeySettings): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(frame.width, frame.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return frame;
  ctx.drawImage(frame, 0, 0);
  const img = ctx.getImageData(0, 0, frame.width, frame.height);
  chromaKeyPixels(img.data, s, frame.width);
  ctx.putImageData(img, 0, 0);
  return createImageBitmap(canvas);
}
