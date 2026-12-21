// DLT Cafe: Word Build V3, the default Quotes motion, on a 2D canvas.
//
// Ported from the reference renderer (GoalGen design folder: word_build_v3.py for the motion,
// posts.py for the cover, branding.py for the handle). The Python files stay the reference and
// the source of the regression frames; this is the production renderer, shared by the live
// preview and the export so they can't drift apart.
//
//   frame      1080 x 1350, 30 fps, cream #F2EDE5, headline #224838 Helvetica Neue Bold
//   headline   200 px, -12 px tracking, 42 px word gap, scenes of 1-2 lines; a one-line scene is
//              fitted to 950 x 334; every scene is centred on y 360 from x 64
//   words      0.43 s entrance (93.5% -> 100% scale, 21 px rise), 0.29 s opacity ramp,
//              the outgoing scene fades in 0.19 s rising 17 px
//   transcript 25 px uppercase, right-aligned at x 972 from y 640, 445 px wide; the current
//              scene's spoken words turn ink, the rest stay grey
//   actor      bottom-left, inside x 0-495 below y 605, anchored to the bottom, never stretched
//   handle     Helvetica Neue Medium 34 px, right edge x 972, baseline y 1260, drawn last

export const V3 = {
  width: 1080,
  height: 1350,
  fps: 30,
  bg: "#F2EDE5",
  ink: "#224838",
  dim: "#696A60",
  font: "Helvetica Neue",
  head: { size: 200, track: -12, gap: 42, x: 61, baseline: 513, step: 166, stepDescender: 194, maxWidth: 947 },
  fit: { width: 950, height: 334, x: 64, centreY: 360 },
  bounds: { left: 64, right: 1014 },
  transcript: { size: 25, right: 972, top: 640, step: 34, width: 445 },
  handle: { size: 34, right: 972, baseline: 1260, reserveTop: 1190 },
  actor: { x: 0, top: 605, width: 495 },
  motion: { entrance: 0.43, fade: 0.29, rise: 21, scaleFrom: 0.935, outgoing: 0.19, outRise: 17, firstLead: 0.24, tail: 0.53 },
  cover: { x: 62, baseline: 346, step: 166, maxWidth: 946, maxScale: 1.055, minScale: 0.6, bodyTop: 776, bodySize: 26, bodyWidth: 465, bottomLimit: 1150 },
} as const;

export interface FontSpec {
  readonly size: number;
  readonly weight: 400 | 500 | 700;
  /** Extra space after each character, px at this size. */
  readonly tracking?: number;
}

export interface TextMetrics2 {
  /** Advance width including tracking. */
  readonly width: number;
  /** Ink extents from the pen position (left is positive to the left), ascent/descent from the baseline. */
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
}

export type Measure = (text: string, font: FontSpec) => TextMetrics2;

export const fontString = (f: FontSpec, family: string = V3.font): string => `${f.weight} ${f.size}px "${family}"`;

const HEAD: FontSpec = { size: V3.head.size, weight: 700, tracking: V3.head.track };
const SMALL: FontSpec = { size: V3.transcript.size, weight: 400 };
const HANDLE: FontSpec = { size: V3.handle.size, weight: 500 };

