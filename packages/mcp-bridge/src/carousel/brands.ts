// DLT Cafe: the brand library, read from each venture's reference/brand folder.
//   brand-doc.md                 the brand doc (who, voice, colours, type, handle, rules)
//   sheet/brand-sheet.json       colours and type as data (carousel-studio makes it from the doc)
//   logos/ fonts/ characters/ photos/   files
//   inspiration/<board>/         reference images; a board can become a brand carousel style
// Colours are never invented: without a sheet, only hex values written in the doc's
// "Colours" section count.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { BRAND_TOKENS, type BrandSheet, liveThemeFromBrand, liveThemeWarnings, ventureName } from "../../../carousel/src/brand";
import { brandDir, IMAGE_EXT, isDir, isFile, safeJoin, VENTURES, VIDEO_EXT, workspaceDir, MEDIA_TYPES } from "./config";

export const BRAND_FOLDERS = ["logos", "fonts", "characters", "photos"] as const;

function listFiles(dir: string, depth = 0): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const n of names.sort()) {
    if (n.startsWith(".")) continue;
    const full = path.join(dir, n);
    if (isDir(full)) {
      if (depth < 2) out.push(...listFiles(full, depth + 1).map((f) => `${n}/${f}`));
    } else if (MEDIA_TYPES[path.extname(n).toLowerCase()]) out.push(n);
  }
  return out;
}

/** Hex colours from the doc's "## Colours" section: "- Primary: Cobalt #2041f2". */
export function colorsFromDoc(doc: string): Partial<Record<string, string>> {
  const section = /^##\s*Colou?rs?\s*$([\s\S]*?)(?=^##\s|$(?![\s\S]))/im.exec(doc)?.[1] ?? "";
  const out: Record<string, string> = {};
  for (const line of section.split("\n")) {
    const m = /^\s*[-*]\s*([A-Za-z _-]+?)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const hex = /#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(m[2])?.[0];
    if (!hex) continue;
    const key = m[1].trim().toLowerCase().replace(/[\s-]+/g, "_");
    const token = key === "text_muted" || key === "muted" ? "text_muted" : key;
    if ((BRAND_TOKENS as readonly string[]).includes(token)) out[token] = hex.toLowerCase();
  }
  return out;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** The sheet if there is one, else what the doc's colour lines give. */
export function brandSheet(venture: string): { sheet: BrandSheet; source: "sheet" | "doc" | "none" } {
  const dir = brandDir(venture);
  const sheet = readJson<BrandSheet>(path.join(dir, "sheet", "brand-sheet.json"));
  if (sheet && sheet.colors && Object.values(sheet.colors).some(Boolean)) return { sheet, source: "sheet" };
  let doc = "";
  try {
    doc = readFileSync(path.join(dir, "brand-doc.md"), "utf8");
  } catch {
    // no doc
  }
  const colors = colorsFromDoc(doc);
  const handle = /^##\s*Handle[^\n]*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/im.exec(doc)?.[1].match(/@[\w.]+/)?.[0];
  return Object.keys(colors).length
    ? { sheet: { brand: ventureName(venture), colors, ...(handle ? { handle } : {}) }, source: "doc" }
    : { sheet: { brand: ventureName(venture), ...(handle ? { handle } : {}) }, source: "none" };
}

export interface BrandSummary {
  readonly id: string;
  readonly name: string;
  readonly dir: string;
  readonly exists: boolean;
  readonly docFilled: boolean;
  readonly colorSource: "sheet" | "doc" | "none";
  readonly colors: Partial<Record<string, string>>;
  readonly handle?: string;
  readonly counts: Record<string, number>;
  readonly boards: string[];
  readonly carousels: number;
}

/** A doc still holding the template's blank lines counts as not filled. */
function docFilled(doc: string): boolean {
  if (!doc.trim()) return false;
  return !/One line on what .+ does and for whom\./.test(doc) || Object.keys(colorsFromDoc(doc)).length > 0;
}

export function listBoards(venture: string): string[] {
  const dir = path.join(brandDir(venture), "inspiration");
  try {
    return readdirSync(dir).filter((n) => !n.startsWith(".") && isDir(path.join(dir, n))).sort();
  } catch {
    return [];
  }
}

export function summarizeBrand(venture: string): BrandSummary {
  const dir = brandDir(venture);
  let doc = "";
  try {
    doc = readFileSync(path.join(dir, "brand-doc.md"), "utf8");
  } catch {
    // none
  }
  const { sheet, source } = brandSheet(venture);
  const counts: Record<string, number> = {};
  for (const f of [...BRAND_FOLDERS, "inspiration"]) counts[f] = listFiles(path.join(dir, f)).length;
  return {
    id: venture,
    name: ventureName(venture),
    dir,
    exists: isDir(dir),
    docFilled: docFilled(doc),
    colorSource: source,
    colors: sheet.colors ?? {},
    ...(sheet.handle ? { handle: sheet.handle } : {}),
    counts,
    boards: listBoards(venture),
    carousels: listCarousels(venture).length,
  };
}

export const listBrands = (): BrandSummary[] => VENTURES.map(summarizeBrand);

export interface CarouselEntry {
  readonly runDir: string;
  readonly name: string;
  readonly engine: "live" | "static";
  readonly hasDoc: boolean;
  readonly updated: number;
}

/** Carousels in a venture's workspace: live projects (motion/<slug>, or <slug>/ with carousel.json) and static runs (runs/<run>/plan.json). */
export function listCarousels(venture: string): CarouselEntry[] {
  const ws = workspaceDir(venture);
  const out: CarouselEntry[] = [];
  const scan = (parent: string, engineHint?: "live" | "static"): void => {
    let names: string[];
    try {
      names = readdirSync(parent);
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith(".") || n.startsWith("_")) continue;
      const d = path.join(parent, n);
      if (!isDir(d)) continue;
      const live = isFile(path.join(d, "carousel.json")) && isDir(path.join(d, "src"));
      const stat = isFile(path.join(d, "plan.json"));
      if (!live && !stat) continue;
      if (engineHint === "static" && !stat) continue;
      let updated = 0;
      try {
        updated = statSync(d).mtimeMs;
      } catch {
        // ignore
      }
      out.push({ runDir: d, name: n, engine: live ? "live" : "static", hasDoc: isFile(path.join(d, "carousel.openreel.json")), updated });
    }
  };
  scan(ws);
  scan(path.join(ws, "motion"), "live");
  scan(path.join(ws, "runs"), "static");
  return out.sort((a, b) => b.updated - a.updated);
}

