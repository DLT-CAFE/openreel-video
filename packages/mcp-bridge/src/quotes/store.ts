// DLT Cafe: Quotes batches on disk.
//
//   batches     <venture>/03-design-creative/active/quotes/<batch>/quotes.openreel.json
//               media/ (imported cutouts, keyed clips, voice tracks), .openreel/history.json (undo)
//   characters  <venture>/03-design-creative/reference/brand/characters/<id>/character.json  (characters.ts)
//   library     <venture>/03-design-creative/reference/brand/quotes/  paper.png, photos/, briefs/
//   exports     ~/DLT-Cafe/01-group/03-design-creative/exports/<batch>/, else ~/Movies/Cafe Content/<batch>/
//
// Nothing here is committed: it is the person's work, read and written at runtime. Every path
// goes through the same approved-roots checks as carousels.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  approveItem,
  type Brief,
  type BatchUi,
  batchCounts,
  briefUnknownFields,
  type ItemExport,
  isFinalApproved,
  MAX_ITEMS,
  newItem,
  normalizeBatch,
  normalizeBrief,
  patchItem,
  type QuoteBatch,
  type QuoteItem,
  QUOTES_FILE,
  QUOTES_FORMAT,
  QUOTES_VERSION,
  QuotesError,
  rejectItem,
  reopenItem,
  slugify,
  unknownFields,
} from "../../../quotes/src/model";
import { planBatch, type Plan } from "../../../quotes/src/allocate";
import { splitPastedScripts } from "../../../quotes/src/script";
import { approvedPath, isDir, isFile, isInside, isVenture, runKey, safeJoin, venturesRoot, VENTURES } from "../carousel/config";
import { characterCutouts, getCharacter } from "./characters";

type Json = Record<string, unknown>;

export const batchesRoot = (venture: string): string => path.join(venturesRoot(), venture, "03-design-creative", "active", "quotes");
export const libraryDir = (venture: string): string => path.join(venturesRoot(), venture, "03-design-creative", "reference", "brand", "quotes");

const tryJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

function owner(): string {
  try {
    return os.userInfo().username;
  } catch {
    return "";
  }
}

/** Resolve a batch folder the caller named (absolute, inside the approved roots, holding a batch). */
export function resolveBatch(dir: string): string {
  const real = approvedPath(dir);
  if (!real || !isDir(real) || !isFile(path.join(real, QUOTES_FILE))) throw new QuotesError("Not a Quotes batch folder (no quotes.openreel.json), or it is outside the approved folders");
  return real;
}

export function loadBatch(dir: string): QuoteBatch {
  const raw = tryJson(path.join(dir, QUOTES_FILE));
  if (!raw) throw new QuotesError(`Can't read ${QUOTES_FILE} in ${dir}`);
  return normalizeBatch(raw);
}

// ---- history (undo / redo): whole-document snapshots ----

interface History {
  undo: Array<{ label: string; at: string; doc: string }>;
  redo: Array<{ label: string; at: string; doc: string }>;
}
const HISTORY_MAX = 40;
const historyFile = (dir: string) => path.join(dir, ".openreel", "history.json");
function readHistory(dir: string): History {
  const h = tryJson(historyFile(dir)) as History | null;
  return h && Array.isArray(h.undo) && Array.isArray(h.redo) ? h : { undo: [], redo: [] };
}
function writeHistory(dir: string, h: History): void {
  mkdirSync(path.dirname(historyFile(dir)), { recursive: true });
  writeFileSync(historyFile(dir), JSON.stringify(h));
}
export const historyOf = (dir: string) => {
  const h = readHistory(dir);
  return { undo: h.undo.map((e) => e.label), redo: h.redo.map((e) => e.label) };
};

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