export interface WordBox {
  readonly text: string;
  /** Index of the word in the whole script (transcript index). */
  readonly index: number;
  readonly line: number;
  /** Pen position and scale of the 200 px glyphs. */
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  /** Ink box in canvas px. */
  readonly ink: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

export interface TranscriptWord {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export interface V3Layout {
  readonly scenes: readonly (readonly WordBox[])[];
  readonly transcript: readonly TranscriptWord[];
  /** Bottom of the last transcript row. */
  readonly transcriptBottom: number;
}

/** Lay out the headline scenes ("line one|line two") and the transcript of the words they hold. */
export function layoutV3(scenes: readonly string[], measure: Measure): V3Layout {
  const H = V3.head;
  const words: string[] = [];
  const out: WordBox[][] = [];
  const width = (t: string) => measure(t, HEAD).width;
  for (const scene of scenes) {
    const lines = scene.split("|").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) {
      out.push([]);
      continue;
    }
    const scale = Math.min(1, H.maxWidth / Math.max(...lines.map(width)));
    const step = /[gypqj]/.test(lines[0]!) ? H.stepDescender : H.step;
    const raw: Array<{ text: string; index: number; line: number; x: number; y: number; m: TextMetrics2 }> = [];
    lines.forEach((line, j) => {
      let x = H.x;
      const y = H.baseline - (lines.length - 1 - j) * step * scale;
      for (const w of line.split(/\s+/).filter(Boolean)) {
        const m = measure(w, HEAD);
        raw.push({ text: w, index: words.length, line: j, x, y, m });
        words.push(w.toUpperCase());
        x += (m.width + H.gap) * scale;
      }
    });
    const ink = raw.map((r) => ({ left: r.x - r.m.left * scale, right: r.x + r.m.right * scale, top: r.y - r.m.ascent * scale, bottom: r.y + r.m.descent * scale }));
    const left = Math.min(...ink.map((b) => b.left));
    const top = Math.min(...ink.map((b) => b.top));
    const wide = Math.max(...ink.map((b) => b.right)) - left;
    const high = Math.max(...ink.map((b) => b.bottom)) - top;
    const fit = lines.length === 1 ? Math.min(V3.fit.width / wide, V3.fit.height / high) : 1;
    const offset = V3.fit.centreY - (high * fit) / 2;
    const X = (x: number) => V3.fit.x + (x - left) * fit;
    const Y = (y: number) => offset + (y - top) * fit;
    out.push(
      raw.map((r, k) => ({
        text: r.text,
        index: r.index,
        line: r.line,
        x: X(r.x),
        y: Y(r.y),
        scale: scale * fit,
        ink: { left: X(ink[k]!.left), top: Y(ink[k]!.top), right: X(ink[k]!.right), bottom: Y(ink[k]!.bottom) },
      })),
    );
  }
  const T = V3.transcript;
  const rows: string[][] = [];
  let row: string[] = [];
  for (const w of words) {
    if (row.length && measure([...row, w].join(" "), SMALL).width > T.width) {
      rows.push(row);
      row = [];
    }
    row.push(w);
  }
  if (row.length) rows.push(row);
  const transcript: TranscriptWord[] = [];
  rows.forEach((r, j) => {
    let x = T.right - measure(r.join(" "), SMALL).width;
    for (const w of r) {
      transcript.push({ text: w, x, y: T.top + T.step * j });
      x += measure(`${w} `, SMALL).width;
    }
  });
  return { scenes: out, transcript, transcriptBottom: T.top + T.step * Math.max(0, rows.length - 1) + 8 };
}

// ---- cover ----

export interface CoverLayout {
  readonly hook: ReadonlyArray<{ readonly text: string; readonly x: number; readonly y: number; readonly scale: number }>;
  readonly body: ReadonlyArray<{ readonly text: string; readonly x: number; readonly y: number }>;
  readonly bodySize: number;
  /** False when the hook can't fit even at the minimum size. */
  readonly fits: boolean;
  readonly hookBottom: number;
}

function wrap(words: readonly string[], maxWidth: number, w: (t: string) => number): string[] {
  const lines: string[] = [];
  let line: string[] = [];
  for (const word of words) {
    if (line.length && w([...line, word].join(" ")) > maxWidth) {
      lines.push(line.join(" "));
      line = [];
    }
    line.push(word);
  }
  if (line.length) lines.push(line.join(" "));
  return lines;
}

/**
 * The still cover (posts.py): the hook (first sentence) big, its lines a fixed 166 px apart from
 * baseline 346, ink starting at x 62, scaled to min(1.055, 946 / widest line); the rest of the
 * script small, uppercase and right-aligned at x 972 from y 776, 26 px or smaller to keep lines
 * under 465 px. A hook that needs more than three lines at the minimum size doesn't fit.
 */
export function layoutCover(hook: string, body: string, measure: Measure): CoverLayout {
  const C = V3.cover;
  const ink = (t: string) => {
    const m = measure(t, HEAD);
    return { left: m.left, wide: m.left + m.right };
  };
  const hookWords = hook.split(/\s+/).filter(Boolean);
  let lines = wrap(hookWords, C.maxWidth / C.maxScale, (t) => ink(t).wide);
  let scale: number = Math.min(C.maxScale, C.maxWidth / Math.max(...lines.map((l) => ink(l).wide), 1));
  // Too many lines: try smaller type (wider lines) until three fit or the minimum is reached.
  const natural = scale;
  while (lines.length > 3 && scale > C.minScale) {
    scale = Math.max(C.minScale, scale * 0.92);
    lines = wrap(hookWords, C.maxWidth / scale, (t) => ink(t).wide);
    scale = Math.min(scale, C.maxWidth / Math.max(...lines.map((l) => ink(l).wide), 1));
  }
  // posts.py keeps lines 166 px apart at its own size. Type shrunk to fit more lines closes up
  // with it, at the motion's spacing for that size: 194 px a 200 px line when descenders sit above
  // the next line (g y p q j), 166 px when they don't.
  const descenders = lines.slice(0, -1).some((l) => /[gypqj]/.test(l));
  const step = scale < natural ? Math.min(C.step, (descenders ? V3.head.stepDescender : V3.head.step) * scale) : C.step;
  const hookLines = lines.map((text, j) => ({ text, x: C.x + ink(text).left * scale, y: C.baseline + j * step, scale }));
  const hookBottom = (hookLines[hookLines.length - 1]?.y ?? C.baseline) + 45 * scale;
  const upper = body.toUpperCase().split(/\s+/).filter(Boolean);
  const bodyTop = Math.max(C.bodyTop, hookBottom + 40);
  let size: number = C.bodySize;
  let bodyLines = wrap(upper, C.bodyWidth, (t) => measure(t, { size, weight: 400 }).width);
  while (size > 18 && bodyTop + (bodyLines.length - 1) * 34 > C.bottomLimit) {
    size -= 1;
    bodyLines = wrap(upper, C.bodyWidth, (t) => measure(t, { size, weight: 400 }).width);
  }
  const fits = lines.length <= 3 && bodyTop + (bodyLines.length - 1) * 34 <= C.bottomLimit;
  return { hook: hookLines, body: bodyLines.map((text, j) => ({ text, x: V3.transcript.right, y: bodyTop + 34 * j })), bodySize: size, fits, hookBottom };
}

// ---- timing ----

export interface SceneClock {
  readonly scene: number;
  /** Seconds since the scene started. */
  readonly t: number;
  readonly start: number;
}

export function sceneAt(timing: readonly number[], t: number): SceneClock {
  let start = 0;
  for (let i = 0; i < timing.length; i++) {
    const d = timing[i]!;
    if (t < start + d || i === timing.length - 1) return { scene: i, t: Math.max(0, t - start), start };
    start += d;
  }
  return { scene: 0, t: 0, start: 0 };
}

/** When each word starts, in seconds from the start of the post (for seeking from the transcript). */
export function wordStarts(layout: V3Layout, timing: readonly number[]): number[] {
  const starts: number[] = [];
  let at = 0;
  layout.scenes.forEach((scene, i) => {
    const d = timing[i] ?? 1.5;
    const step = (d - V3.motion.tail) / Math.max(1, scene.length);
    scene.forEach((w, n) => {
      starts[w.index] = Math.max(0, at + n * step - (i === 0 ? V3.motion.firstLead : 0));
    });
    at += d;
  });
  return starts;
}

export const smooth = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};
/** The entrance curve: 1 - (1-u)^4 (1+4u). */
export const entrance = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return 1 - (1 - x) ** 4 * (1 + 4 * x);
};

