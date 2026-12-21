// DLT Cafe: Word Build V3 on a browser canvas, for the live 4:5 preview and the export. The
// drawing itself is packages/quotes/src/v3.ts; this file supplies what a browser has: canvas text
// metrics, the Helvetica Neue check, and the item's pictures (paper, photos, cutout, actor clip).
import {
  type ActorFrame,
  type Backdrop,
  drawCover,
  drawFrame,
  type FontSpec,
  fontString,
  layoutCover,
  layoutV3,
  layoutWarnings,
  type Measure,
  makeHelpers,
  type QuoteItem,
  readingTiming,
  scenesFor,
  splitHook,
  V3,
  type V3Layout,
  type CoverLayout,
  type Helpers,
  type LayoutWarning,
} from "@openreel/quotes";
import { batchFileUrl, characterFileUrl, libraryFileUrl, type BatchView } from "./quotes-api";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Canvas text metrics with the ink box, as the V3 layout needs them. */
export function makeMeasure(ctx: Ctx, family: string = V3.font): Measure {
  const cache = new Map<string, ReturnType<Measure>>();
  return (text, f: FontSpec) => {
    const k = `${f.weight}|${f.size}|${f.tracking ?? 0}|${text}`;
    const hit = cache.get(k);
    if (hit) return hit;
    ctx.save();
    ctx.font = fontString(f, family);
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${f.tracking ?? 0}px`;
    const m = ctx.measureText(text);
    ctx.restore();
    const r = { width: m.width, left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
    cache.set(k, r);
    return r;
  };
}

/**
 * Is Helvetica Neue really there in the weights V3 uses? Measured against two different
 * fallbacks: if a face is missing, both fall back and the widths match the fallbacks.
 * The spec says fail clearly rather than fall back silently.
 */
export function checkFonts(family: string = V3.font): { ok: boolean; missing: string[] } {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return { ok: false, missing: ["canvas"] };
  const sample = "Wealth is turning over 3AM";
  const width = (font: string) => {
    c.font = font;
    return c.measureText(sample).width;
  };
  const missing: string[] = [];
  for (const [w, name] of [
    [700, "Bold"],
    [500, "Medium"],
    [400, "Regular"],
  ] as const) {
    const mono = width(`${w} 40px monospace`);
    const serif = width(`${w} 40px serif`);
    const a = width(`${w} 40px "${family}", monospace`);
    const b = width(`${w} 40px "${family}", serif`);
    if (a === mono || b === serif || a !== b) missing.push(`${family} ${name}`);
  }
  return { ok: missing.length === 0, missing };
}

// ---- pictures ----

const imageCache = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => {
        imageCache.delete(url);
        reject(new Error(`Couldn't load ${decodeURIComponent(url.split("/").pop() ?? url)}`));
      };
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

/** Photos for an item: up to three from the brand library, starting at a place that varies by row. */
export function photosFor(view: BatchView, item: QuoteItem): string[] {
  const all = view.library.photos;
  if (item.media?.photo) return [item.media.photo, ...all.filter((p) => p !== item.media?.photo)].slice(0, 3);
  if (!all.length) return [];
  const n = Number(item.id.replace(/\D/g, "")) || 0;
  return [0, 1, 2].map((k) => all[(n + k) % all.length]!).filter((p, i, a) => a.indexOf(p) === i);
}

export interface ItemSources {
  readonly backdrop: Backdrop;
  /** Still cutout image, when the post shows a still. */
  readonly still?: HTMLImageElement;
  /** URL of the keyed actor clip, when the post shows a speaking actor. */
  readonly clipUrl?: string;
  readonly audioUrl?: string;
  readonly problems: string[];
}

export async function loadSources(view: BatchView, item: QuoteItem): Promise<ItemSources> {
  const brand = view.batch.brand;
  const problems: string[] = [];
  const get = async (url: string | null, what: string) => {
    if (!url) return undefined;
    try {
      return await loadImage(url);
    } catch {
      problems.push(`Missing ${what}`);
      return undefined;
    }
  };
  let backdrop: Backdrop = { kind: "cream" };
  if (item.background === "paper") {
    const paper = view.library.paper ? await get(libraryFileUrl(brand, view.library.paper), "paper texture") : undefined;
    if (!paper) problems.push("No paper texture in the brand's quote library: showing cream");
    backdrop = paper ? { kind: "paper", paper } : { kind: "cream" };
  } else if (item.background === "photo") {
    const photos = (await Promise.all(photosFor(view, item).map((p) => get(libraryFileUrl(brand, p), p)))).filter((x): x is HTMLImageElement => Boolean(x));
    if (!photos.length) problems.push("No photos in the brand's quote library: showing cream");
    backdrop = photos.length ? { kind: "photo", photos } : { kind: "cream" };
  }
  const character = item.characterId ? view.characters.find((c) => c.id === item.characterId) : undefined;
  let still: HTMLImageElement | undefined;
  let clipUrl: string | undefined;
  if (item.presenter === "still") {
    if (item.media?.cutout) still = await get(batchFileUrl(view.key, item.media.cutout), "cutout");
    else if (character?.cutout) still = await get(characterFileUrl(brand, character.id, character.cutout), `${character.name}'s cutout`);
    else problems.push(character ? `${character.name} has no cutout yet` : "No character for the still");
  } else if (item.presenter === "actor") {
    if (item.media?.clip) clipUrl = batchFileUrl(view.key, item.media.clip) ?? undefined;
    else problems.push("No actor clip yet: import a keyed WebM or MOV");
  }
  const audioUrl = item.media?.audio ? batchFileUrl(view.key, item.media.audio) ?? undefined : undefined;
  return { backdrop, ...(still ? { still } : {}), ...(clipUrl ? { clipUrl } : {}), ...(audioUrl ? { audioUrl } : {}), problems };
}

// ---- one item's post ----

export interface ItemPlan {
  readonly scenes: string[];
  readonly timing: number[];
  readonly total: number;
  readonly layout: V3Layout;
  readonly cover: CoverLayout;
}

/** Headline scenes and timing for an item: its own if set, else made from the script. */
export function planItem(item: QuoteItem, measure: Measure, fitTo?: number): ItemPlan {
  const scenes = item.phrases?.length ? [...item.phrases] : scenesFor(item.script);
  const timing = item.timing?.length === scenes.length ? [...item.timing] : readingTiming(scenes, fitTo ? { fitTo } : {});
  const total = timing.reduce((a, b) => a + b, 0);
  const { hook, body } = splitHook(item.script);
  return { scenes, timing, total, layout: layoutV3(scenes, measure), cover: layoutCover(hook, body, measure) };
}

export function itemWarnings(plan: ItemPlan, item: QuoteItem, actor?: { width: number; height: number }): LayoutWarning[] {
  return layoutWarnings(plan.layout, plan.cover, actor ? { ...actor, ...(item.actor ? { placement: item.actor } : {}) } : undefined);
}

let helpers: Helpers | null = null;
export function sharedHelpers(): Helpers {
  if (!helpers) helpers = makeHelpers((w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h }));
  return helpers;
}

