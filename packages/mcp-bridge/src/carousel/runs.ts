// DLT Cafe: carousel documents on top of carousel-studio run folders.
//
//   live    <dir>/carousel.json  {title, handle, caption, slides:[names]}   (engines/live-carousel)
//           <dir>/src/<name>.html  the slide source;  renders/slide-<name>.mp4  the render
//           <dir>/theme.json  the 8-token palette;  build.py makes slides/<name>/index.html
//   static  <run>/plan.json  {template, handle, slides:[{index, headline...}]}  (engines/carousel)
//           <run>/slides/slideNN.png  the render
//
// The run's files stay the source of truth for what is on a slide; the document
// (<dir>/carousel.openreel.json) adds order, notes, caption, review, brand and brief.
// Every write to a run file is recorded first in <dir>/.openreel/history.json so the
// person (or the agent) can undo it.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contrastWarning, parseHex, recolourCss, shade, ventureName } from "../../../carousel/src/brand";
import {
  CAROUSEL_FILE,
  CAROUSEL_FORMAT,
  CAROUSEL_VERSION,
  type CarouselDoc,
  type CarouselSlide,
  CarouselError,
  captionText,
  carouselWarnings,
  copyId,
  exportNames,
  loopTrim,
  MAX_SLIDES,
  normalizeCarousel,
  removeSlide as removeFromDoc,
  reorderSlides as reorderDoc,
  slugify,
  updateSlide,
} from "../../../carousel/src/model";
import { applyHtmlPart, applyPlanPart, htmlParts, planParts, readDuration, type SlidePart, templateTokens } from "../../../carousel/src/parts";
import { brandSheet } from "./brands";
import {
  approvedPath,
  IMAGE_EXT,
  isDir,
  isFile,
  liveEngine,
  livePython,
  safeJoin,
  staticEngine,
  staticPython,
  venturesRoot,
  VIDEO_EXT,
  workspaceDir,
  isInside,
  isVenture,
} from "./config";
import { check, type JobContext, run, startJob } from "./jobs";
import { listCarouselStyles, roleMaps } from "./styles";

type Json = Record<string, unknown>;