// ---- drawing ----

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Img = CanvasImageSource & { width?: number; height?: number };

export interface Backdrop {
  readonly kind: "cream" | "paper" | "photo";
  /** Paper texture (1080 x 1350) for "paper". */
  readonly paper?: Img;
  /** 1-3 photos for "photo": the post fades in from cream, crossfades through them and ends on cream. */
  readonly photos?: readonly Img[];
}

export interface ActorFrame {
  /** The cutout still or the current frame of the keyed clip (with alpha). */
  readonly image: Img;
  readonly width: number;
  readonly height: number;
  readonly placement?: { readonly scale: number; readonly dx: number; readonly dy: number };
  /** Still mode: slow push-in (0..1 through the post). */
  readonly push?: number;
}

export interface DrawOptions {
  readonly backdrop: Backdrop;
  readonly handle: string;
  readonly actor?: ActorFrame;
  readonly family?: string;
  /** Helpers made once per renderer (photo veils), from makeHelpers. */
  readonly helpers: Helpers;
}

export interface Helpers {
  /** Per-row cream wash over photos (1 x 1350): strongest mid-frame, lightest at the foot. */
  readonly veil: CanvasImageSource;
  /** Cream wash under the handle on photos (54 x 68, drawn stretched). */
  readonly signature: CanvasImageSource;
}

