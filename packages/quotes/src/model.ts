// DLT Cafe: the Quotes batch format, openreel-quotes v1.
//
// A batch turns one brief into many 1080 x 1350 quote posts. Each post (item) is
// independent: its own script, character, background, presenter mode, social copy,
// locks, approvals, revisions and exports. The document is `<batch>/quotes.openreel.json`
// in the batch's run folder; binary media (imported cutouts, renders) sit beside it.
// Characters live once in a shared library and are referenced by id and version.

import { resolveModels, type StageModels } from "./models";

export const QUOTES_FORMAT = "openreel-quotes";
export const QUOTES_VERSION = 1;
export const QUOTES_FILE = "quotes.openreel.json";
export const QUOTE_SIZE = { width: 1080, height: 1350, fps: 30 } as const;
export const MAX_ITEMS = 200;
export const MAX_REVISIONS_KEPT = 20;

export type Background = "cream" | "paper" | "photo";
export type PresenterMode = "actor" | "still" | "none";
export type Allocation = "balanced" | "all" | "paired";
export type ItemStatus = "draft" | "script-approved" | "approved" | "rejected";

export const BACKGROUNDS: readonly Background[] = ["cream", "paper", "photo"];
export const PRESENTER_MODES: readonly PresenterMode[] = ["actor", "still", "none"];
export const ALLOCATIONS: readonly Allocation[] = ["balanced", "all", "paired"];

/** Fields of an item a person can lock so batch actions (and, later, regeneration) leave them alone. */
export const LOCKABLE = ["script", "phrases", "timing", "character", "background", "presenter", "media", "caption", "hashtags"] as const;
export type LockableField = (typeof LOCKABLE)[number];

export interface ScriptSettings {
  readonly pov: "first" | "second" | "third";
  readonly language: string;
  readonly minWords: number;
  readonly maxWords: number;
  readonly tone?: string;
  readonly hookType?: string;
  readonly ending?: string;
}

export interface SocialSettings {
  readonly captionLength: "short" | "medium" | "long";
  readonly cta?: string;
  readonly hashtagCount: number;
  readonly requiredTags: readonly string[];
  readonly blockedTerms: readonly string[];
}

export interface Brief {
  readonly name: string;
  /** Venture id (goalgen...). */
  readonly brand: string;
  readonly handle: string;
  readonly total: number;
  readonly allocation: Allocation;
  readonly characters: readonly string[];
  readonly themes: readonly string[];
  readonly backgrounds: readonly Background[];
  readonly presenter: PresenterMode;
  readonly audience?: string;
  readonly speaker?: string;
  readonly text?: string;
  readonly requiredPhrases: readonly string[];
  readonly exclusions: readonly string[];
  readonly script: ScriptSettings;
  readonly social: SocialSettings;
  /** The model for each stage and the shot shapes (always whole after normalizeBrief). */
  readonly models?: StageModels;
  /** Spend ceiling in provider credits (generation stages arrive with providers). */
  readonly budget?: number;
  /** Seed for the allocation order, so a plan is repeatable. */
  readonly seed: number;
}

export interface ItemMedia {
  /** Still cutout (PNG with alpha), relative to the batch folder, or a character's cutout when absent. */
  readonly cutout?: string;
  /** Keyed actor clip (WebM VP9 alpha / MOV ProRes 4444), relative to the batch folder. */
  readonly clip?: string;
  /** A separate voice track, relative to the batch folder. */
  readonly audio?: string;
  /** Background photo, relative to the brand's quote library (photos/...). */
  readonly photo?: string;
}

/** Where the actor sits: scale 1 = fitted into the reserved bottom-left box; dx/dy in canvas px. */
export interface ActorPlacement {
  readonly scale: number;
  readonly dx: number;
  readonly dy: number;
}

export interface ItemSnapshot {
  readonly revision: number;
  readonly at: string;
  readonly by: string;
  readonly fields: readonly string[];
  readonly script: string;
  readonly caption: string;
  readonly hashtags: readonly string[];
}

export interface ItemExport {
  readonly revision: number;
  readonly at: string;
  readonly dir: string;
  readonly files: readonly string[];
}

