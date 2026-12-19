// DLT Cafe: where carousel work lives on disk, and the path checks every carousel
// route goes through. Nothing from the carousel-studio skill or the venture folders
// is in the repo: it is all read from disk at runtime (licensed / private content).
//
//   skill      OPENREEL_CAROUSEL_SKILL   default ~/DLT-Cafe/03-shared/skills/custom/carousel-studio
//   ventures   OPENREEL_VENTURES_ROOT    default ~/DLT-Cafe/02-ventures
//   approved   OPENREEL_MEDIA_ROOTS      default ~/DLT-Cafe (colon-separated, "~" expanded)
//
// Every run folder, brand file or media file is realpath'd and must sit inside an
// approved root, so ".." and symlinks can't reach anything else.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const VENTURES = ["coagent-labs", "dltcafe", "fde", "goalgen", "introduck", "prenima"] as const;

export function expandHome(p: string, home = os.homedir()): string {
  if (p === "~") return home;
  if (p.startsWith("~/")) return path.join(home, p.slice(2));
  return p;
}

export function skillRoot(): string {
  return expandHome(process.env.OPENREEL_CAROUSEL_SKILL || "~/DLT-Cafe/03-shared/skills/custom/carousel-studio");
}
export function venturesRoot(): string {
  return expandHome(process.env.OPENREEL_VENTURES_ROOT || "~/DLT-Cafe/02-ventures");
}
export const staticEngine = (): string => path.join(skillRoot(), "engines", "carousel");
export const liveEngine = (): string => path.join(skillRoot(), "engines", "live-carousel");
/** The static engine's own venv (Pillow, Playwright...); system python lacks them. */
export function staticPython(): string {
  const venv = path.join(staticEngine(), ".venv", "bin", "python");
  return existsSync(venv) ? venv : "python3";
}
export const livePython = (): string => path.join(liveEngine(), "scripts", "py");

export function brandDir(venture: string): string {
  return path.join(venturesRoot(), venture, "03-design-creative", "reference", "brand");
}
/** Where a venture's carousels go: <venture>/03-design-creative/active/carousels. */
export function workspaceDir(venture: string): string {
  return path.join(venturesRoot(), venture, "03-design-creative", "active", "carousels");
}
export function isVenture(v: unknown): v is (typeof VENTURES)[number] {
  return typeof v === "string" && (VENTURES as readonly string[]).includes(v);
}

function approvedRoots(): string[] {
  const raw = process.env.OPENREEL_MEDIA_ROOTS;
  const list = raw && raw.trim() ? raw.split(":") : ["~/DLT-Cafe"];
  const out: string[] = [];
  for (const r of list.map((s) => expandHome(s.trim())).filter((s) => path.isAbsolute(s))) {
    try {
      out.push(realpathSync(r));
    } catch {
      // missing root
    }
  }
  return out;
}

export function isInside(target: string, root: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || !(rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

/** Realpath of an existing path inside an approved root, else null. */
export function approvedPath(p: string): string | null {
  if (typeof p !== "string" || !p.trim()) return null;
  const requested = expandHome(p.trim());
  if (!path.isAbsolute(requested)) return null;
  let real: string;
  try {
    real = realpathSync(requested);
  } catch {
    return null;
  }
  return approvedRoots().some((root) => isInside(real, root)) ? real : null;
}

/** Joins rel under base and checks it stays there (no "..", no dotfiles). Doesn't touch disk. */
export function safeJoin(base: string, rel: string): string | null {
  let clean: string;
  try {
    clean = decodeURIComponent(rel).replace(/^\/+/, "");
  } catch {
    return null;
  }
  if (!clean || clean.split("/").some((part) => part === ".." || part.startsWith("."))) return null;
  const full = path.normalize(path.join(base, clean));
  return isInside(full, base) && full !== base ? full : null;
}

export function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Run folders are addressed by an opaque key (base64url of the path) so URLs need no lookup table. */
export const runKey = (dir: string): string => Buffer.from(dir, "utf8").toString("base64url");
export function runDirFromKey(key: string): string | null {
  let dir: string;
  try {
    dir = Buffer.from(key, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const real = approvedPath(dir);
  return real && isDir(real) ? real : null;
}

let cachedPath: string | undefined;
/** The login shell's PATH (GUI apps get a short one; node, npx, ffmpeg live on the shell's). */
export function shellPath(): string {
  if (cachedPath !== undefined) return cachedPath;
  const base = process.env.PATH ?? "";
  try {
    const out = execFileSync(process.env.SHELL || "/bin/zsh", ["-lc", "printf %s \"$PATH\""], { timeout: 4000 }).toString().trim();
    cachedPath = out ? `${out}:${base}` : base;
  } catch {
    cachedPath = `/opt/homebrew/bin:/usr/local/bin:${base}`;
  }
  return cachedPath;
}

export const MEDIA_TYPES: Readonly<Record<string, string>> = {
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
export const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg"]);
export const VIDEO_EXT = new Set([".mp4", ".mov", ".webm"]);
export const contentTypeOf = (file: string): string => MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