type MakeCanvas = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas;

export function makeHelpers(make: MakeCanvas): Helpers {
  const veil = make(1, V3.height);
  const vctx = veil.getContext("2d") as Ctx;
  const vd = vctx.createImageData(1, V3.height);
  const bg = hexRgb(V3.bg);
  for (let y = 0; y < V3.height; y++) {
    // The reference composites photo over cream with this mask: it is the amount of PHOTO per row.
    const photo = 0.13 + 0.18 * (1 - smooth(y / 240)) + 0.66 * smooth((y - 932) / 405);
    vd.data.set([bg[0], bg[1], bg[2], Math.round(255 * (1 - photo))], y * 4);
  }
  vctx.putImageData(vd, 0, 0);
  const sig = make(54, 68);
  const sctx = sig.getContext("2d") as Ctx;
  const sd = sctx.createImageData(54, 68);
  for (let y = 0; y < 68; y++) for (let x = 0; x < 54; x++) sd.data.set([bg[0], bg[1], bg[2], Math.round(183 * smooth((x - 25) / 12) * smooth((y - 53) / 8))], (y * 54 + x) * 4);
  sctx.putImageData(sd, 0, 0);
  return { veil, signature: sig };
}

function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function cover(ctx: Ctx, img: Img, w: number, h: number): void {
  const iw = (img.width as number) || w;
  const ih = (img.height as number) || h;
  const k = Math.max(w / iw, h / ih);
  const dw = iw * k;
  const dh = ih * k;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function drawPhoto(ctx: Ctx, img: Img, helpers: Helpers, alpha: number): void {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.filter = "saturate(0.68)";
  cover(ctx, img, V3.width, V3.height);
  ctx.filter = "none";
  ctx.drawImage(helpers.veil, 0, 0, V3.width, V3.height);
  ctx.restore();
}

/**
 * Which photos show at time t, as the production posts do (posts.py): cream -> photo 1 from 0,
 * -> photo 2 at 30%, -> photo 3 at 60%, -> back to cream 1.75 s before the end; each change is a
 * 1.7 s smoothstep crossfade. Fewer photos repeat in order.
 */
export function photoState<T>(photos: readonly T[], t: number, total: number): { from: T | null; to: T | null; u: number } {
  if (!photos.length) return { from: null, to: null, u: 1 };
  const starts = [0, total * 0.3, total * 0.6, Math.max(0, total - 1.75)];
  const targets: Array<T | null> = [photos[0]!, photos[1 % photos.length]!, photos[2 % photos.length]!, null];
  let current: T | null = null;
  for (let k = 0; k < starts.length; k++) {
    if (t < starts[k]!) break;
    const u = smooth((t - starts[k]!) / 1.7);
    if (u < 1) return { from: current, to: targets[k]!, u };
    current = targets[k]!;
  }
  return { from: current, to: current, u: 1 };
}

/** Backdrop at time t of a post `total` seconds long. */
export function drawBackdrop(ctx: Ctx, b: Backdrop, helpers: Helpers, t: number, total: number): void {
  ctx.save();
  ctx.globalAlpha = 1;
  if (b.kind === "paper" && b.paper) cover(ctx, b.paper, V3.width, V3.height);
  else {
    ctx.fillStyle = V3.bg;
    ctx.fillRect(0, 0, V3.width, V3.height);
  }
  const photos = b.kind === "photo" ? (b.photos ?? []).slice(0, 3) : [];
  const st = photoState(photos, t, total);
  if (st.from) drawPhoto(ctx, st.from, helpers, 1);
  if (st.u < 1) {
    if (st.to) drawPhoto(ctx, st.to, helpers, st.u);
    else if (st.from) {
      ctx.globalAlpha = st.u;
      ctx.fillStyle = V3.bg;
      ctx.fillRect(0, 0, V3.width, V3.height);
      ctx.globalAlpha = 1;
    }
  }
  // A cream wash keeps the handle readable whenever a photo shows.
  if (st.from || (st.to && st.u > 0)) ctx.drawImage(helpers.signature, 0, 0, V3.width, V3.height);
  ctx.restore();
}

type ActorSize = { width: number; height: number; placement?: { scale: number; dx: number; dy: number }; push?: number };

/**
 * The actor's rectangle on the canvas (bottom-left box, never stretched). A frame wider than 9:16
 * (a 16:9 or 4:3 take) is sized by its central 9:16 slice, so the person comes out the size a 9:16
 * take gives, and the keyed-out sides carry their shoulders and hands instead of cropping them.
 */
export function actorRect(a: ActorSize): { x: number; y: number; w: number; h: number } {
  const box = { w: V3.actor.width, h: V3.height - V3.actor.top };
  const p = a.placement ?? { scale: 1, dx: 0, dy: 0 };
  const core = Math.min(a.width, (a.height * 9) / 16);
  const k = Math.min(box.w / core, box.h / a.height) * p.scale * (1 + 0.02 * smooth(a.push ?? 0));
  const w = a.width * k;
  const h = a.height * k;
  return { x: V3.actor.x + (box.w - w) / 2 + p.dx, y: V3.height - h + p.dy, w, h };
}

/** The central 9:16 slice of the actor (where the person is), for overlap checks. */
export function actorCore(a: ActorSize): { x: number; y: number; w: number; h: number } {
  const r = actorRect(a);
  const w = Math.min(r.w, (r.h * 9) / 16);
  return { x: r.x + (r.w - w) / 2, y: r.y, w, h: r.h };
}

function drawActor(ctx: Ctx, a: ActorFrame): void {
  const r = actorRect(a);
  ctx.drawImage(a.image, r.x, r.y, r.w, r.h);
}

function drawWord(ctx: Ctx, w: WordBox, family: string, opts: { z?: number; dy?: number; alpha?: number } = {}): void {
  const alpha = opts.alpha ?? 1;
  if (alpha <= 0) return;
  const z = opts.z ?? 1;
  const cx = (w.ink.left + w.ink.right) / 2;
  const cy = (w.ink.top + w.ink.bottom) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy + (opts.dy ?? 0));
  ctx.scale(z, z);
  ctx.translate(w.x - cx, w.y - cy);
  ctx.scale(w.scale, w.scale);
  ctx.font = fontString(HEAD, family);
  setTracking(ctx, HEAD.tracking ?? 0);
  ctx.fillStyle = V3.ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(w.text, 0, 0);
  ctx.restore();
}

