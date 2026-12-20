// DLT Cafe: where agent exports go. The renderer asks for a destination; this picks the default
// folder, checks a requested path stays inside the user's home folder, creates the folder and never
// overwrites an existing file (adds " 2", " 3"…). The bytes are then written with the usual fs
// writer (fsOpenWrite).
import { existsSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { handle } from "./ipc";

const EXTS = new Set(["mp4", "mov", "webm", "png", "jpg", "jpeg", "webp", "wav", "mp3", "aac", "flac", "ogg"]);

function safeName(name: string): string {
  return name.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";
}

/** The default export folder for a project: ~/DLT-Cafe/01-group/03-design-creative/exports/<project>, else ~/Movies/Cafe Content/<project>. */
export function defaultExportDir(project: string): string {
  const home = os.homedir();
  const dlt = path.join(home, "DLT-Cafe", "01-group", "03-design-creative");
  const root = existsSync(dlt) ? path.join(dlt, "exports") : path.join(home, "Movies", "Cafe Content");
  return path.join(root, safeName(project));
}

export function resolveExportPath(args: { outputPath?: string; projectName: string; ext: string; suffix?: string }): string {
  const ext = args.ext.toLowerCase().replace(/^\./, "");
  if (!EXTS.has(ext)) throw new Error(`Unsupported export extension .${ext}`);
  const home = os.homedir();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${safeName(args.projectName)}${args.suffix ? ` ${args.suffix}` : ""} ${stamp}.${ext}`;
  let target: string;
  if (args.outputPath && args.outputPath.trim()) {
    const raw = args.outputPath.trim().replace(/^~(?=$|\/)/, home);
    if (!path.isAbsolute(raw)) throw new Error("outputPath must be absolute (or start with ~/)");
    const norm = path.normalize(raw);
    const rel = path.relative(home, norm);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("outputPath must be inside your home folder");
    if (rel.split(path.sep).some((part) => part === "Library" || (part.startsWith(".") && part.length > 1))) {
      throw new Error("outputPath can't be in Library or a hidden folder");
    }
    const isDir = raw.endsWith("/") || (existsSync(norm) && statSync(norm).isDirectory()) || !path.extname(norm);
    target = isDir ? path.join(norm, fileName) : norm;
    if (!isDir && path.extname(target).slice(1).toLowerCase() !== ext) {
      throw new Error(`outputPath ends in ${path.extname(target)} but the export is .${ext}`);
    }
  } else {
    target = path.join(defaultExportDir(args.projectName), fileName);
  }
  mkdirSync(path.dirname(target), { recursive: true });
  if (!existsSync(target)) return target;
  const base = target.slice(0, -(ext.length + 1));
  for (let n = 2; n < 1000; n++) {
    const next = `${base} ${n}.${ext}`;
    if (!existsSync(next)) return next;
  }
  throw new Error("Too many exports with this name");
}

export function installExportIpc(): void {
  handle(
    "dltcafe:export:path",
    z.object({ outputPath: z.string().max(1000).optional(), projectName: z.string().max(200), ext: z.string().max(8), suffix: z.string().max(40).optional() }),
    (args) => resolveExportPath(args),
  );
  handle("dltcafe:export:stat", z.object({ path: z.string().max(1000) }), ({ path: p }) => {
    const rel = path.relative(os.homedir(), p);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Not an export path");
    return { bytes: statSync(p).size };
  });
}