export function actorFrameFor(item: QuoteItem, src: ItemSources, t: number, total: number, video?: HTMLVideoElement | VideoFrame | HTMLCanvasElement | OffscreenCanvas | null): ActorFrame | undefined {
  const placement = item.actor;
  if (item.presenter === "still" && src.still) return { image: src.still, width: src.still.naturalWidth, height: src.still.naturalHeight, push: total ? t / total : 0, ...(placement ? { placement } : {}) };
  if (item.presenter === "actor" && video) {
    const w = video instanceof HTMLVideoElement ? video.videoWidth : video instanceof VideoFrame ? video.displayWidth : video.width;
    const h = video instanceof HTMLVideoElement ? video.videoHeight : video instanceof VideoFrame ? video.displayHeight : video.height;
    if (w && h) return { image: video as CanvasImageSource & { width?: number; height?: number }, width: w, height: h, ...(placement ? { placement } : {}) };
  }
  return undefined;
}

export function drawItemFrame(ctx: Ctx, item: QuoteItem, plan: ItemPlan, src: ItemSources, handle: string, t: number, video?: HTMLVideoElement | VideoFrame | HTMLCanvasElement | OffscreenCanvas | null): void {
  const actor = actorFrameFor(item, src, t, plan.total, video);
  drawFrame(ctx, plan.layout, plan.timing, t, { backdrop: src.backdrop, handle, helpers: sharedHelpers(), ...(actor ? { actor } : {}) });
}

export function drawItemCover(ctx: Ctx, item: QuoteItem, plan: ItemPlan, src: ItemSources, handle: string, video?: HTMLVideoElement | HTMLCanvasElement | OffscreenCanvas | null): void {
  const actor = actorFrameFor(item, src, 0, plan.total, video);
  drawCover(ctx, plan.cover, { backdrop: src.backdrop, handle, helpers: sharedHelpers(), ...(actor ? { actor } : {}) });
}