function readJson<T = Json>(file: string): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch (error) {
    throw new CarouselError(`Can't read ${path.basename(file)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const tryJson = <T = Json>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
};

export function engineOf(dir: string): "live" | "static" | null {
  if (isFile(path.join(dir, "carousel.json")) && isDir(path.join(dir, "src"))) return "live";
  if (isFile(path.join(dir, "plan.json"))) return "static";
  return null;
}

/** Resolve and check a run folder the caller named. */
export function resolveRun(dir: string): string {
  const real = approvedPath(dir);
  if (!real || !isDir(real)) throw new CarouselError("That folder is not inside the approved folders (~/DLT-Cafe by default) or does not exist");
  if (!engineOf(real)) throw new CarouselError("Not a carousel-studio run: expected carousel.json + src/ (live) or plan.json (static)");
  return real;
}

function brandOf(dir: string): string | undefined {
  const root = approvedPath(venturesRoot());
  if (!root || !isInside(dir, root)) return undefined;
  const v = path.relative(root, dir).split(path.sep)[0];
  return isVenture(v) ? v : undefined;
}

// ---- history (undo / redo) ----

interface HistoryEntry {
  readonly label: string;
  readonly at: string;
  readonly files: Array<{ rel: string; before: string | null }>;
}
interface History {
  undo: HistoryEntry[];
  redo: HistoryEntry[];
}
const HISTORY_MAX = 60;
const historyFile = (dir: string): string => path.join(dir, ".openreel", "history.json");
function readHistory(dir: string): History {
  const h = tryJson<History>(historyFile(dir));
  return h && Array.isArray(h.undo) && Array.isArray(h.redo) ? h : { undo: [], redo: [] };
}
function writeHistory(dir: string, h: History): void {
  mkdirSync(path.dirname(historyFile(dir)), { recursive: true });
  writeFileSync(historyFile(dir), JSON.stringify(h));
}
const readOrNull = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** Write several run files as one undoable step. `files`: rel path -> new text (null deletes the record of it). */
function writeFiles(dir: string, label: string, files: Record<string, string>): void {
  const entry: HistoryEntry = { label, at: new Date().toISOString(), files: Object.keys(files).map((rel) => ({ rel, before: readOrNull(path.join(dir, rel)) })) };
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  const h = readHistory(dir);
  h.undo.push(entry);
  if (h.undo.length > HISTORY_MAX) h.undo.splice(0, h.undo.length - HISTORY_MAX);
  h.redo = [];
  writeHistory(dir, h);
}

function swapEntry(dir: string, entry: HistoryEntry): HistoryEntry {
  const back: HistoryEntry = { label: entry.label, at: new Date().toISOString(), files: entry.files.map((f) => ({ rel: f.rel, before: readOrNull(path.join(dir, f.rel)) })) };
  for (const f of entry.files) {
    const full = path.join(dir, f.rel);
    if (f.before === null) {
      if (existsSync(full)) renameSync(full, path.join(path.dirname(full), `_undone-${Date.now()}-${path.basename(full)}`));
    } else {
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, f.before);
    }
  }
  return back;
}

export function undo(dir: string, redo = false): { label: string | null; history: { undo: string[]; redo: string[] } } {
  const h = readHistory(dir);
  const from = redo ? h.redo : h.undo;
  const entry = from.pop();
  if (!entry) return { label: null, history: historyLabels(h) };
  (redo ? h.undo : h.redo).push(swapEntry(dir, entry));
  writeHistory(dir, h);
  markStaleFromFiles(dir, entry.files.map((f) => f.rel));
  return { label: entry.label, history: historyLabels(h) };
}
const historyLabels = (h: History) => ({ undo: h.undo.map((e) => e.label), redo: h.redo.map((e) => e.label) });
export const historyOf = (dir: string) => historyLabels(readHistory(dir));

// ---- reading a run into a document ----

function liveSlides(dir: string): CarouselSlide[] {
  const cfg = readJson<{ slides?: unknown[] }>(path.join(dir, "carousel.json"));
  const names = (cfg.slides ?? []).filter((n): n is string => typeof n === "string" && /^[\w.-]+$/.test(n));
  return names
    .filter((n) => isFile(path.join(dir, "src", `${n}.html`)))
    .map((name) => {
      const html = readOrNull(path.join(dir, "src", `${name}.html`)) ?? "";
      const render = `renders/slide-${name}.mp4`;
      const duration = readDuration(html);
      return { id: name, kind: "html" as const, html: `src/${name}.html`, ...(isFile(path.join(dir, render)) ? { source: render } : {}), ...(duration ? { duration } : {}) };
    });
}

function staticSlides(dir: string): CarouselSlide[] {
  const plan = readJson<{ slides?: Json[] }>(path.join(dir, "plan.json"));
  return (plan.slides ?? [])
    .filter((s) => typeof s.index === "number")
    .map((s) => {
      const index = s.index as number;
      const own = `slides/slide${String(index).padStart(2, "0")}.png`;
      return { id: `s${index}`, kind: "still" as const, planIndex: index, ...(isFile(path.join(dir, own)) ? { source: own } : {}) };
    });
}

function staticStyleId(plan: Json, fallback?: string): string | undefined {
  const tpl = typeof plan.template === "string" ? plan.template : "template.html";
  const hit = listCarouselStyles().styles.find((s) => s.engine === "static" && s.template === path.basename(tpl));
  return hit?.id ?? fallback;
}

/** The document for a run, created on first open and reconciled with the run's files every time. */
export function loadDoc(dir: string): CarouselDoc {
  const engine = engineOf(dir);
  if (!engine) throw new CarouselError("Not a carousel-studio run");
  const file = path.join(dir, CAROUSEL_FILE);
  const existing = tryJson(file);
  let prev: CarouselDoc | null = null;
  if (existing) {
    try {
      prev = normalizeCarousel(existing);
    } catch {
      prev = null;
    }
  }
  const fresh = engine === "live" ? liveSlides(dir) : staticSlides(dir);
  const old = new Map((prev?.slides ?? []).map((s) => [s.id, s]));
  const slides = fresh.map((s) => {
    const o = old.get(s.id);
    return { ...s, ...(o?.notes ? { notes: o.notes } : {}), ...(o?.stale && s.source ? { stale: true } : {}) };
  });
  const now = new Date().toISOString();
  let base: Json;
  if (engine === "live") {
    const cfg = readJson<Json>(path.join(dir, "carousel.json"));
    const theme = tryJson<Json>(path.join(dir, "theme.json"));
    base = {
      name: (cfg.title as string) || path.basename(dir),
      style: "house",
      ...(typeof theme?.name === "string" ? { theme: theme.name } : {}),
      ...(typeof cfg.caption === "string" && cfg.caption ? { caption: cfg.caption } : {}),
    };
  } else {
    const plan = readJson<Json>(path.join(dir, "plan.json"));
    const style = staticStyleId(plan, prev?.style);
    base = { name: (plan.topic as string) || (plan.slug as string) || path.basename(dir), ...(style ? { style } : {}), ...(typeof plan.caption === "string" ? { caption: plan.caption } : {}) };
  }
  const brand = prev?.brand ?? brandOf(dir);
  return normalizeCarousel({
    ...base,
    ...(prev ?? {}),
    format: CAROUSEL_FORMAT,
    version: CAROUSEL_VERSION,
    id: prev?.id ?? slugify(String(base.name)),
    engine,
    ...(brand ? { brand } : {}),
    aspect: prev?.aspect ?? "4:5",
    runDir: dir,
    slides,
    createdAt: prev?.createdAt ?? now,
    updatedAt: prev?.updatedAt ?? now,
  });
}

export function saveDoc(doc: CarouselDoc): CarouselDoc {
  const next = normalizeCarousel({ ...doc, updatedAt: new Date().toISOString() });
  writeFileSync(path.join(next.runDir, CAROUSEL_FILE), JSON.stringify(next, null, 2));
  return next;
}

/** Fields the page and the agent may change on the document itself (not slide content). */
export function patchDoc(dir: string, patch: Json): CarouselDoc {
  const doc = loadDoc(dir);
  const allowed: Json = {};
  for (const k of ["name", "caption", "hashtags", "review", "aspect", "brief", "brand"] as const) if (k in patch) allowed[k] = patch[k];
  if ("brand" in allowed && allowed.brand !== undefined && !isVenture(allowed.brand)) throw new CarouselError("Unknown brand");
  if (patch.slideNotes && typeof patch.slideNotes === "object") {
    let d: CarouselDoc = { ...doc, ...allowed } as CarouselDoc;
    for (const [id, notes] of Object.entries(patch.slideNotes as Json)) d = updateSlide(d, id, { notes: String(notes ?? "") });
    return saveDoc(d);
  }
  return saveDoc({ ...doc, ...allowed } as CarouselDoc);
}

function markStale(dir: string, ids: readonly string[] | "all"): void {
  const doc = loadDoc(dir);
  saveDoc({ ...doc, slides: doc.slides.map((s) => (ids === "all" || ids.includes(s.id) ? { ...s, stale: Boolean(s.source) } : s)) });
}
function markStaleFromFiles(dir: string, rels: readonly string[]): void {
  if (rels.some((r) => r === "theme.json" || r === "plan.json" || r === "dltcafe-brand.css" || r === "template.html")) markStale(dir, "all");
  else markStale(dir, rels.filter((r) => r.startsWith("src/")).map((r) => path.basename(r, ".html")));
}

// ---- slide parts (the control panel) ----

function slideOf(doc: CarouselDoc, id: string): CarouselSlide {
  const s = doc.slides.find((x) => x.id === id);
  if (!s) throw new CarouselError(`No slide ${id}`);
  return s;
}

function templateText(_dir: string, plan: Json): string {
  const name = typeof plan.template === "string" ? plan.template : "template.html";
  const file = path.isAbsolute(name) ? name : path.join(staticEngine(), "scripts", name);
  return readOrNull(file) ?? "";
}

/** The brand's palette: the only colours the colour fields offer (never invented ones). */
export function palette(doc: CarouselDoc): Array<{ token: string; hex: string }> {
  if (!doc.brand) return [];
  const colors = brandSheet(doc.brand).sheet.colors ?? {};
  return Object.entries(colors)
    .filter((e): e is [string, string] => typeof e[1] === "string" && Boolean(parseHex(e[1])))
    .map(([token, hex]) => ({ token, hex }));
}

const LIVE_COLOR_ROLES = ["hero", "paper", "accent", "ink"] as const;
const LIVE_THEMES = (): Record<string, { colors?: Record<string, string> }> => tryJson(path.join(liveEngine(), "templates", "themes.json")) ?? {};

function colourOptions(doc: CarouselDoc): string[] {
  const p = palette(doc).map((c) => c.hex);
  if (p.length) return p;
  if (doc.engine === "live") {
    // No brand colours: the house themes' own colours (defined by the engine, not invented).
    const all = new Set<string>();
    for (const t of Object.values(LIVE_THEMES())) for (const r of LIVE_COLOR_ROLES) if (t.colors?.[r]) all.add(t.colors[r]!.toLowerCase());
    return [...all];
  }
  return [];
}

export interface PartsResult {
  readonly slideId: string;
  readonly parts: SlidePart[];
  readonly palette: Array<{ token: string; hex: string }>;
  readonly colourOptions: string[];
  readonly warnings: string[];
}

export function slideParts(dir: string, slideId: string): PartsResult {
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  const parts: SlidePart[] = [];
  const warnings: string[] = [];
  const opts = colourOptions(doc);
  if (doc.engine === "live") {
    const html = readOrNull(path.join(dir, slide.html ?? `src/${slide.id}.html`)) ?? "";
    parts.push(...htmlParts(html));
    const dur = readDuration(html);
    if (dur) parts.push({ key: "duration", label: "Loop length", type: "duration", group: "timing", value: dur, scope: "slide", source: "duration", options: [4, 6, 8] });
    if (!parts.some((p) => p.source === "html")) warnings.push("This slide has no data-edit marks yet; edit its text in the Advanced tab.");
    const theme = tryJson<{ colors?: Record<string, string> }>(path.join(dir, "theme.json"));
    for (const r of LIVE_COLOR_ROLES) {
      parts.push({ key: `color:${r}`, label: { hero: "Background", paper: "Type", accent: "Accent", ink: "Dark type" }[r], type: "color", group: "colour", value: theme?.colors?.[r] ?? null, scope: "carousel", source: "plan-level", options: opts });
    }
    const c = theme?.colors;
    if (c?.paper && c.hero) {
      const w = contrastWarning(c.paper, c.hero);
      if (w) warnings.push(`Type on background: ${w}`);
    }
  } else {
    const plan = readJson<Json>(path.join(dir, "plan.json"));
    const entry = ((plan.slides as Json[]) ?? []).find((s) => s.index === slide.planIndex) ?? {};
    parts.push(...planParts(entry, plan, templateTokens(templateText(dir, plan))));
    const roles = doc.style ? roleMaps()[doc.style] : undefined;
    const overrides = (plan.dltcafe_colors as Record<string, string>) ?? {};
    const brandColors = doc.brand ? brandSheet(doc.brand).sheet.colors ?? {} : {};
    for (const role of Object.keys(roles ?? {})) {
      parts.push({ key: `color:${role}`, label: `Colour · ${role.replace("_", " ")}`, type: "color", group: "colour", value: overrides[role] ?? brandColors[role] ?? null, scope: "carousel", source: "plan-level", options: opts });
    }
    if (roles && !opts.length) warnings.push(doc.brand ? `${ventureName(doc.brand)} has no colours yet: add them to its brand doc to recolour.` : "Pick a brand to recolour this style.");
    const text = overrides.text ?? brandColors.text;
    const bg = overrides.background ?? brandColors.background;
    if (text && bg) {
      const w = contrastWarning(text, bg);
      if (w) warnings.push(`Text on background: ${w}`);
    }
  }
  return { slideId, parts, palette: palette(doc), colourOptions: opts, warnings };
}

/** Rewrite dltcafe-brand.css (static runs) from the brand and the run's colour choices. */
function brandCssFor(doc: CarouselDoc, plan: Json): string {
  const roles = doc.style ? roleMaps()[doc.style] : undefined;
  if (!roles) return "";
  const colors: Record<string, string> = { ...((doc.brand ? brandSheet(doc.brand).sheet.colors : {}) as Record<string, string>) };
  const overrides: Record<string, string> = {};
  for (const [role, hex] of Object.entries((plan.dltcafe_colors as Record<string, string>) ?? {})) {
    if (!parseHex(hex)) continue;
    colors[`__role_${role}`] = hex;
    overrides[role] = `__role_${role}`;
  }
  return recolourCss(roles, colors, overrides);
}

export interface ApplyResult {
  readonly changed: string[];
  readonly stale: string[];
  readonly warnings: string[];
}

/** Set one part on a slide (or on every slide that has it when `everywhere`). */
export async function applyPart(dir: string, slideId: string, key: string, value: string | number | null, everywhere = false): Promise<ApplyResult> {
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  if (key.startsWith("color:")) return applyColour(dir, doc, key.slice(6), value);
  if (doc.engine === "live") {
    if (value === null) throw new CarouselError("A value is required");
    const targets = everywhere ? doc.slides : [slide];
    const files: Record<string, string> = {};
    for (const s of targets) {
      const rel = s.html ?? `src/${s.id}.html`;
      const html = readOrNull(path.join(dir, rel)) ?? "";
      if (everywhere && s.id !== slideId && !htmlParts(html).some((p) => p.key === key) && key !== "duration") continue;
      files[rel] = applyHtmlPart(html, key, value);
    }
    writeFiles(dir, `${key} on ${everywhere ? "every slide" : slideId}`, files);
    const ids = Object.keys(files).map((r) => path.basename(r, ".html"));
    markStale(dir, ids);
    await buildLive(dir, ids).catch(() => undefined);
    return { changed: ids, stale: ids, warnings: [] };
  }
  const plan = readJson<Json>(path.join(dir, "plan.json"));
  let next = plan;
  const ids: string[] = [];
  const targets = everywhere ? doc.slides : [slide];
  for (const s of targets) {
    next = applyPlanPart(next, s.planIndex ?? -1, key, value);
    ids.push(s.id);
  }
  writeFiles(dir, `${key} on ${everywhere ? "every slide" : slideId}`, { "plan.json": JSON.stringify(next, null, 2) });
  const level = ["handle", "tagline", "brand_label", "logo"].includes(key);
  markStale(dir, level ? "all" : ids);
  return { changed: level ? doc.slides.map((s) => s.id) : ids, stale: level ? doc.slides.map((s) => s.id) : ids, warnings: [] };
}

async function applyColour(dir: string, doc: CarouselDoc, role: string, value: string | number | null): Promise<ApplyResult> {
  const hex = value === null || value === "" ? null : String(value).toLowerCase();
  const allowed = colourOptions(doc).map((h) => h.toLowerCase());
  if (hex && !allowed.includes(hex)) {
    throw new CarouselError(allowed.length ? `Use one of the brand's colours: ${allowed.join(", ")}` : "This brand has no colours yet: add them to its brand doc (never invented colours)");
  }
  const all = doc.slides.map((s) => s.id);
  const warnings: string[] = [];
  if (doc.engine === "live") {
    if (!(LIVE_COLOR_ROLES as readonly string[]).includes(role)) throw new CarouselError(`Unknown colour ${role}`);
    if (!hex) throw new CarouselError("Pick a colour");
    const theme = tryJson<{ name?: string; about?: string; colors?: Record<string, string> }>(path.join(dir, "theme.json")) ?? { name: "custom", colors: {} };
    const colors = { ...(theme.colors ?? {}), [role]: hex };
    if (role === "hero") Object.assign(colors, { "hero-hi": shade(hex, 0.15), "hero-deep": shade(hex, -0.2) });
    if (role === "accent") Object.assign(colors, { "accent-hi": shade(hex, 0.3), "accent-deep": shade(hex, -0.15) });
    writeFiles(dir, `colour ${role}`, { "theme.json": JSON.stringify({ ...theme, name: theme.name === "custom" || !theme.name ? "custom" : `${theme.name}`, colors }, null, 2) });
    if (colors.paper && colors.hero) {
      const w = contrastWarning(colors.paper, colors.hero);
      if (w) warnings.push(`Type on background: ${w}`);
    }
    markStale(dir, "all");
    await buildLive(dir, all).catch(() => undefined);
    return { changed: all, stale: all, warnings };
  }
  const plan = readJson<Json>(path.join(dir, "plan.json"));
  const map = { ...((plan.dltcafe_colors as Record<string, string>) ?? {}) };
  if (hex) map[role] = hex;
  else delete map[role];
  const next = { ...plan, dltcafe_colors: map };
  writeFiles(dir, `colour ${role}`, { "plan.json": JSON.stringify(next, null, 2), "dltcafe-brand.css": brandCssFor(doc, next) });
  markStale(dir, "all");
  return { changed: all, stale: all, warnings };
}

