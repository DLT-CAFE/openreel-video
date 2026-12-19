// DLT Cafe: the carousel project format, openreel-carousel v1.
//
// A carousel is an ordered row of 2-20 slides (Instagram's limits), 4:5 by
// default. Each slide is a still (PNG/JPG), a loop (MP4) or a live HTML source
// (a HyperFrames slide). The document sits next to the carousel-studio run it
// describes (`<run>/carousel.openreel.json`); the run's own files (plan.json,
// src/*.html, renders) stay the source of truth for what is on each slide.

export const CAROUSEL_FORMAT = "openreel-carousel";
export const CAROUSEL_VERSION = 1;
export const CAROUSEL_FILE = "carousel.openreel.json";
export const MIN_SLIDES = 2;
export const MAX_SLIDES = 20;
/** Live slides loop on whole 120 BPM bars (2 s each): 4, 6 or 8 s. */
export const LOOP_LENGTHS = [4, 6, 8] as const;

export type CarouselEngine = "live" | "static";
export type CarouselAspect = "4:5" | "1:1" | "9:16";
export type SlideKind = "still" | "loop" | "html";

export const ASPECT_SIZE: Readonly<Record<CarouselAspect, { width: number; height: number }>> = {
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
};

export interface CarouselSlide {
  /** Stable id, also the review-note anchor. Live: the src name ("02-easing"); static: "s<index>". */
  readonly id: string;
  readonly kind: SlideKind;
  /** Rendered output, relative to the run folder (renders/slide-02-easing.mp4, slides/slide02.png). */
  readonly source?: string;
  /** Live slides: the HyperFrames source, relative to the run (src/02-easing.html). */
  readonly html?: string;
  /** Static slides: the slide's `index` in plan.json. */
  readonly planIndex?: number;
  /** Loop length in seconds (live slides). */
  readonly duration?: number;
  /** Free text the person keeps with the slide (not shown on it). */
  readonly notes?: string;
  /** Set when the slide's source changed after its last render. */
  readonly stale?: boolean;
}

export interface CarouselDoc {
  readonly format: typeof CAROUSEL_FORMAT;
  readonly version: typeof CAROUSEL_VERSION;
  readonly id: string;
  readonly name: string;
  /** Venture id of the brand (goalgen, dltcafe...), if any. */
  readonly brand?: string;
  readonly engine: CarouselEngine;
  /** Static: the style id (midnight, chalk..., or a brand style). Live: "house". */
  readonly style?: string;
  /** Live: theme name (cobalt, tomato..., or the brand's). */
  readonly theme?: string;
  readonly aspect: CarouselAspect;
  /** Absolute path of the carousel-studio run folder. */
  readonly runDir: string;
  readonly slides: readonly CarouselSlide[];
  readonly caption?: string;
  readonly hashtags?: readonly string[];
  /** Colour roles mapped to brand tokens (role -> token name, e.g. accent -> "accent"). */
  readonly colors?: Readonly<Record<string, string>>;
  /** Review notes, replies and approval (@openreel/review ReviewState), anchored to slide ids. */
  readonly review?: unknown;
  /** What was asked for when the carousel was made (topic, media), for the agent that fills it in. */
  readonly brief?: CarouselBrief;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CarouselBrief {
  readonly topic?: string;
  /** Absolute paths of images/videos the carousel should be built around. */
  readonly media?: readonly string[];
  /** waiting: an agent should write the slides; done: written. */
  readonly status?: "waiting" | "in-progress" | "done";
  readonly note?: string;
}

export class CarouselError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CarouselError";
  }
}