export interface QuoteItem {
  readonly id: string;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly theme: string;
  readonly background: Background;
  readonly presenter: PresenterMode;
  readonly characterId?: string;
  readonly characterVersion?: number;
  readonly lookId?: string;
  /** Items made as paired variants share this id (one script, several looks). */
  readonly pairId?: string;
  /** The display script. Its first sentence is the cover headline. */
  readonly script: string;
  /** Per-word spoken forms where they differ from the display word ("3am" -> "three a.m."). */
  readonly spoken?: Readonly<Record<string, string>>;
  /** Headline scenes, "line one|line two" per scene. Empty: made from the script. */
  readonly phrases?: readonly string[];
  /** Seconds per scene. Empty: reading-pace clock (or fitted to the actor clip). */
  readonly timing?: readonly number[];
  readonly media?: ItemMedia;
  readonly actor?: ActorPlacement;
  readonly caption: string;
  readonly hashtags: readonly string[];
  readonly locks: readonly LockableField[];
  /** Revision numbers at which each stage was approved; an approval holds while it equals `revision`. */
  readonly approvals: { readonly script?: number; readonly final?: number };
  readonly status: ItemStatus;
  readonly rejectedReason?: string;
  readonly notes?: string;
  readonly exports: readonly ItemExport[];
  readonly history: readonly ItemSnapshot[];
}

/** What the studio remembers between visits. */
export interface BatchUi {
  readonly tab?: "brief" | "review" | "exports";
  readonly view?: "grid" | "table";
  readonly selected?: readonly string[];
  readonly open?: string;
  readonly filters?: Readonly<Record<string, string>>;
}

export interface QuoteBatch {
  readonly format: typeof QUOTES_FORMAT;
  readonly version: typeof QUOTES_VERSION;
  readonly id: string;
  readonly name: string;
  readonly brand: string;
  readonly owner: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly brief: Brief;
  /** The saved brief version this batch was made from (pinned), if any. */
  readonly briefRef?: { readonly name: string; readonly version: number };
  readonly items: readonly QuoteItem[];
  readonly ui?: BatchUi;
}

export class QuotesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotesError";
  }
}

export const DEFAULT_BRIEF: Brief = {
  name: "New batch",
  brand: "goalgen",
  handle: "@goalgen.ai",
  total: 12,
  allocation: "all",
  characters: [],
  themes: ["financial wellbeing", "self-belief"],
  backgrounds: ["cream", "photo"],
  presenter: "still",
  requiredPhrases: [],
  exclusions: [],
  script: { pov: "first", language: "en-GB", minWords: 35, maxWords: 55 },
  social: { captionLength: "short", hashtagCount: 3, requiredTags: [], blockedTerms: [] },
  seed: 1,
};

// ---- normalising untrusted input ----

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 4000): string | undefined => (typeof v === "string" ? v.slice(0, max) : undefined);
const strList = (v: unknown, max = 50): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim().slice(0, 200)).slice(0, max) : []);
const num = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback);

/** Names every field the schema doesn't know (one level deep for the known objects). */
export function unknownFields(value: unknown, known: readonly string[], where = ""): string[] {
  if (!isObj(value)) return [];
  return Object.keys(value).filter((k) => !known.includes(k)).map((k) => (where ? `${where}.${k}` : k));
}

export const BRIEF_FIELDS = ["name", "brand", "handle", "total", "allocation", "characters", "themes", "backgrounds", "presenter", "audience", "speaker", "text", "requiredPhrases", "exclusions", "script", "social", "models", "budget", "seed"] as const;
const SCRIPT_FIELDS = ["pov", "language", "minWords", "maxWords", "tone", "hookType", "ending"];
const SOCIAL_FIELDS = ["captionLength", "cta", "hashtagCount", "requiredTags", "blockedTerms"];

export function briefUnknownFields(v: unknown): string[] {
  if (!isObj(v)) return [];
  return [...unknownFields(v, BRIEF_FIELDS), ...unknownFields(v.script, SCRIPT_FIELDS, "script"), ...unknownFields(v.social, SOCIAL_FIELDS, "social")];
}