// ---- slide order, copies, removal ----

export function reorder(dir: string, ids: readonly string[]): CarouselDoc {
  const doc = reorderDoc(loadDoc(dir), ids);
  if (doc.engine === "live") {
    const cfg = readJson<Json>(path.join(dir, "carousel.json"));
    writeFiles(dir, "reorder slides", { "carousel.json": JSON.stringify({ ...cfg, slides: doc.slides.map((s) => s.id) }, null, 2) });
  } else {
    const plan = readJson<{ slides: Json[] }>(path.join(dir, "plan.json"));
    const byIndex = new Map(plan.slides.map((s) => [s.index, s]));
    writeFiles(dir, "reorder slides", { "plan.json": JSON.stringify({ ...plan, slides: doc.slides.map((s) => byIndex.get(s.planIndex)).filter(Boolean) }, null, 2) });
  }
  return saveDoc(loadDoc(dir));
}

export function duplicate(dir: string, slideId: string): { doc: CarouselDoc; newId: string } {
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  if (doc.slides.length >= MAX_SLIDES) throw new CarouselError(`A carousel holds at most ${MAX_SLIDES} slides`);
  if (doc.engine === "live") {
    const newId = copyId(doc, slideId);
    const cfg = readJson<{ slides: string[] }>(path.join(dir, "carousel.json"));
    const order = [...cfg.slides];
    order.splice(order.indexOf(slideId) + 1, 0, newId);
    writeFiles(dir, `copy ${slideId}`, {
      [`src/${newId}.html`]: readOrNull(path.join(dir, slide.html ?? `src/${slideId}.html`)) ?? "",
      "carousel.json": JSON.stringify({ ...cfg, slides: order }, null, 2),
    });
    return { doc: saveDoc(loadDoc(dir)), newId };
  }
  const plan = readJson<{ slides: Json[] }>(path.join(dir, "plan.json"));
  const next = Math.max(0, ...plan.slides.map((s) => Number(s.index) || 0)) + 1;
  const at = plan.slides.findIndex((s) => s.index === slide.planIndex);
  const slides = [...plan.slides];
  slides.splice(at + 1, 0, { ...plan.slides[at], index: next, out_file: undefined });
  writeFiles(dir, `copy ${slideId}`, { "plan.json": JSON.stringify({ ...plan, slides }, null, 2) });
  return { doc: saveDoc(loadDoc(dir)), newId: `s${next}` };
}