export interface BrandDetail extends BrandSummary {
  readonly doc: string;
  readonly sheet: BrandSheet;
  readonly files: Record<string, string[]>;
  readonly boardFiles: Record<string, string[]>;
  readonly liveTheme: ReturnType<typeof liveThemeFromBrand>;
  readonly liveThemeWarnings: string[];
  readonly carouselList: CarouselEntry[];
  readonly workspace: string;
  readonly styleRequests: StyleRequest[];
}

export function getBrand(venture: string): BrandDetail {
  const dir = brandDir(venture);
  let doc = "";
  try {
    doc = readFileSync(path.join(dir, "brand-doc.md"), "utf8");
  } catch {
    // none
  }
  const { sheet } = brandSheet(venture);
  const files: Record<string, string[]> = {};
  for (const f of BRAND_FOLDERS) files[f] = listFiles(path.join(dir, f));
  const boardFiles: Record<string, string[]> = {};
  for (const b of listBoards(venture)) {
    boardFiles[b] = listFiles(path.join(dir, "inspiration", b)).filter((f) => IMAGE_EXT.has(path.extname(f).toLowerCase()) || VIDEO_EXT.has(path.extname(f).toLowerCase()));
  }
  const loose = listFiles(path.join(dir, "inspiration")).filter((f) => !f.includes("/"));
  if (loose.length) boardFiles[""] = loose;
  const theme = liveThemeFromBrand(venture, sheet);
  return {
    ...summarizeBrand(venture),
    doc,
    sheet,
    files,
    boardFiles,
    liveTheme: theme,
    liveThemeWarnings: theme ? liveThemeWarnings(theme) : [],
    carouselList: listCarousels(venture),
    workspace: workspaceDir(venture),
    styleRequests: styleRequests(venture),
  };
}

const MAX_DOC = 200_000;
export function writeBrandDoc(venture: string, text: string): void {
  if (typeof text !== "string" || text.length > MAX_DOC) throw new Error("Brand doc must be text under 200 KB");
  const dir = brandDir(venture);
  if (!isDir(dir)) throw new Error(`No brand folder at ${dir}`);
  writeFileSync(path.join(dir, "brand-doc.md"), text);
}

/** A file in the brand folder (only known media/text types). */
export function brandFile(venture: string, rel: string): string | null {
  const full = safeJoin(brandDir(venture), rel);
  if (!full || !MEDIA_TYPES[path.extname(full).toLowerCase()]) return null;
  return isFile(full) ? full : null;
}

// ---- "Build style from this": requests for the agent, kept next to the brand's styles ----

export interface StyleRequest {
  readonly board: string;
  readonly files: string[];
  readonly status: "waiting" | "in-progress" | "done" | "cancelled";
  readonly note?: string;
  readonly styleId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const requestsDir = (venture: string): string => path.join(workspaceDir(venture), "styles", "requests");
const boardSlug = (board: string): string => board.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "inspiration";

export function styleRequests(venture: string): StyleRequest[] {
  let names: string[];
  try {
    names = readdirSync(requestsDir(venture)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  return names.map((n) => readJson<StyleRequest>(path.join(requestsDir(venture), n))).filter((r): r is StyleRequest => Boolean(r));
}

export function requestStyle(venture: string, board: string, note?: string): StyleRequest {
  const boards = getBrand(venture).boardFiles;
  const files = boards[board];
  if (!files || !files.length) throw new Error(`The inspiration board "${board || "(loose files)"}" has no images`);
  const dir = path.join(brandDir(venture), "inspiration", board);
  const now = new Date().toISOString();
  const req: StyleRequest = { board, files: files.map((f) => path.join(dir, f)), status: "waiting", ...(note ? { note } : {}), createdAt: now, updatedAt: now };
  mkdirSync(requestsDir(venture), { recursive: true });
  writeFileSync(path.join(requestsDir(venture), `${boardSlug(board)}.json`), JSON.stringify(req, null, 2));
  return req;
}

export function updateStyleRequest(venture: string, board: string, patch: { status?: StyleRequest["status"]; note?: string; styleId?: string }): StyleRequest {
  const file = path.join(requestsDir(venture), `${boardSlug(board)}.json`);
  const cur = readJson<StyleRequest>(file);
  if (!cur) throw new Error(`No style request for board "${board}"`);
  const next: StyleRequest = { ...cur, ...patch, updatedAt: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(next, null, 2));
  return next;
}