export function normalizeBrief(v: unknown): Brief {
  const b = isObj(v) ? v : {};
  const s = isObj(b.script) ? b.script : {};
  const so = isObj(b.social) ? b.social : {};
  const minWords = num(s.minWords, 5, 200, DEFAULT_BRIEF.script.minWords);
  return {
    name: str(b.name, 120)?.trim() || DEFAULT_BRIEF.name,
    brand: str(b.brand, 40)?.trim() || DEFAULT_BRIEF.brand,
    handle: str(b.handle, 60)?.trim() || DEFAULT_BRIEF.handle,
    total: Math.round(num(b.total, 1, MAX_ITEMS, DEFAULT_BRIEF.total)),
    allocation: pick(b.allocation, ALLOCATIONS, DEFAULT_BRIEF.allocation),
    characters: strList(b.characters, 40),
    themes: strList(b.themes, 20),
    backgrounds: [...new Set(strList(b.backgrounds).filter((x): x is Background => (BACKGROUNDS as readonly string[]).includes(x)))],
    presenter: pick(b.presenter, PRESENTER_MODES, DEFAULT_BRIEF.presenter),
    ...(str(b.audience, 500)?.trim() ? { audience: str(b.audience, 500)!.trim() } : {}),
    ...(str(b.speaker, 500)?.trim() ? { speaker: str(b.speaker, 500)!.trim() } : {}),
    ...(str(b.text, 4000)?.trim() ? { text: str(b.text, 4000)!.trim() } : {}),
    requiredPhrases: strList(b.requiredPhrases),
    exclusions: strList(b.exclusions),
    script: {
      pov: pick(s.pov, ["first", "second", "third"] as const, "first"),
      language: str(s.language, 20)?.trim() || "en-GB",
      minWords,
      maxWords: Math.max(minWords, num(s.maxWords, 5, 300, DEFAULT_BRIEF.script.maxWords)),
      ...(str(s.tone, 200)?.trim() ? { tone: str(s.tone, 200)!.trim() } : {}),
      ...(str(s.hookType, 200)?.trim() ? { hookType: str(s.hookType, 200)!.trim() } : {}),
      ...(str(s.ending, 200)?.trim() ? { ending: str(s.ending, 200)!.trim() } : {}),
    },
    social: {
      captionLength: pick(so.captionLength, ["short", "medium", "long"] as const, "short"),
      ...(str(so.cta, 200)?.trim() ? { cta: str(so.cta, 200)!.trim() } : {}),
      hashtagCount: Math.round(num(so.hashtagCount, 0, 30, 3)),
      requiredTags: strList(so.requiredTags).map(tag),
      blockedTerms: strList(so.blockedTerms),
    },
    models: resolveModels(b.models),
    ...(typeof b.budget === "number" && b.budget >= 0 ? { budget: Math.round(b.budget) } : {}),
    seed: Math.round(num(b.seed, 0, 2 ** 31, 1)),
  };
}

/** "#FinancialWellbeing" from "financial wellbeing", "#tag" or "tag". */
export function tag(v: string): string {
  const t = v.trim().replace(/^#+/, "");
  const words = t.split(/[\s_-]+/).filter(Boolean);
  const body = words.length > 1 ? words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join("") : t;
  return `#${body.replace(/[^\p{L}\p{N}_]/gu, "")}`;
}

export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "batch";
}

// ---- item edits ----

/** Fields a person (or a batch action) may change on an item. */
export const ITEM_EDIT_FIELDS = ["theme", "background", "presenter", "characterId", "characterVersion", "lookId", "script", "spoken", "phrases", "timing", "media", "actor", "caption", "hashtags", "locks", "notes"] as const;
export type ItemEditField = (typeof ITEM_EDIT_FIELDS)[number];
export type ItemPatch = Partial<Pick<QuoteItem, ItemEditField>>;

const FIELD_LOCK: Partial<Record<ItemEditField, LockableField>> = {
  script: "script",
  spoken: "script",
  phrases: "phrases",
  timing: "timing",
  characterId: "character",
  characterVersion: "character",
  lookId: "character",
  background: "background",
  presenter: "presenter",
  media: "media",
  actor: "media",
  caption: "caption",
  hashtags: "hashtags",
};
/** Changing these reopens the script approval (and with it the final one). */
const SCRIPT_FIELDS_SET = new Set<ItemEditField>(["script", "spoken"]);
/** Changing these reopens the final (video + social) approval. */
const FINAL_FIELDS = new Set<ItemEditField>(["script", "spoken", "phrases", "timing", "background", "presenter", "characterId", "characterVersion", "lookId", "media", "actor", "caption", "hashtags"]);