export function remove(dir: string, slideId: string): CarouselDoc {
  const doc = removeFromDoc(loadDoc(dir), slideId);
  if (doc.engine === "live") {
    const cfg = readJson<{ slides: string[] }>(path.join(dir, "carousel.json"));
    // The src file stays (build skips names not listed); undo puts the slide back in the list.
    writeFiles(dir, `delete ${slideId}`, { "carousel.json": JSON.stringify({ ...cfg, slides: cfg.slides.filter((n) => n !== slideId) }, null, 2) });
  } else {
    const plan = readJson<{ slides: Json[] }>(path.join(dir, "plan.json"));
    const idx = Number(slideId.slice(1));
    writeFiles(dir, `delete ${slideId}`, { "plan.json": JSON.stringify({ ...plan, slides: plan.slides.filter((s) => s.index !== idx) }, null, 2) });
  }
  return saveDoc(loadDoc(dir));
}

// ---- Advanced: the slide's code ----

export function getCode(dir: string, slideId: string): { kind: "html" | "template"; path: string; text: string; shared: boolean } {
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  if (doc.engine === "live") {
    const rel = slide.html ?? `src/${slide.id}.html`;
    return { kind: "html", path: rel, text: readOrNull(path.join(dir, rel)) ?? "", shared: false };
  }
  const plan = readJson<Json>(path.join(dir, "plan.json"));
  return { kind: "template", path: "template.html", text: templateText(dir, plan), shared: true };
}