function setTracking(ctx: Ctx, px: number): void {
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${px}px`;
}

export function drawHandle(ctx: Ctx, handle: string, family: string = V3.font): void {
  ctx.save();
  ctx.font = fontString(HANDLE, family);
  setTracking(ctx, 0);
  ctx.fillStyle = V3.ink;
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(handle, V3.handle.right, V3.handle.baseline);
  ctx.restore();
}

/** One frame of the post at time t (seconds). */
export function drawFrame(ctx: Ctx, layout: V3Layout, timing: readonly number[], t: number, o: DrawOptions): void {
  const family = o.family ?? V3.font;
  const total = timing.reduce((a, b) => a + b, 0);
  drawBackdrop(ctx, o.backdrop, o.helpers, t, total);
  if (o.actor) drawActor(ctx, o.actor);
  const { scene: i, t: lt } = sceneAt(timing, t);
  const scene = layout.scenes[i] ?? [];
  const d = timing[i] ?? 1.5;
  const step = (d - V3.motion.tail) / Math.max(1, scene.length);
  const M = V3.motion;
  // transcript: grey, the current scene's spoken words in ink
  ctx.save();
  ctx.font = fontString(SMALL, family);
  setTracking(ctx, 0);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const spoken = new Set<number>();
  scene.forEach((w, n) => {
    if (lt - n * step + (i === 0 ? M.firstLead : 0) >= 0) spoken.add(w.index);
  });
  layout.transcript.forEach((w, k) => {
    ctx.fillStyle = spoken.has(k) ? V3.ink : V3.dim;
    ctx.fillText(w.text, w.x, w.y);
  });
  ctx.restore();
  scene.forEach((w, n) => {
    const age = lt - n * step + (i === 0 ? M.firstLead : 0);
    if (age < 0) return;
    const a = entrance(age / M.entrance);
    drawWord(ctx, w, family, { z: M.scaleFrom + (1 - M.scaleFrom) * a, dy: M.rise * (1 - a), alpha: smooth(age / M.fade) });
  });
  if (i > 0 && lt < M.outgoing) {
    const a = smooth(lt / M.outgoing);
    for (const w of layout.scenes[i - 1] ?? []) drawWord(ctx, w, family, { dy: -M.outRise * a, alpha: 1 - a });
  }
  drawHandle(ctx, o.handle, family);
}

/** The still cover (PNG) for a post. */
export function drawCover(ctx: Ctx, c: CoverLayout, o: DrawOptions): void {
  const family = o.family ?? V3.font;
  const photo = o.backdrop.kind === "photo" ? o.backdrop.photos?.[0] : undefined;
  drawBackdrop(ctx, { ...o.backdrop, photos: [] }, o.helpers, 0, 1);
  if (photo) {
    drawPhoto(ctx, photo, o.helpers, 1);
    ctx.drawImage(o.helpers.signature, 0, 0, V3.width, V3.height);
  }
  if (o.actor) drawActor(ctx, o.actor);
  for (const l of c.hook) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.scale(l.scale, l.scale);
    ctx.font = fontString(HEAD, family);
    setTracking(ctx, HEAD.tracking ?? 0);
    ctx.fillStyle = V3.ink;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(l.text, 0, 0);
    ctx.restore();
  }
  ctx.save();
  ctx.font = fontString({ size: c.bodySize, weight: 400 }, family);
  setTracking(ctx, 0);
  ctx.fillStyle = V3.ink;
  ctx.textAlign = "right";
  for (const l of c.body) ctx.fillText(l.text, l.x, l.y);
  ctx.restore();
  drawHandle(ctx, o.handle, family);
}

// ---- layout checks (warnings shown on a row) ----

export interface LayoutWarning {
  readonly kind: "clipped" | "overlap" | "cover" | "transcript";
  readonly message: string;
}

export function layoutWarnings(layout: V3Layout, cover: CoverLayout | null, actor?: { width: number; height: number; placement?: { scale: number; dx: number; dy: number } }): LayoutWarning[] {
  const out: LayoutWarning[] = [];
  const clipped = layout.scenes.flat().filter((w) => w.ink.left < V3.bounds.left - 4 || w.ink.right > V3.bounds.right + 4 || w.ink.top < 0);
  if (clipped.length) out.push({ kind: "clipped", message: `Headline runs outside the safe area: ${[...new Set(clipped.map((w) => w.text))].slice(0, 3).join(", ")}` });
  if (layout.transcriptBottom > V3.handle.reserveTop) out.push({ kind: "transcript", message: "The transcript runs into the handle area: shorten the script" });
  if (cover && !cover.fits) out.push({ kind: "cover", message: "The cover headline doesn't fit at the minimum size: offer a shorter hook" });
  if (actor) {
    const r = actorCore(actor);
    const textLeft = Math.min(...layout.transcript.map((w) => w.x));
    const hits =
      layout.transcript.some((w) => w.y > r.y && w.x < r.x + r.w) ||
      layout.scenes.flat().some((w) => w.ink.bottom > r.y && w.ink.left < r.x + r.w && w.ink.right > r.x) ||
      (r.x + r.w > textLeft && r.y < layout.transcriptBottom);
    if (hits) out.push({ kind: "overlap", message: "The actor overlaps text" });
    if (r.x < -2 || r.x + r.w > V3.width + 2) out.push({ kind: "overlap", message: "The actor is cut off at the side" });
  }
  return out;
}