export interface PatchResult {
  readonly item: QuoteItem;
  readonly changed: readonly ItemEditField[];
  /** Fields left alone because the item has them locked. */
  readonly skipped: readonly ItemEditField[];
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function cleanPatch(p: Json): ItemPatch {
  const out: Record<string, unknown> = {};
  if (typeof p.theme === "string") out.theme = p.theme.trim().slice(0, 120);
  if (typeof p.background === "string" && (BACKGROUNDS as readonly string[]).includes(p.background)) out.background = p.background;
  if (typeof p.presenter === "string" && (PRESENTER_MODES as readonly string[]).includes(p.presenter)) out.presenter = p.presenter;
  if ("characterId" in p) out.characterId = typeof p.characterId === "string" && p.characterId ? p.characterId.slice(0, 80) : undefined;
  if (typeof p.characterVersion === "number") out.characterVersion = Math.max(1, Math.round(p.characterVersion));
  if ("lookId" in p) out.lookId = typeof p.lookId === "string" && p.lookId ? p.lookId.slice(0, 80) : undefined;
  if (typeof p.script === "string") out.script = p.script.replace(/\s+/g, " ").trim().slice(0, 2000);
  if (isObj(p.spoken)) out.spoken = Object.fromEntries(Object.entries(p.spoken).filter(([, v]) => typeof v === "string").map(([k, v]) => [k.slice(0, 60), (v as string).slice(0, 120)]));
  if (Array.isArray(p.phrases)) out.phrases = strList(p.phrases, 80).map((x) => x.slice(0, 120));
  if (Array.isArray(p.timing)) out.timing = p.timing.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).map((x) => Math.min(10, Math.max(0.3, Math.round(x * 100) / 100)));
  if ("media" in p) {
    const m = isObj(p.media) ? p.media : {};
    const media: Record<string, string> = {};
    for (const k of ["cutout", "clip", "audio", "photo"] as const) if (typeof m[k] === "string" && m[k]) media[k] = (m[k] as string).slice(0, 500);
    out.media = media;
  }
  if ("actor" in p) out.actor = isObj(p.actor) ? { scale: num(p.actor.scale, 0.3, 3, 1), dx: num(p.actor.dx, -1080, 1080, 0), dy: num(p.actor.dy, -1350, 1350, 0) } : undefined;
  if (typeof p.caption === "string") out.caption = p.caption.slice(0, 2200);
  if (Array.isArray(p.hashtags)) out.hashtags = [...new Set(strList(p.hashtags, 30).map(tag).filter((t) => t.length > 1))];
  if (Array.isArray(p.locks)) out.locks = [...new Set(strList(p.locks).filter((x): x is LockableField => (LOCKABLE as readonly string[]).includes(x)))];
  if (typeof p.notes === "string") out.notes = p.notes.slice(0, 4000);
  return out as ItemPatch;
}

/**
 * Apply an edit. Locked fields are skipped (unless `force`, used when the person edits the field
 * directly). A real change bumps the revision, keeps a snapshot, and reopens the approvals it affects.
 */