const MAX_CODE = 2_000_000;
export async function putCode(dir: string, slideId: string, text: string): Promise<ApplyResult> {
  if (typeof text !== "string" || text.length > MAX_CODE) throw new CarouselError("Code must be text under 2 MB");
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  if (doc.engine === "live") {
    const rel = slide.html ?? `src/${slide.id}.html`;
    writeFiles(dir, `code of ${slideId}`, { [rel]: text });
    markStale(dir, [slideId]);
    await buildLive(dir, [slideId]).catch(() => undefined);
    return { changed: [slideId], stale: [slideId], warnings: [] };
  }
  // Static: the template is shared by every slide; the run gets its own copy.
  const plan = readJson<Json>(path.join(dir, "plan.json"));
  writeFiles(dir, "template code", { "template.html": text, "plan.json": JSON.stringify({ ...plan, template: path.join(dir, "template.html") }, null, 2) });
  const all = doc.slides.map((s) => s.id);
  markStale(dir, "all");
  return { changed: all, stale: all, warnings: ["The template is shared: every slide changes."] };
}

// ---- preview ----

/** Static slide HTML with the run's colours (self-contained: images are data URIs). */
export async function staticSlideHtml(dir: string, slideId: string): Promise<string> {
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  const r = check(
    await run(staticPython(), [path.join(staticEngine(), "scripts", "dltcafe_slide.py"), "html", "--plan", path.join(dir, "plan.json"), "--index", String(slide.planIndex)], {
      cwd: path.join(staticEngine(), "scripts"),
      env: { CAROUSEL_WORKSPACE: staticWorkspace(dir) },
      timeoutMs: 30_000,
    }),
    "Slide preview",
  );
  return r.stdout;
}

