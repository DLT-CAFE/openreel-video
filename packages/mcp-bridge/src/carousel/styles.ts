// DLT Cafe: carousel styles. The 7 static styles (engines/carousel/styles.json), the
// live house themes (engines/live-carousel/templates/themes.json) and a brand's own
// styles (<workspace>/styles/index.json, built from an inspiration board). A brand
// with colours recolours the 7 (never redesigns them): role maps live next to the
// engine in dltcafe-brand-roles.json.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { liveThemeFromBrand, recolourCss, type StyleRoleMap } from "../../../carousel/src/brand";
import { brandSheet } from "./brands";
import { isFile, liveEngine, livePython, safeJoin, skillRoot, staticEngine, staticPython, workspaceDir, IMAGE_EXT, VIDEO_EXT } from "./config";
import { check, run } from "./jobs";

export interface CarouselStyle {
  readonly id: string;
  readonly name: string;
  readonly engine: "static" | "live";
  readonly kind: "builtin" | "theme" | "brand";
  readonly look?: string;
  readonly bestFor?: string;
  readonly freeImages?: boolean;
  /** Paths under the skill folder (served at skill/<rel>). */
  readonly preview?: string;
  readonly example?: string;
  readonly template?: string;
  readonly colors?: Record<string, string>;
  /** Brand styles: the board and files under the workspace (served at brand-ws/<venture>/<rel>). */
  readonly board?: string;
  readonly workspacePreview?: string;
  readonly recolourable?: boolean;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export function roleMaps(): Record<string, StyleRoleMap> {
  const raw = readJson<Record<string, unknown>>(path.join(staticEngine(), "dltcafe-brand-roles.json")) ?? {};
  const out: Record<string, StyleRoleMap> = {};
  for (const [k, v] of Object.entries(raw)) if (!k.startsWith("_") && v && typeof v === "object") out[k] = v as StyleRoleMap;
  return out;
}

export function listCarouselStyles(venture?: string): { styles: CarouselStyle[]; brandColors: boolean; skill: string; ok: boolean; error?: string } {
  const file = path.join(staticEngine(), "styles.json");
  const data = readJson<{ styles?: Array<Record<string, unknown>> }>(file);
  if (!data) return { styles: [], brandColors: false, skill: skillRoot(), ok: false, error: `carousel-studio not found at ${skillRoot()} (expected engines/carousel/styles.json)` };
  const roles = roleMaps();
  const styles: CarouselStyle[] = (data.styles ?? []).map((s) => {
    const id = String(s.id);
    const engineRel = (p: unknown): string | undefined => (typeof p === "string" && p ? `engines/carousel/${p}` : undefined);
    return {
      id,
      name: String(s.name ?? id),
      engine: "static",
      kind: "builtin",
      ...(s.look ? { look: String(s.look) } : {}),
      ...(s.best_for ? { bestFor: String(s.best_for) } : {}),
      freeImages: Boolean(s.free_images),
      ...(engineRel(s.sheet) ? { preview: engineRel(s.sheet) } : {}),
      ...(engineRel(s.example) ? { example: engineRel(s.example) } : {}),
      template: String(s.template ?? "template.html"),
      recolourable: Boolean(roles[id]),
    };
  });
  const themes = readJson<Record<string, { about?: string; colors?: Record<string, string> }>>(path.join(liveEngine(), "templates", "themes.json")) ?? {};
  for (const [name, t] of Object.entries(themes)) {
    styles.push({ id: `live:${name}`, name: `Live · ${name}`, engine: "live", kind: "theme", ...(t.about ? { look: t.about } : {}), ...(t.colors ? { colors: t.colors } : {}) });
  }
  let brandColors = false;
  if (venture) {
    const { sheet } = brandSheet(venture);
    const theme = liveThemeFromBrand(venture, sheet);
    brandColors = Boolean(sheet.colors && Object.values(sheet.colors).some(Boolean));
    if (theme) styles.push({ id: `live:${venture}`, name: `Live · ${theme.about}`, engine: "live", kind: "brand", colors: { ...theme.colors } });
    const idx = readJson<{ styles?: Array<Record<string, unknown>> }>(path.join(workspaceDir(venture), "styles", "index.json"));
    for (const s of idx?.styles ?? []) {
      if (typeof s.id !== "string") continue;
      styles.push({
        id: s.id,
        name: String(s.name ?? s.id),
        engine: s.engine === "live" ? "live" : "static",
        kind: "brand",
        ...(s.look ? { look: String(s.look) } : {}),
        ...(s.board ? { board: String(s.board) } : {}),
        ...(typeof s.preview === "string" ? { workspacePreview: s.preview } : {}),
        ...(typeof s.template === "string" ? { template: s.template } : {}),
      });
    }
  }
  return { styles, brandColors, skill: skillRoot(), ok: true };
}

/** A file under the skill folder that pages may load (previews, examples). */
export function skillFile(rel: string): string | null {
  const full = safeJoin(skillRoot(), rel);
  if (!full) return null;
  const ext = path.extname(full).toLowerCase();
  return (IMAGE_EXT.has(ext) || VIDEO_EXT.has(ext)) && isFile(full) ? full : null;
}

/** Recolour CSS for a static style in a brand's colours ("" when the brand has none or the style has no role map). */
export function brandCss(styleId: string, venture: string | undefined, overrides: Record<string, string> = {}, extra: Record<string, string> = {}): string {
  if (!venture && !Object.keys(extra).length) return "";
  const roles = roleMaps()[styleId];
  if (!roles) return "";
  const colors = { ...(venture ? brandSheet(venture).sheet.colors ?? {} : {}), ...extra };
  return recolourCss(roles, colors, overrides);
}

const previewCache = new Map<string, string>();

/** A demo slide of a static style, recoloured in the brand's colours when it has any. */
export async function stylePreviewHtml(styleId: string, venture?: string, index = 1): Promise<string> {
  if (!/^[a-z0-9-]+$/.test(styleId)) throw new Error("Bad style id");
  const n = Math.min(Math.max(Math.round(index) || 1, 1), STATIC_DEMO_SLIDES);
  const css = brandCss(styleId, venture);
  const key = `${styleId}|${n}|${css}`;
  const hit = previewCache.get(key);
  if (hit) return hit;
  const handle = venture ? brandSheet(venture).sheet.handle : undefined;
  const tmp = mkdtempSync(path.join(os.tmpdir(), "dltcafe-css-"));
  try {
    const args = [path.join(staticEngine(), "scripts", "dltcafe_slide.py"), "html", "--style", styleId, "--index", String(n), ...(handle ? ["--handle", handle] : [])];
    if (css) {
      writeFileSync(path.join(tmp, "brand.css"), css);
      args.push("--css", path.join(tmp, "brand.css"));
    }
    const r = check(await run(staticPython(), args, { cwd: path.join(staticEngine(), "scripts"), timeoutMs: 30_000 }), "Style preview");
    previewCache.set(key, r.stdout);
    if (previewCache.size > 64) previewCache.delete(previewCache.keys().next().value as string);
    return r.stdout;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Demo slides per static style (hook, chart, numbers, CTA), from dltcafe_slide.py html --style --index. */
export const STATIC_DEMO_SLIDES = 4;

const liveBuilds = new Map<string, Promise<string>>();

function demoCacheRoot(): string {
  return path.join(os.homedir(), ".openreel", "carousel-cache");
}

/**
 * A live style's template slides, built once per theme colours into ~/.openreel/carousel-cache and
 * reused: returns the build folder (slides/<name>/index.html, self-contained) and the slide names.
 */
export async function liveStyleDemo(styleId: string, venture?: string): Promise<{ dir: string; slides: string[] }> {
  if (!styleId.startsWith("live:")) throw new Error("Not a live style");
  const style = listCarouselStyles(venture).styles.find((s) => s.id === styleId);
  if (!style) throw new Error(`Unknown style ${styleId}`);
  const theme = styleId.slice(5);
  const builtin = style.kind === "theme";
  const hash = createHash("sha1").update(JSON.stringify(style.colors ?? {})).digest("hex").slice(0, 10);
  const dir = path.join(demoCacheRoot(), `live-${theme.replace(/[^a-z0-9-]/gi, "")}-${hash}`);
  const names = (): string[] => {
    try {
      return readdirSync(path.join(dir, "slides")).filter((n) => isFile(path.join(dir, "slides", n, "index.html"))).sort();
    } catch {
      return [];
    }
  };
  if (names().length) return { dir, slides: names() };
  let job = liveBuilds.get(dir);
  if (!job) {
    job = (async () => {
      mkdirSync(demoCacheRoot(), { recursive: true });
      const handle = venture ? brandSheet(venture).sheet.handle : undefined;
      check(
        await run(livePython(), [path.join(liveEngine(), "scripts", "new_carousel.py"), dir, "--mode", "motion", "--theme", builtin ? theme : "cobalt", "--title", style.name, "--handle", (handle ?? "yourbrand").replace(/^@/, ""), "--caption", "", "--force"], { timeoutMs: 120_000 }),
        "Live style preview",
      );
      if (!builtin && style.colors) writeFileSync(path.join(dir, "theme.json"), JSON.stringify({ name: theme, about: style.name, colors: style.colors }, null, 2));
      check(await run(livePython(), [path.join(dir, "build.py")], { cwd: dir, timeoutMs: 180_000 }), "Live style preview build");
      return dir;
    })().finally(() => liveBuilds.delete(dir));
    liveBuilds.set(dir, job);
  }
  await job;
  return { dir, slides: names() };
}

/** A file of a built live style demo (slides/<name>/…). */
export function liveDemoFile(dir: string, rel: string): string | null {
  const full = safeJoin(path.join(dir, "slides"), rel);
  return full && existsSync(full) && isFile(full) ? full : null;
}