export function patchItem(item: QuoteItem, patch: unknown, opts: { by?: string; force?: boolean; now?: string } = {}): PatchResult {
  if (!isObj(patch)) throw new QuotesError("An item edit must be an object");
  const bad = unknownFields(patch, ITEM_EDIT_FIELDS);
  if (bad.length) throw new QuotesError(`Unknown field${bad.length > 1 ? "s" : ""} ${bad.map((b) => `"${b}"`).join(", ")}. Item fields: ${ITEM_EDIT_FIELDS.join(", ")}`);
  const clean = cleanPatch(patch);
  const changed: ItemEditField[] = [];
  const skipped: ItemEditField[] = [];
  const next: Record<string, unknown> = { ...item };
  for (const [k, v] of Object.entries(clean) as [ItemEditField, unknown][]) {
    const lock = FIELD_LOCK[k];
    if (lock && item.locks.includes(lock) && !opts.force && k !== "locks") {
      if (!same(item[k], v)) skipped.push(k);
      continue;
    }
    if (same(item[k], v)) continue;
    next[k] = v;
    changed.push(k);
  }
  if (!changed.length) return { item, changed, skipped };
  const now = opts.now ?? new Date().toISOString();
  const content = changed.filter((k) => k !== "locks" && k !== "notes");
  if (!content.length) return { item: { ...(next as unknown as QuoteItem), updatedAt: now }, changed, skipped };
  const revision = item.revision + 1;
  const approvals = { ...item.approvals };
  if (content.some((k) => SCRIPT_FIELDS_SET.has(k))) delete approvals.script;
  if (content.some((k) => FINAL_FIELDS.has(k))) delete approvals.final;
  const snapshot: ItemSnapshot = { revision: item.revision, at: item.updatedAt, by: opts.by ?? "editor", fields: content, script: item.script, caption: item.caption, hashtags: item.hashtags };
  const status: ItemStatus = item.status === "rejected" ? "rejected" : approvals.script !== undefined ? (approvals.final !== undefined ? "approved" : "script-approved") : "draft";
  return {
    item: { ...(next as unknown as QuoteItem), revision, updatedAt: now, approvals, status, history: [snapshot, ...item.history].slice(0, MAX_REVISIONS_KEPT) },
    changed,
    skipped,
  };
}

export type ApproveStage = "script" | "final";

export function approveItem(item: QuoteItem, stage: ApproveStage, now = new Date().toISOString()): QuoteItem {
  if (!item.script.trim()) throw new QuotesError(`${item.id} has no script yet`);
  if (stage === "final" && item.approvals.script !== item.revision) throw new QuotesError(`Approve ${item.id}'s script first`);
  const approvals = { ...item.approvals, [stage]: item.revision };
  return { ...item, approvals, status: stage === "final" ? "approved" : "script-approved", rejectedReason: undefined, updatedAt: now };
}

export function rejectItem(item: QuoteItem, reason: string, now = new Date().toISOString()): QuoteItem {
  return { ...item, approvals: {}, status: "rejected", rejectedReason: reason.trim().slice(0, 500) || "No reason given", updatedAt: now };
}

export function reopenItem(item: QuoteItem, now = new Date().toISOString()): QuoteItem {
  return { ...item, status: "draft", approvals: {}, rejectedReason: undefined, updatedAt: now };
}

export const isScriptApproved = (i: QuoteItem): boolean => i.approvals.script === i.revision;
export const isFinalApproved = (i: QuoteItem): boolean => i.approvals.final === i.revision && i.status === "approved";

// ---- normalising a document read from disk ----

function normalizeItem(v: unknown, i: number): QuoteItem {
  const x = isObj(v) ? v : {};
  const now = new Date(0).toISOString();
  const approvals = isObj(x.approvals) ? x.approvals : {};
  const revision = Math.max(1, Math.round(num(x.revision, 1, 1e9, 1)));
  const base: QuoteItem = {
    id: str(x.id, 80)?.trim() || `q${String(i + 1).padStart(2, "0")}`,
    revision,
    createdAt: str(x.createdAt, 40) ?? now,
    updatedAt: str(x.updatedAt, 40) ?? now,
    theme: str(x.theme, 120) ?? "",
    background: pick(x.background, BACKGROUNDS, "cream"),
    presenter: pick(x.presenter, PRESENTER_MODES, "none"),
    script: str(x.script, 2000) ?? "",
    caption: str(x.caption, 2200) ?? "",
    hashtags: strList(x.hashtags, 30),
    locks: strList(x.locks).filter((l): l is LockableField => (LOCKABLE as readonly string[]).includes(l)),
    approvals: {
      ...(typeof approvals.script === "number" ? { script: approvals.script } : {}),
      ...(typeof approvals.final === "number" ? { final: approvals.final } : {}),
    },
    status: pick(x.status, ["draft", "script-approved", "approved", "rejected"] as const, "draft"),
    exports: Array.isArray(x.exports) ? (x.exports.filter(isObj) as unknown as ItemExport[]).slice(0, 50) : [],
    history: Array.isArray(x.history) ? (x.history.filter(isObj) as unknown as ItemSnapshot[]).slice(0, MAX_REVISIONS_KEPT) : [],
  };
  const extra = cleanPatch(x);
  return {
    ...base,
    ...(extra.characterId ? { characterId: extra.characterId } : {}),
    ...(extra.characterVersion ? { characterVersion: extra.characterVersion } : {}),
    ...(extra.lookId ? { lookId: extra.lookId } : {}),
    ...(typeof x.pairId === "string" ? { pairId: x.pairId.slice(0, 80) } : {}),
    ...(extra.spoken && Object.keys(extra.spoken).length ? { spoken: extra.spoken } : {}),
    ...(extra.phrases?.length ? { phrases: extra.phrases } : {}),
    ...(extra.timing?.length ? { timing: extra.timing } : {}),
    ...(extra.media && Object.keys(extra.media).length ? { media: extra.media } : {}),
    ...(extra.actor ? { actor: extra.actor } : {}),
    ...(typeof x.rejectedReason === "string" ? { rejectedReason: x.rejectedReason.slice(0, 500) } : {}),
    ...(extra.notes ? { notes: extra.notes } : {}),
  };
}