const SLUG_RE = /[^a-z0-9]+/g;
export function slugify(s: string, max = 48): string {
  return s.toLowerCase().replace(SLUG_RE, "-").replace(/^-+|-+$/g, "").slice(0, max) || "carousel";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

function normalizeSlide(raw: unknown, i: number): CarouselSlide {
  if (!isRecord(raw)) throw new CarouselError(`slides[${i}] is not an object`);
  const id = str(raw.id);
  if (!id) throw new CarouselError(`slides[${i}] has no id`);
  const kind = raw.kind === "still" || raw.kind === "loop" || raw.kind === "html" ? raw.kind : undefined;
  if (!kind) throw new CarouselError(`slides[${i}] kind must be still, loop or html`);
  const duration = typeof raw.duration === "number" && raw.duration > 0 ? raw.duration : undefined;
  const planIndex = typeof raw.planIndex === "number" ? raw.planIndex : undefined;
  return {
    id,
    kind,
    ...(str(raw.source) ? { source: str(raw.source) } : {}),
    ...(str(raw.html) ? { html: str(raw.html) } : {}),
    ...(planIndex !== undefined ? { planIndex } : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(str(raw.notes) ? { notes: str(raw.notes) } : {}),
    ...(raw.stale === true ? { stale: true } : {}),
  };
}

function normalizeBrief(raw: Record<string, unknown>): CarouselBrief {
  const status = raw.status === "waiting" || raw.status === "in-progress" || raw.status === "done" ? raw.status : undefined;
  return {
    ...(str(raw.topic) ? { topic: str(raw.topic) } : {}),
    ...(Array.isArray(raw.media) ? { media: raw.media.filter((m): m is string => typeof m === "string") } : {}),
    ...(status ? { status } : {}),
    ...(str(raw.note) ? { note: str(raw.note) } : {}),
  };
}

/** Parse and check a document (throws CarouselError). Unknown fields are dropped. */
export function normalizeCarousel(raw: unknown): CarouselDoc {
  if (!isRecord(raw)) throw new CarouselError("Not a carousel document");
  if (raw.format !== CAROUSEL_FORMAT) throw new CarouselError(`format must be "${CAROUSEL_FORMAT}"`);
  if (raw.version !== CAROUSEL_VERSION) throw new CarouselError(`Unsupported version ${String(raw.version)}`);
  const engine = raw.engine === "live" || raw.engine === "static" ? raw.engine : undefined;
  if (!engine) throw new CarouselError("engine must be live or static");
  const aspect = raw.aspect === "1:1" || raw.aspect === "9:16" ? raw.aspect : "4:5";
  const runDir = str(raw.runDir);
  if (!runDir) throw new CarouselError("runDir is required");
  const slides = Array.isArray(raw.slides) ? raw.slides.map(normalizeSlide) : [];
  const ids = new Set<string>();
  for (const s of slides) {
    if (ids.has(s.id)) throw new CarouselError(`Duplicate slide id ${s.id}`);
    ids.add(s.id);
  }
  if (slides.length > MAX_SLIDES) throw new CarouselError(`A carousel holds at most ${MAX_SLIDES} slides`);
  const colors: Record<string, string> = {};
  if (isRecord(raw.colors)) for (const [k, v] of Object.entries(raw.colors)) if (typeof v === "string") colors[k] = v;
  const now = new Date().toISOString();
  return {
    format: CAROUSEL_FORMAT,
    version: CAROUSEL_VERSION,
    id: str(raw.id) ?? slugify(str(raw.name) ?? "carousel"),
    name: str(raw.name) ?? "Carousel",
    ...(str(raw.brand) ? { brand: str(raw.brand) } : {}),
    engine,
    ...(str(raw.style) ? { style: str(raw.style) } : {}),
    ...(str(raw.theme) ? { theme: str(raw.theme) } : {}),
    aspect,
    runDir,
    slides,
    ...(typeof raw.caption === "string" ? { caption: raw.caption } : {}),
    ...(Array.isArray(raw.hashtags) ? { hashtags: raw.hashtags.filter((h): h is string => typeof h === "string") } : {}),
    ...(Object.keys(colors).length ? { colors } : {}),
    ...(raw.review !== undefined ? { review: raw.review } : {}),
    ...(isRecord(raw.brief) ? { brief: normalizeBrief(raw.brief) } : {}),
    createdAt: str(raw.createdAt) ?? now,
    updatedAt: str(raw.updatedAt) ?? now,
  };
}

/** Warnings a carousel should show before export (too few slides etc.). */
export function carouselWarnings(doc: CarouselDoc): string[] {
  const out: string[] = [];
  if (doc.slides.length < MIN_SLIDES) out.push(`Instagram needs at least ${MIN_SLIDES} slides (this has ${doc.slides.length}).`);
  const unrendered = doc.slides.filter((s) => !s.source).length;
  if (unrendered) out.push(`${unrendered} slide(s) have not been rendered yet.`);
  const stale = doc.slides.filter((s) => s.stale).length;
  if (stale) out.push(`${stale} slide(s) changed since their last render.`);
  return out;
}

// ---- Slide operations (pure; the file layer applies the matching change to the run) ----

export function moveSlide(doc: CarouselDoc, slideId: string, toIndex: number): CarouselDoc {
  const from = doc.slides.findIndex((s) => s.id === slideId);
  if (from < 0) throw new CarouselError(`No slide ${slideId}`);
  const to = Math.max(0, Math.min(doc.slides.length - 1, Math.round(toIndex)));
  if (from === to) return doc;
  const slides = [...doc.slides];
  const [s] = slides.splice(from, 1);
  slides.splice(to, 0, s!);
  return { ...doc, slides };
}

export function reorderSlides(doc: CarouselDoc, ids: readonly string[]): CarouselDoc {
  if (ids.length !== doc.slides.length || new Set(ids).size !== ids.length) {
    throw new CarouselError("order must list every slide id once");
  }
  const byId = new Map(doc.slides.map((s) => [s.id, s]));
  const slides = ids.map((id) => {
    const s = byId.get(id);
    if (!s) throw new CarouselError(`No slide ${id}`);
    return s;
  });
  return { ...doc, slides };
}

export function removeSlide(doc: CarouselDoc, slideId: string): CarouselDoc {
  if (!doc.slides.some((s) => s.id === slideId)) throw new CarouselError(`No slide ${slideId}`);
  return { ...doc, slides: doc.slides.filter((s) => s.id !== slideId) };
}

/** A fresh id for a copy of `base` that no slide uses yet ("02-easing-copy", "-copy2"...). */
export function copyId(doc: CarouselDoc, base: string): string {
  const ids = new Set(doc.slides.map((s) => s.id));
  for (let n = 1; ; n++) {
    const id = `${base}-copy${n === 1 ? "" : n}`;
    if (!ids.has(id)) return id;
  }
}

export function insertSlideAfter(doc: CarouselDoc, afterId: string | null, slide: CarouselSlide): CarouselDoc {
  if (doc.slides.length >= MAX_SLIDES) throw new CarouselError(`A carousel holds at most ${MAX_SLIDES} slides`);
  if (doc.slides.some((s) => s.id === slide.id)) throw new CarouselError(`Duplicate slide id ${slide.id}`);
  const at = afterId === null ? -1 : doc.slides.findIndex((s) => s.id === afterId);
  if (afterId !== null && at < 0) throw new CarouselError(`No slide ${afterId}`);
  const slides = [...doc.slides];
  slides.splice(at + 1, 0, slide);
  return { ...doc, slides };
}

export function updateSlide(doc: CarouselDoc, slideId: string, patch: Partial<Omit<CarouselSlide, "id">>): CarouselDoc {
  let found = false;
  const slides = doc.slides.map((s) => {
    if (s.id !== slideId) return s;
    found = true;
    return { ...s, ...patch };
  });
  if (!found) throw new CarouselError(`No slide ${slideId}`);
  return { ...doc, slides };
}

/** Whole bars for a video placed on a live slide: the slide's loop, or the video's own length rounded down to 2 s steps. */
export function loopTrim(slideDuration: number | undefined, videoDuration: number): { inPoint: number; outPoint: number; duration: number } {
  const bars = slideDuration && slideDuration > 0 ? slideDuration : Math.max(2, Math.floor(videoDuration / 2) * 2);
  const duration = Math.min(bars, Math.max(0, videoDuration));
  return { inPoint: 0, outPoint: duration, duration };
}

/** Numbered export names in slide order: 01.mp4, 02.png... */
export function exportNames(doc: CarouselDoc): Array<{ slideId: string; name: string; source?: string }> {
  const pad = doc.slides.length >= 10 ? 2 : 2;
  return doc.slides.map((s, i) => {
    const ext = s.source ? s.source.slice(s.source.lastIndexOf(".")).toLowerCase() : s.kind === "still" ? ".png" : ".mp4";
    return { slideId: s.id, name: `${String(i + 1).padStart(pad, "0")}${ext}`, ...(s.source ? { source: s.source } : {}) };
  });
}

/** caption.txt: caption, a blank line, then the hashtags on one line. */
export function captionText(doc: CarouselDoc): string {
  const tags = (doc.hashtags ?? []).map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  return [doc.caption?.trim() ?? "", tags].filter(Boolean).join("\n\n") + "\n";
}