/** The workspace a static run belongs to (<ws>/runs/<run>): the engine resolves relative media from it. */
function staticWorkspace(dir: string): string {
  return path.basename(path.dirname(dir)) === "runs" ? path.dirname(path.dirname(dir)) : dir;
}

/** Build live slides (fast: assembles slides/<name>/index.html for the preview and the render). */
export async function buildLive(dir: string, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  check(await run(livePython(), [path.join(dir, "build.py"), ...ids], { cwd: dir, timeoutMs: 60_000 }), "Build");
}

/** A file in the run folder pages may load (renders, built slides and their assets). */
export function runFile(dir: string, rel: string): string | null {
  const full = safeJoin(dir, rel);
  if (!full) return null;
  return isFile(full) ? full : null;
}

// ---- media in style slots ----

export const STATIC_SLOTS = ["bg_file", "subject_file", "flora", "logo"] as const;

export interface MediaResult extends ApplyResult {
  readonly slot: string;
  readonly file: string;
  readonly trim?: { inPoint: number; outPoint: number; duration: number };
}

async function probeDuration(file: string): Promise<number | null> {
  const r = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { timeoutMs: 20_000 });
  const n = Number(r.stdout.trim());
  return r.code === 0 && Number.isFinite(n) ? n : null;
}

/** Put an image or video into a slide's slot. Videos on live slides are cut to the slide's loop (whole bars). */
export async function setMedia(dir: string, slideId: string, slot: string | undefined, source: string): Promise<MediaResult> {
  const file = approvedPath(source);
  if (!file || !isFile(file)) throw new CarouselError("Pick a file inside the approved folders (~/DLT-Cafe by default)");
  const ext = path.extname(file).toLowerCase();
  const isVideo = VIDEO_EXT.has(ext);
  if (!IMAGE_EXT.has(ext) && !isVideo) throw new CarouselError("Use an image (jpg, png, webp) or a video (mp4, mov, webm)");
  const doc = loadDoc(dir);
  const slide = slideOf(doc, slideId);
  const safeName = (n: string): string => n.replace(/[^\w.-]+/g, "-");
  if (doc.engine === "static") {
    if (isVideo) throw new CarouselError("Static styles take images; use a live style for video");
    const target = slot ?? "bg_file";
    if (!(STATIC_SLOTS as readonly string[]).includes(target)) throw new CarouselError(`Static slots: ${STATIC_SLOTS.join(", ")}`);
    mkdirSync(path.join(dir, "media"), { recursive: true });
    const dest = path.join(dir, "media", `${slideId}-${target}-${safeName(path.basename(file))}`);
    copyFileSync(file, dest);
    const r = await applyPart(dir, slideId, target, dest);
    return { ...r, slot: target, file: dest };
  }
  // Live: the slot is an image/video part (data-edit kind image|video) on the slide.
  const rel = slide.html ?? `src/${slide.id}.html`;
  const html = readOrNull(path.join(dir, rel)) ?? "";
  const slots = htmlParts(html).filter((p) => p.type === "image" || p.type === "video");
  const part = slot ? slots.find((p) => p.key === slot) : slots.find((p) => (isVideo ? p.type === "video" : p.type === "image")) ?? slots[0];
  if (!part) throw new CarouselError("This slide has no media slot (data-edit with data-edit-kind image or video). Add one in the Advanced tab, or ask the agent to.");
  const assets = path.join(dir, "assets", slide.id);
  mkdirSync(assets, { recursive: true });
  let name = safeName(path.basename(file));
  let trim: MediaResult["trim"];
  if (isVideo) {
    const dur = await probeDuration(file);
    trim = loopTrim(slide.duration, dur ?? slide.duration ?? 6);
    name = `${path.basename(name, ext)}-loop.mp4`;
    check(
      await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-t", String(trim.duration), "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path.join(assets, name)], { timeoutMs: 300_000 }),
      "Trimming the video",
    );
  } else {
    copyFileSync(file, path.join(assets, name));
  }
  const r = await applyPart(dir, slideId, part.key, `assets/${name}`);
  return { ...r, slot: part.key, file: path.join(assets, name), ...(trim ? { trim } : {}) };
}