export function normalizeBatch(v: unknown): QuoteBatch {
  if (!isObj(v)) throw new QuotesError("Not a quotes batch");
  if (v.format !== undefined && v.format !== QUOTES_FORMAT) throw new QuotesError(`Not an ${QUOTES_FORMAT} document`);
  const brief = normalizeBrief(v.brief);
  const ids = new Set<string>();
  const items = (Array.isArray(v.items) ? v.items : []).slice(0, MAX_ITEMS).map(normalizeItem).filter((it) => (ids.has(it.id) ? false : (ids.add(it.id), true)));
  const ui = isObj(v.ui) ? v.ui : undefined;
  const now = new Date().toISOString();
  return {
    format: QUOTES_FORMAT,
    version: QUOTES_VERSION,
    id: str(v.id, 80)?.trim() || slugify(brief.name),
    name: str(v.name, 120)?.trim() || brief.name,
    brand: brief.brand,
    owner: str(v.owner, 80) ?? "",
    createdAt: str(v.createdAt, 40) ?? now,
    updatedAt: str(v.updatedAt, 40) ?? now,
    brief,
    ...(isObj(v.briefRef) && typeof v.briefRef.name === "string" && typeof v.briefRef.version === "number" ? { briefRef: { name: v.briefRef.name, version: v.briefRef.version } } : {}),
    items,
    ...(ui
      ? {
          ui: {
            ...(ui.tab === "brief" || ui.tab === "review" || ui.tab === "exports" ? { tab: ui.tab } : {}),
            ...(ui.view === "grid" || ui.view === "table" ? { view: ui.view } : {}),
            ...(Array.isArray(ui.selected) ? { selected: strList(ui.selected, MAX_ITEMS) } : {}),
            ...(typeof ui.open === "string" ? { open: ui.open.slice(0, 80) } : {}),
            ...(isObj(ui.filters) ? { filters: Object.fromEntries(Object.entries(ui.filters).filter(([, x]) => typeof x === "string").slice(0, 20)) as Record<string, string> } : {}),
          },
        }
      : {}),
  };
}

export function newItem(id: string, fields: Partial<QuoteItem>, now = new Date().toISOString()): QuoteItem {
  return {
    id,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    theme: "",
    background: "cream",
    presenter: "none",
    script: "",
    caption: "",
    hashtags: [],
    locks: [],
    approvals: {},
    status: "draft",
    exports: [],
    history: [],
    ...fields,
  };
}

/** Summary counts for the saved-batches list. */
export function batchCounts(b: QuoteBatch) {
  const c = { items: b.items.length, drafts: 0, scriptApproved: 0, approved: 0, rejected: 0, exported: 0, warnings: 0 };
  for (const it of b.items) {
    if (it.status === "rejected") c.rejected++;
    else if (isFinalApproved(it)) c.approved++;
    else if (isScriptApproved(it)) c.scriptApproved++;
    else c.drafts++;
    if (it.exports.some((e) => e.revision === it.revision)) c.exported++;
  }
  return c;
}