/** Save a new state of the batch as one undoable step (label: what changed, for the undo button). */
export function saveBatch(dir: string, batch: QuoteBatch, label: string | null): QuoteBatch {
  const file = path.join(dir, QUOTES_FILE);
  const next: QuoteBatch = { ...batch, updatedAt: new Date().toISOString() };
  if (label) {
    const before = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (before) {
      const h = readHistory(dir);
      h.undo.push({ label, at: new Date().toISOString(), doc: before });
      if (h.undo.length > HISTORY_MAX) h.undo.splice(0, h.undo.length - HISTORY_MAX);
      h.redo = [];
      writeHistory(dir, h);
    }
  }
  writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

export function undoBatch(dir: string, redo = false): string | null {
  const h = readHistory(dir);
  const from = redo ? h.redo : h.undo;
  const entry = from.pop();
  if (!entry) return null;
  const file = path.join(dir, QUOTES_FILE);
  (redo ? h.undo : h.redo).push({ label: entry.label, at: new Date().toISOString(), doc: readFileSync(file, "utf8") });
  // Keep the person's place (tab, selection) across undo: only content goes back.
  const current = loadBatch(dir);
  const restored = normalizeBatch(JSON.parse(entry.doc));
  writeAtomic(file, `${JSON.stringify({ ...restored, ui: current.ui }, null, 2)}\n`);
  writeHistory(dir, h);
  return entry.label;
}

// ---- listing ----

export interface BatchEntry {
  readonly key: string;
  readonly dir: string;
  readonly id: string;
  readonly name: string;
  readonly brand: string;
  readonly owner: string;
  readonly updatedAt: string;
  readonly counts: ReturnType<typeof batchCounts>;
  readonly presenter: string;
  readonly budget?: number;
  readonly estimate: { low: number | null; high: number | null };
}

export function listBatches(brand?: string): BatchEntry[] {
  const ventures = brand ? [brand] : [...VENTURES];
  const out: BatchEntry[] = [];
  for (const v of ventures) {
    const root = batchesRoot(v);
    if (!isDir(root)) continue;
    for (const name of readdirSync(root)) {
      const dir = path.join(root, name);
      if (name.startsWith(".") || !isFile(path.join(dir, QUOTES_FILE))) continue;
      try {
        const b = loadBatch(dir);
        const plan = planBatch({ ...b.brief, total: b.items.length });
        out.push({ key: runKey(dir), dir, id: b.id, name: b.name, brand: v, owner: b.owner, updatedAt: b.updatedAt, counts: batchCounts(b), presenter: b.brief.presenter, ...(b.brief.budget !== undefined ? { budget: b.brief.budget } : {}), estimate: { low: plan.estimate.low, high: plan.estimate.high } });
      } catch {
        // unreadable batch: skip it in the list
      }
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

// ---- creating ----

export function planFor(briefInput: unknown): Plan & { brief: Brief; unknown: string[] } {
  const unknown = briefUnknownFields(briefInput);
  const brief = normalizeBrief(briefInput);
  return { ...planBatch(brief, { cutouts: characterCutouts(brief.brand) }), brief, unknown };
}

const itemId = (n: number): string => `q${String(n).padStart(2, "0")}`;

/** Make a batch folder from a brief: exactly the planned rows, each an empty draft. */
export function createBatch(briefInput: unknown, opts: { scripts?: string } = {}): string {
  const unknown = briefUnknownFields(briefInput);
  if (unknown.length) throw new QuotesError(`Unknown brief field${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`);
  const brief = normalizeBrief(briefInput);
  if (!isVenture(brief.brand)) throw new QuotesError(`Unknown brand "${brief.brand}"`);
  const plan = planBatch(brief, { cutouts: characterCutouts(brief.brand) });
  if (plan.problems.length) throw new QuotesError(plan.problems.join(" "));
  const root = batchesRoot(brief.brand);
  mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  let dir = path.join(root, `${stamp}-${slugify(brief.name)}`);
  for (let n = 2; existsSync(dir); n++) dir = path.join(root, `${stamp}-${slugify(brief.name)}-${n}`);
  mkdirSync(path.join(dir, "media"), { recursive: true });
  const now = new Date().toISOString();
  const scripts = opts.scripts ? splitPastedScripts(opts.scripts) : [];
  const pairScripts = new Map<string, string>();
  const items: QuoteItem[] = plan.rows.map((r, i) => {
    const ch = r.characterId ? getCharacter(brief.brand, r.characterId) : null;
    let script = "";
    if (r.pairId && pairScripts.has(r.pairId)) script = pairScripts.get(r.pairId)!;
    else if (scripts.length) {
      script = scripts.shift()!;
      if (r.pairId) pairScripts.set(r.pairId, script);
    }
    return newItem(
      itemId(i + 1),
      {
        theme: r.theme,
        background: r.background,
        presenter: r.presenter,
        ...(r.characterId ? { characterId: r.characterId, ...(ch ? { characterVersion: ch.version } : {}) } : {}),
        ...(r.pairId ? { pairId: r.pairId } : {}),
        script,
        hashtags: brief.social.requiredTags,
      },
      now,
    );
  });
  const batch: QuoteBatch = {
    format: QUOTES_FORMAT,
    version: QUOTES_VERSION,
    id: path.basename(dir),
    name: brief.name,
    brand: brief.brand,
    owner: owner(),
    createdAt: now,
    updatedAt: now,
    brief,
    items,
    ui: { tab: "review", view: "grid" },
  };
  saveBatch(dir, batch, null);
  return dir;
}

// ---- editing ----

export interface BulkReport {
  readonly changed: string[];
  readonly skipped: Array<{ id: string; reason: string }>;
}

function withItems(batch: QuoteBatch, items: QuoteItem[]): QuoteBatch {
  return { ...batch, items };
}

function findItem(batch: QuoteBatch, id: string): QuoteItem {
  const it = batch.items.find((i) => i.id === id);
  if (!it) throw new QuotesError(`No item "${id}" in this batch`);
  return it;
}

/** One person's edit of one item (locked fields can be forced: the person is editing them directly). */
export function editItem(dir: string, id: string, patch: unknown, force = false): { batch: QuoteBatch; changed: string[]; skipped: string[] } {
  const batch = loadBatch(dir);
  const it = findItem(batch, id);
  const r = patchItem(it, patch, { force, by: "editor" });
  if (!r.changed.length) return { batch, changed: [], skipped: [...r.skipped] };
  const label = `Edit ${id} (${r.changed.join(", ")})`;
  return { batch: saveBatch(dir, withItems(batch, batch.items.map((x) => (x.id === id ? r.item : x))), label), changed: [...r.changed], skipped: [...r.skipped] };
}

export type BulkAction = "approve-script" | "approve-final" | "reject" | "reopen" | "duplicate" | "delete" | "patch";

/**
 * A batch action over ids. Locked fields and approved items are skipped (and reported) unless the
 * action is itself an approval step; a patch never touches an approved item's content.
 */
export function bulk(dir: string, ids: readonly string[], action: BulkAction, opts: { patch?: unknown; reason?: string } = {}): { batch: QuoteBatch; report: BulkReport } {
  const batch = loadBatch(dir);
  const want = new Set(ids);
  const missing = ids.filter((id) => !batch.items.some((i) => i.id === id));
  if (missing.length) throw new QuotesError(`No item${missing.length > 1 ? "s" : ""} ${missing.join(", ")} in this batch`);
  const changed: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  let items = [...batch.items];
  if (action === "delete") {
    items = items.filter((i) => {
      if (!want.has(i.id)) return true;
      if (isFinalApproved(i)) {
        skipped.push({ id: i.id, reason: "approved" });
        return true;
      }
      changed.push(i.id);
      return false;
    });
  } else if (action === "duplicate") {
    if (items.length + want.size > MAX_ITEMS) throw new QuotesError(`A batch holds at most ${MAX_ITEMS} posts`);
    let n = Math.max(0, ...items.map((i) => Number(i.id.replace(/\D/g, "")) || 0));
    const out: QuoteItem[] = [];
    for (const i of items) {
      out.push(i);
      if (!want.has(i.id)) continue;
      const id = itemId(++n);
      out.push(newItem(id, { theme: i.theme, background: i.background, presenter: i.presenter, characterId: i.characterId, characterVersion: i.characterVersion, lookId: i.lookId, script: i.script, spoken: i.spoken, phrases: i.phrases, timing: i.timing, media: i.media, actor: i.actor, caption: i.caption, hashtags: i.hashtags, notes: `Variant of ${i.id}` }));
      changed.push(id);
    }
    items = out;
  } else {
    if (action === "patch") {
      const bad = unknownFields(opts.patch, ["theme", "background", "presenter", "characterId", "characterVersion", "lookId", "script", "spoken", "phrases", "timing", "media", "actor", "caption", "hashtags", "locks", "notes"]);
      if (bad.length) throw new QuotesError(`Unknown field${bad.length > 1 ? "s" : ""} ${bad.map((b) => `"${b}"`).join(", ")}`);
    }
    items = items.map((i) => {
      if (!want.has(i.id)) return i;
      try {
        if (action === "approve-script") {
          if (!i.script.trim()) {
            skipped.push({ id: i.id, reason: "no script" });
            return i;
          }
          changed.push(i.id);
          return approveItem(i, "script");
        }
        if (action === "approve-final") {
          if (i.approvals.script !== i.revision) {
            skipped.push({ id: i.id, reason: "script not approved" });
            return i;
          }
          changed.push(i.id);
          return approveItem(i, "final");
        }
        if (action === "reject") {
          changed.push(i.id);
          return rejectItem(i, opts.reason ?? "");
        }
        if (action === "reopen") {
          changed.push(i.id);
          return reopenItem(i);
        }
        if (isFinalApproved(i)) {
          skipped.push({ id: i.id, reason: "approved (reopen it to change it)" });
          return i;
        }
        const r = patchItem(i, opts.patch, { by: "batch action" });
        if (r.skipped.length) skipped.push({ id: i.id, reason: `locked: ${r.skipped.join(", ")}` });
        if (r.changed.length) changed.push(i.id);
        return r.item;
      } catch (error) {
        skipped.push({ id: i.id, reason: error instanceof Error ? error.message : String(error) });
        return i;
      }
    });
  }
  if (!changed.length) return { batch, report: { changed, skipped } };
  const what = action === "patch" ? `Edit ${changed.length} post${changed.length > 1 ? "s" : ""}` : `${action.replace("-", " ")} ${changed.length}`;
  return { batch: saveBatch(dir, withItems(batch, items), what), report: { changed, skipped } };
}

/** Paste scripts into rows: fills the given rows (or every row without a script) in order; locked or approved rows are skipped. */
export function pasteScripts(dir: string, text: string, ids?: readonly string[]): { batch: QuoteBatch; report: BulkReport & { unused: number } } {
  const scripts = splitPastedScripts(text);
  if (!scripts.length) throw new QuotesError("No scripts in the pasted text (one per paragraph, or one per line)");
  const batch = loadBatch(dir);
  const targets = ids?.length ? batch.items.filter((i) => ids.includes(i.id)) : batch.items.filter((i) => !i.script.trim());
  const changed: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const byPair = new Map<string, string>();
  const next = new Map<string, QuoteItem>();
  for (const it of targets) {
    if (isFinalApproved(it) || it.approvals.script === it.revision) {
      skipped.push({ id: it.id, reason: "script approved" });
      continue;
    }
    if (it.locks.includes("script")) {
      skipped.push({ id: it.id, reason: "script locked" });
      continue;
    }
    const script = it.pairId && byPair.has(it.pairId) ? byPair.get(it.pairId)! : scripts.shift();
    if (!script) break;
    if (it.pairId) byPair.set(it.pairId, script);
    const r = patchItem(it, { script, phrases: [], timing: [] }, { by: "paste" });
    next.set(it.id, r.item);
    changed.push(it.id);
  }
  if (!changed.length) return { batch, report: { changed, skipped, unused: scripts.length } };
  const saved = saveBatch(dir, withItems(batch, batch.items.map((i) => next.get(i.id) ?? i)), `Paste ${changed.length} script${changed.length > 1 ? "s" : ""}`);
  return { batch: saved, report: { changed, skipped, unused: scripts.length } };
}

export function patchBatch(dir: string, body: Json): QuoteBatch {
  const bad = unknownFields(body, ["name", "ui", "brief"]);
  if (bad.length) throw new QuotesError(`Unknown field${bad.length > 1 ? "s" : ""}: ${bad.join(", ")}`);
  const batch = loadBatch(dir);
  if (body.ui !== undefined && Object.keys(body).length === 1) {
    // Where the person is (tab, selection, filters): saved without an undo step.
    const merged = normalizeBatch({ ...batch, ui: { ...(batch.ui ?? {}), ...(body.ui as BatchUi) } });
    return saveBatch(dir, merged, null);
  }
  const brief = body.brief !== undefined ? normalizeBrief({ ...batch.brief, ...(body.brief as Json) }) : batch.brief;
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : batch.name;
  return saveBatch(dir, { ...batch, name, brief, ...(body.ui ? { ui: { ...(batch.ui ?? {}), ...(body.ui as BatchUi) } } : {}) }, "Edit batch");
}

// ---- media ----

const MEDIA_KINDS = { cutout: [".png", ".webp"], clip: [".webm", ".mov", ".mp4"], audio: [".mp3", ".wav", ".m4a", ".aac", ".ogg", ".opus"], image: [".png", ".jpg", ".jpeg", ".webp"] } as const;

/** Copy a file into the batch's media folder (or reuse it when it is already there). Returns its path relative to the batch. */
export function importMedia(dir: string, source: string, kind: keyof typeof MEDIA_KINDS): string {
  const real = approvedPath(source);
  if (!real || !isFile(real)) throw new QuotesError("That file doesn't exist or is outside the approved folders (~/DLT-Cafe by default)");
  const ext = path.extname(real).toLowerCase();
  if (!(MEDIA_KINDS[kind] as readonly string[]).includes(ext)) throw new QuotesError(`A ${kind} must be ${MEDIA_KINDS[kind].join(", ")}`);
  if (isInside(real, dir)) return path.relative(dir, real);
  const media = path.join(dir, "media");
  mkdirSync(media, { recursive: true });
  const base = path.basename(real, ext).replace(/[^\w.-]+/g, "-").slice(0, 60) || "media";
  let target = path.join(media, `${base}${ext}`);
  for (let n = 2; existsSync(target); n++) {
    if (statSync(target).size === statSync(real).size) return path.relative(dir, target);
    target = path.join(media, `${base}-${n}${ext}`);
  }
  copyFileSync(real, target);
  return path.relative(dir, target);
}

export function batchFile(dir: string, rel: string): string | null {
  const f = safeJoin(dir, rel);
  return f && isFile(f) ? f : null;
}

// ---- library (paper texture, photos) and saved briefs ----

/** The brand's quote backgrounds: paper texture and the rights-cleared photo set. */
export function library(venture: string): { dir: string; paper?: string; photos: string[] } {
  const dir = libraryDir(venture);
  const photosDir = path.join(dir, "photos");
  const photos = isDir(photosDir) ? readdirSync(photosDir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort().map((f) => `photos/${f}`) : [];
  return { dir, ...(isFile(path.join(dir, "paper.png")) ? { paper: "paper.png" } : {}), photos };
}

export function libraryFile(venture: string, rel: string): string | null {
  const f = safeJoin(libraryDir(venture), rel);
  return f && isFile(f) ? f : null;
}

export interface SavedBrief {
  readonly name: string;
  readonly slug: string;
  readonly versions: ReadonlyArray<{ version: number; at: string; brief: Brief }>;
}

const briefsDir = (venture: string) => path.join(libraryDir(venture), "briefs");

export function listBriefs(venture: string): SavedBrief[] {
  const d = briefsDir(venture);
  if (!isDir(d)) return [];
  return readdirSync(d)
    .filter((f) => f.endsWith(".json"))
    .map((f) => tryJson(path.join(d, f)) as SavedBrief | null)
    .filter((b): b is SavedBrief => Boolean(b && Array.isArray(b.versions) && b.versions.length))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Save a named brief as a new version (versions are kept; batches pin the one they used). */
export function saveBrief(venture: string, input: unknown): SavedBrief {
  const brief = normalizeBrief(input);
  const slug = slugify(brief.name);
  const file = path.join(briefsDir(venture), `${slug}.json`);
  const prev = (tryJson(file) as SavedBrief | null) ?? { name: brief.name, slug, versions: [] };
  const last = prev.versions[prev.versions.length - 1];
  if (last && JSON.stringify(last.brief) === JSON.stringify(brief)) return prev;
  const next: SavedBrief = { name: brief.name, slug, versions: [...prev.versions, { version: (last?.version ?? 0) + 1, at: new Date().toISOString(), brief }] };
  mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

// ---- exports ----

function safeName(name: string): string {
  return name.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";
}

/** ~/DLT-Cafe/01-group/03-design-creative/exports/<batch>, else ~/Movies/Cafe Content/<batch>. */
export function exportDir(batch: QuoteBatch): string {
  const override = process.env.OPENREEL_QUOTES_EXPORT_ROOT;
  if (override) return path.join(override, safeName(batch.name));
  const home = os.homedir();
  const dlt = path.join(home, "DLT-Cafe", "01-group", "03-design-creative");
  const root = isDir(dlt) ? path.join(dlt, "exports") : path.join(home, "Movies", "Cafe Content");
  return path.join(root, safeName(batch.name));
}

const EXPORT_EXT = new Set(["mp4", "png"]);

/** Base name of an item's export files: <batch>_<item>_r<revision>. */
export const exportBase = (batch: QuoteBatch, item: QuoteItem): string => `${slugify(batch.id)}_${item.id}_r${item.revision}`;

/** Write one rendered file (MP4 or PNG cover) for the current approved revision; never overwrites. */
export function writeExportFile(dir: string, id: string, revision: number, ext: string, bytes: Buffer): string {
  const batch = loadBatch(dir);
  const item = findItem(batch, id);
  if (!EXPORT_EXT.has(ext)) throw new QuotesError("Exports are .mp4 or .png");
  if (item.revision !== revision) throw new QuotesError(`${id} changed (revision ${item.revision}, the render is of ${revision}): render it again`);
  if (!isFinalApproved(item)) throw new QuotesError(`${id} isn't approved: only approved revisions export`);
  if (!bytes.length) throw new QuotesError("Empty file");
  const out = exportDir(batch);
  mkdirSync(out, { recursive: true });
  let target = path.join(out, `${exportBase(batch, item)}.${ext}`);
  for (let n = 2; existsSync(target); n++) target = path.join(out, `${exportBase(batch, item)} ${n}.${ext}`);
  writeFileSync(target, bytes);
  return target;
}

/** After the files: caption + hashtags TXT, SRT, and the manifest entry linking them to the revision. */
export function finishExport(dir: string, id: string, revision: number, files: readonly string[], extra: { srt?: string; durationSec?: number }): { batch: QuoteBatch; files: string[]; manifest: string } {
  const batch = loadBatch(dir);
  const item = findItem(batch, id);
  if (item.revision !== revision || !isFinalApproved(item)) throw new QuotesError(`${id} is no longer the approved revision ${revision}`);
  const out = exportDir(batch);
  const written = files.map((f) => {
    const real = approvedPathOrExport(f, out);
    if (!real) throw new QuotesError(`Not an export of this batch: ${f}`);
    return real;
  });
  const base = path.join(out, exportBase(batch, item));
  const txt = `${base}.txt`;
  writeFileSync(txt, `${item.caption.trim()}\n\n${item.hashtags.join(" ")}\n`);
  written.push(txt);
  if (extra.srt) {
    writeFileSync(`${base}.srt`, extra.srt);
    written.push(`${base}.srt`);
  }
  const manifestFile = path.join(out, "manifest.json");
  const manifest = (tryJson(manifestFile) as { batch?: string; entries?: Json[] } | null) ?? {};
  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  const at = new Date().toISOString();
  entries.push({ item: id, revision, at, files: written.map((f) => path.basename(f)), script: item.script, caption: item.caption, hashtags: item.hashtags, theme: item.theme, background: item.background, presenter: item.presenter, characterId: item.characterId, characterVersion: item.characterVersion, durationSec: extra.durationSec });
  writeAtomic(manifestFile, `${JSON.stringify({ format: "openreel-quotes-export", batch: batch.id, batchDir: dir, entries }, null, 2)}\n`);
  const record: ItemExport = { revision, at, dir: out, files: written.map((f) => path.basename(f)) };
  const items = batch.items.map((i) => (i.id === id ? { ...i, exports: [record, ...i.exports].slice(0, 50) } : i));
  return { batch: saveBatch(dir, withItems(batch, items), null), files: written, manifest: manifestFile };
}

function approvedPathOrExport(f: string, out: string): string | null {
  const real = path.resolve(f);
  return isInside(real, out) && isFile(real) ? real : null;
}