// ---- render (jobs) ----

export function renderJob(dir: string, ids?: readonly string[]) {
  const doc = loadDoc(dir);
  const targets = ids && ids.length ? doc.slides.filter((s) => ids.includes(s.id)) : doc.slides;
  if (!targets.length) throw new CarouselError("No slides to render");
  return startJob("render", `Render ${targets.length === doc.slides.length ? "all slides" : targets.map((s) => s.id).join(", ")}`, { runDir: dir, slideIds: targets.map((s) => s.id) }, async (ctx) => {
    await renderSlides(ctx, dir, targets);
    return { rendered: targets.map((s) => s.id) };
  });
}

async function renderSlides(ctx: JobContext, dir: string, targets: readonly CarouselSlide[]): Promise<void> {
  const doc = loadDoc(dir);
  if (doc.engine === "live") {
    check(await ctx.run(livePython(), [path.join(liveEngine(), "scripts", "render_all.py"), dir, "--only", ...targets.map((s) => s.id)], { cwd: dir, timeoutMs: 30 * 60_000 }), "Render");
  } else {
    for (const s of targets) {
      ctx.log(`rendering ${s.id}`);
      check(
        await ctx.run(staticPython(), [path.join(staticEngine(), "scripts", "dltcafe_slide.py"), "render", "--plan", path.join(dir, "plan.json"), "--index", String(s.planIndex)], {
          cwd: path.join(staticEngine(), "scripts"),
          env: { CAROUSEL_WORKSPACE: staticWorkspace(dir) },
          timeoutMs: 5 * 60_000,
        }),
        `Render ${s.id}`,
      );
    }
  }
  const after = loadDoc(dir);
  const done = new Set(targets.map((s) => s.id));
  saveDoc({ ...after, slides: after.slides.map((s) => (done.has(s.id) ? { ...s, stale: false } : s)) });
}

// ---- create ----

export interface CreateArgs {
  readonly brand?: string;
  readonly style: string;
  readonly topic: string;
  readonly title?: string;
  readonly slides?: number;
  readonly handle?: string;
  readonly aspect?: "4:5" | "1:1" | "9:16";
  readonly media?: readonly string[];
  readonly render?: boolean;
  /** Where to put it when there is no brand (defaults to ~/DLT-Cafe/01-group/03-design-creative/active/carousels). */
  readonly workspace?: string;
}

function uniqueDir(parent: string, slug: string): string {
  let d = path.join(parent, slug);
  for (let n = 2; existsSync(d); n++) d = path.join(parent, `${slug}-${n}`);
  return d;
}

export function createJob(args: CreateArgs) {
  if (!args.topic || !args.topic.trim()) throw new CarouselError("A topic is required");
  if (args.brand && !isVenture(args.brand)) throw new CarouselError("Unknown brand");
  const media = (args.media ?? []).map((m) => {
    const p = approvedPath(m);
    if (!p || !isFile(p)) throw new CarouselError(`Media must be files inside the approved folders: ${m}`);
    return p;
  });
  const styles = listCarouselStyles(args.brand);
  if (!styles.ok) throw new CarouselError(styles.error ?? "carousel-studio not found");
  const style = styles.styles.find((s) => s.id === args.style);
  if (!style) throw new CarouselError(`Unknown style ${args.style}. Styles: ${styles.styles.map((s) => s.id).join(", ")}`);
  const ws = args.brand ? workspaceDir(args.brand) : approvedPath(args.workspace ?? "") ?? path.join(path.dirname(venturesRoot()), "01-group", "03-design-creative", "active", "carousels");
  const handle = args.handle ?? (args.brand ? brandSheet(args.brand).sheet.handle : undefined);
  const slug = slugify(args.title || args.topic, 40);
  const count = Math.max(2, Math.min(MAX_SLIDES, Math.round(args.slides ?? 6)));
  return startJob("create", `New carousel: ${args.title || args.topic}`, {}, async (ctx) => {
    mkdirSync(ws, { recursive: true });
    let dir: string;
    if (style.engine === "live") {
      const theme = style.id.slice("live:".length);
      dir = uniqueDir(path.join(ws, "motion"), slug);
      mkdirSync(path.dirname(dir), { recursive: true });
      const isBrandTheme = args.brand && theme === args.brand;
      check(
        await ctx.run(livePython(), [
          path.join(liveEngine(), "scripts", "new_carousel.py"),
          dir,
          "--mode",
          media.some((m) => IMAGE_EXT.has(path.extname(m).toLowerCase())) ? "photo" : "motion",
          "--theme",
          isBrandTheme ? "cobalt" : theme,
          "--title",
          args.title || args.topic,
          "--handle",
          (handle ?? "your_handle").replace(/^@/, ""),
          "--caption",
          "",
          ...(media.length ? ["--images", ...media.filter((m) => IMAGE_EXT.has(path.extname(m).toLowerCase()))] : []),
        ], { timeoutMs: 120_000 }),
        "New live carousel",
      );
      if (isBrandTheme && style.colors) writeFileSync(path.join(dir, "theme.json"), JSON.stringify({ name: args.brand, about: style.name, colors: style.colors }, null, 2));
    } else {
      const r = check(
        await ctx.run(staticPython(), [path.join(staticEngine(), "scripts", "carousel_run.py"), "init", slug], { cwd: path.join(staticEngine(), "scripts"), env: { CAROUSEL_WORKSPACE: ws }, timeoutMs: 60_000 }),
        "New static carousel",
      );
      dir = r.stdout.trim().split("\n").pop()!.trim();
      if (!isDir(dir)) throw new CarouselError(`The engine did not make a run folder (${dir})`);
      const plan = readJson<Json>(path.join(dir, "plan.json"));
      const builtin = styles.styles.find((s) => s.id === style.id && s.kind === "builtin");
      const engineStyle = tryJson<{ styles: Json[] }>(path.join(staticEngine(), "styles.json"))?.styles.find((s) => s.id === style.id);
      let slides = (plan.slides as Json[]) ?? [];
      while (slides.length < count) slides = [...slides.slice(0, -1), { ...slides[slides.length - 2], index: slides.length }, slides[slides.length - 1]!];
      if (slides.length > count) slides = [...slides.slice(0, count - 1), slides[slides.length - 1]!];
      slides = slides.map((s, i) => ({ ...s, index: i + 1 }));
      const next: Json = {
        ...plan,
        topic: args.topic,
        template: style.template ?? builtin?.template ?? "template.html",
        ...(engineStyle?.theme ? { theme: engineStyle.theme } : {}),
        ...(handle ? { handle } : {}),
        ...(args.brand ? { brand_label: ventureName(args.brand) } : {}),
        slides,
      };
      if (media.length) slides.forEach((s, i) => media[i] && IMAGE_EXT.has(path.extname(media[i]!).toLowerCase()) && (s.bg_file = media[i]));
      writeFileSync(path.join(dir, "plan.json"), JSON.stringify(next, null, 2));
      if (style.id === "midnight") check(await ctx.run(staticPython(), [path.join(staticEngine(), "scripts", "carousel_run.py"), "localbg", dir], { cwd: path.join(staticEngine(), "scripts"), env: { CAROUSEL_WORKSPACE: ws }, timeoutMs: 300_000 }), "Painting backgrounds");
    }
    // The document: brand, style, brief for the agent that writes the slides.
    const doc0 = loadDoc(dir);
    const doc = saveDoc({ ...doc0, ...(args.brand ? { brand: args.brand } : {}), style: style.engine === "static" ? style.id : "house", aspect: args.aspect ?? "4:5", name: args.title || args.topic, brief: { topic: args.topic, ...(media.length ? { media } : {}), status: "waiting" } });
    if (doc.engine === "static") {
      const plan = readJson<Json>(path.join(dir, "plan.json"));
      const css = brandCssFor(doc, plan);
      if (css) writeFileSync(path.join(dir, "dltcafe-brand.css"), css);
    }
    if (doc.engine === "live") await buildLive(dir, doc.slides.map((s) => s.id)).catch((e) => ctx.log(String(e)));
    if (args.render) await renderSlides(ctx, dir, doc.slides);
    return { runDir: dir, doc: loadDoc(dir) };
  });
}

// ---- export ----

export function exportDir(doc: CarouselDoc): string {
  return doc.brand ? path.join(workspaceDir(doc.brand), doc.id, "export") : path.join(doc.runDir, "export");
}

export function exportCarousel(dir: string, force = false): { dir: string; files: string[]; warnings: string[] } {
  const doc = loadDoc(dir);
  const warnings = carouselWarnings(doc);
  const missing = doc.slides.filter((s) => !s.source);
  if (missing.length && !force) throw new CarouselError(`Render these first: ${missing.map((s) => s.id).join(", ")}`);
  const out = exportDir(doc);
  mkdirSync(out, { recursive: true });
  const files: string[] = [];
  for (const e of exportNames(doc)) {
    if (!e.source) continue;
    copyFileSync(path.join(dir, e.source), path.join(out, e.name));
    files.push(e.name);
  }
  writeFileSync(path.join(out, "caption.txt"), captionText(doc));
  files.push("caption.txt");
  return { dir: out, files, warnings };
}

export { carouselWarnings };
