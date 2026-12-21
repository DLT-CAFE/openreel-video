// DLT Cafe: the Quotes character library, kept once per brand outside any batch:
//
//   <venture>/03-design-creative/reference/brand/characters/<id>/character.json
//     portrait.png   approved still (9:16)        sheet.png    character sheet (reference image)
//     cutout.png     portrait without background  green.png    green-screen still (first frame of keyed takes)
//     sample.mp3     voice sample read             looks/<look>.png
//
// A character is a draft until the editor approves portrait, sheet and voice together. Changing
// any of the three makes a new version; posts keep the version they used. Cutouts are made on
// this Mac with Apple's Vision model (free, offline).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { QuotesError } from "../../../quotes/src/model";
import { isDir, isFile, safeJoin, venturesRoot } from "../carousel/config";

const run = promisify(execFile);
type Json = Record<string, unknown>;

export const charactersDir = (venture: string): string => path.join(venturesRoot(), venture, "03-design-creative", "reference", "brand", "characters");

export interface CharacterLook {
  readonly id: string;
  readonly name: string;
  readonly still?: string;
}

export interface Character {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly status: "draft" | "approved";
  readonly approvedVersion?: number;
  readonly age?: number;
  readonly setting?: string;
  readonly wardrobe?: string;
  readonly mic?: string;
  readonly accent?: string;
  readonly language?: string;
  readonly voice?: { readonly provider: string; readonly model?: string; readonly name?: string; readonly id?: string; readonly rejected?: readonly string[] };
  readonly portrait?: string;
  readonly sheet?: string;
  readonly cutout?: string;
  readonly green?: string;
  readonly sample?: string;
  readonly looks: readonly CharacterLook[];
  readonly providerRefs?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly rights: { readonly synthetic: boolean; readonly likeness: string; readonly disclosure: boolean; readonly note?: string };
  readonly notes?: string;
  readonly history?: ReadonlyArray<{ version: number; at: string; changed: readonly string[] }>;
}

const tryJson = (file: string): Json | null => {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
  } catch {
    return null;
  }
};

const fileIn = (dir: string, name: unknown): string | undefined => (typeof name === "string" && name && isFile(path.join(dir, name)) ? name : undefined);

function normalize(dir: string, raw: Json): Character {
  const id = path.basename(dir);
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : undefined);
  const rights = (raw.rights && typeof raw.rights === "object" ? raw.rights : {}) as Json;
  const voice = raw.voice && typeof raw.voice === "object" ? (raw.voice as Character["voice"]) : undefined;
  return {
    id,
    name: s("name") ?? id,
    version: typeof raw.version === "number" ? raw.version : 1,
    status: raw.status === "approved" ? "approved" : "draft",
    ...(typeof raw.approvedVersion === "number" ? { approvedVersion: raw.approvedVersion } : {}),
    ...(typeof raw.age === "number" ? { age: raw.age } : {}),
    ...(s("setting") ? { setting: s("setting") } : {}),
    ...(s("wardrobe") ? { wardrobe: s("wardrobe") } : {}),
    ...(s("mic") ? { mic: s("mic") } : {}),
    ...(s("accent") ? { accent: s("accent") } : {}),
    ...(s("language") ? { language: s("language") } : {}),
    ...(voice ? { voice } : {}),
    ...(fileIn(dir, raw.portrait ?? "portrait.png") ? { portrait: fileIn(dir, raw.portrait ?? "portrait.png") } : {}),
    ...(fileIn(dir, raw.sheet ?? "sheet.png") ? { sheet: fileIn(dir, raw.sheet ?? "sheet.png") } : {}),
    ...(fileIn(dir, raw.cutout ?? "cutout.png") ? { cutout: fileIn(dir, raw.cutout ?? "cutout.png") } : {}),
    ...(fileIn(dir, raw.green ?? "green.png") ? { green: fileIn(dir, raw.green ?? "green.png") } : {}),
    ...(fileIn(dir, raw.sample ?? "sample.mp3") ? { sample: fileIn(dir, raw.sample ?? "sample.mp3") } : {}),
    looks: Array.isArray(raw.looks) ? (raw.looks as Json[]).filter((l) => typeof l.id === "string").map((l) => ({ id: l.id as string, name: typeof l.name === "string" ? l.name : (l.id as string), ...(fileIn(dir, l.still) ? { still: l.still as string } : {}) })) : [],
    ...(raw.providerRefs && typeof raw.providerRefs === "object" ? { providerRefs: raw.providerRefs as Character["providerRefs"] } : {}),
    rights: { synthetic: rights.synthetic !== false, likeness: typeof rights.likeness === "string" ? rights.likeness : "none", disclosure: rights.disclosure !== false, ...(typeof rights.note === "string" ? { note: rights.note } : {}) },
    ...(s("notes") ? { notes: s("notes") } : {}),
    ...(Array.isArray(raw.history) ? { history: raw.history as Character["history"] } : {}),
  };
}

export function listCharacters(venture: string): Character[] {
  const root = charactersDir(venture);
  if (!isDir(root)) return [];
  return readdirSync(root)
    .filter((n) => !n.startsWith(".") && isFile(path.join(root, n, "character.json")))
    .map((n) => {
      const raw = tryJson(path.join(root, n, "character.json"));
      return raw ? normalize(path.join(root, n), raw) : null;
    })
    .filter((c): c is Character => Boolean(c))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getCharacter(venture: string, id: string): Character | null {
  if (!/^[\w-]+$/.test(id)) return null;
  const dir = path.join(charactersDir(venture), id);
  const raw = tryJson(path.join(dir, "character.json"));
  return raw ? normalize(dir, raw) : null;
}

/** Ids of characters that already have a still cutout (for cost estimates). */
export function characterCutouts(venture: string): Set<string> {
  return new Set(listCharacters(venture).filter((c) => c.cutout).map((c) => c.id));
}

export function characterFile(venture: string, id: string, rel: string): string | null {
  if (!/^[\w-]+$/.test(id)) return null;
  const f = safeJoin(path.join(charactersDir(venture), id), rel);
  return f && isFile(f) ? f : null;
}

const EDITABLE = ["name", "age", "setting", "wardrobe", "mic", "accent", "language", "voice", "notes", "status"] as const;
/** Fields whose change makes a new version (posts keep the version they used). */
const VERSIONED = new Set(["voice"]);

/** Edit a character. `status: "approved"` approves the current version (portrait, sheet and voice together). */
export function updateCharacter(venture: string, id: string, patch: Json): Character {
  const dir = path.join(charactersDir(venture), id);
  const file = path.join(dir, "character.json");
  const raw = tryJson(file);
  if (!raw) throw new QuotesError(`No character "${id}"`);
  const bad = Object.keys(patch).filter((k) => !(EDITABLE as readonly string[]).includes(k));
  if (bad.length) throw new QuotesError(`Unknown character field${bad.length > 1 ? "s" : ""}: ${bad.join(", ")}. Editable: ${EDITABLE.join(", ")}`);
  const next: Json = { ...raw };
  const changed: string[] = [];
  for (const k of EDITABLE) {
    if (!(k in patch) || k === "status") continue;
    if (JSON.stringify(raw[k]) === JSON.stringify(patch[k])) continue;
    next[k] = patch[k];
    changed.push(k);
  }
  if (changed.some((k) => VERSIONED.has(k))) bumpVersion(next, changed);
  if (patch.status === "approved") {
    const c = normalize(dir, next);
    if (!c.portrait || !c.sheet || !c.voice?.id) throw new QuotesError(`${c.name} needs a portrait, a sheet and a voice before approval`);
    next.status = "approved";
    next.approvedVersion = c.version;
  } else if (patch.status === "draft") next.status = "draft";
  writeJson(file, next);
  return normalize(dir, next);
}

function bumpVersion(next: Json, changed: readonly string[]): void {
  const v = (typeof next.version === "number" ? next.version : 1) + 1;
  next.version = v;
  next.status = "draft";
  next.history = [{ version: v, at: new Date().toISOString(), changed }, ...(Array.isArray(next.history) ? next.history : [])].slice(0, 30);
}

function writeJson(file: string, v: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(v, null, 2)}\n`);
  renameSync(tmp, file);
}

// ---- cutouts (Apple Vision, on this Mac) ----

const SWIFT = String.raw`// Cafe Content: subject cutout with Apple's on-device Vision model (macOS 14+).
// cutout <in> <out.png>  writes the foreground subject(s) cropped to their extent, with alpha.
import AppKit
import CoreImage
import Vision
let a = CommandLine.arguments
guard a.count >= 3, let ci = CIImage(contentsOf: URL(fileURLWithPath: a[1]), options: [.applyOrientationProperty: true]) else {
  FileHandle.standardError.write("usage: cutout <in> <out.png>\n".data(using: .utf8)!); exit(2)
}
let h = VNImageRequestHandler(ciImage: ci)
let r = VNGenerateForegroundInstanceMaskRequest()
do { try h.perform([r]) } catch { FileHandle.standardError.write("vision failed: \(error)\n".data(using: .utf8)!); exit(1) }
guard let o = r.results?.first, !o.allInstances.isEmpty else { FileHandle.standardError.write("no subject found\n".data(using: .utf8)!); exit(3) }
let buf: CVPixelBuffer
do { buf = try o.generateMaskedImage(ofInstances: o.allInstances, from: h, croppedToInstancesExtent: true) } catch {
  FileHandle.standardError.write("mask failed: \(error)\n".data(using: .utf8)!); exit(1)
}
let out = CIImage(cvPixelBuffer: buf)
let ctx = CIContext()
guard let cs = CGColorSpace(name: CGColorSpace.sRGB) else { exit(1) }
do { try ctx.writePNGRepresentation(of: out, to: URL(fileURLWithPath: a[2]), format: .RGBA8, colorSpace: cs) } catch {
  FileHandle.standardError.write("write failed: \(error)\n".data(using: .utf8)!); exit(1)
}
`;

let built: Promise<string> | null = null;
/** Compile the cutout tool once per source version into ~/.cache/cafe-content (needs Xcode command-line tools). */
function cutoutTool(): Promise<string> {
  if (!built) {
    built = (async () => {
      const dir = path.join(os.homedir(), ".cache", "cafe-content");
      const hash = createHash("sha1").update(SWIFT).digest("hex").slice(0, 10);
      const bin = path.join(dir, `vision-cutout-${hash}`);
      if (existsSync(bin)) return bin;
      mkdirSync(dir, { recursive: true });
      const src = path.join(dir, `vision-cutout-${hash}.swift`);
      writeFileSync(src, SWIFT);
      try {
        await run("swiftc", ["-O", src, "-o", bin], { timeout: 180_000 });
      } catch (error) {
        built = null;
        throw new QuotesError(`Couldn't build the cutout tool (needs Xcode command-line tools: xcode-select --install). ${error instanceof Error ? error.message : ""}`.trim());
      }
      return bin;
    })();
  }
  return built;
}

/** Cut the subject out of an image with Vision: PNG with alpha, cropped to the subject. */
export async function makeCutout(input: string, output: string): Promise<string> {
  if (process.platform !== "darwin") throw new QuotesError("Cutouts are made with Apple's Vision model: macOS only");
  const bin = await cutoutTool();
  const tmp = `${output}.${process.pid}.tmp.png`;
  try {
    await run(bin, [input, tmp], { timeout: 60_000 });
  } catch (error) {
    const msg = (error as { stderr?: string }).stderr?.trim() || (error instanceof Error ? error.message : String(error));
    throw new QuotesError(`Cutout failed: ${msg}`);
  }
  renameSync(tmp, output);
  return output;
}

/** Make (or remake) a character's still cutout from its portrait. */
export async function characterCutout(venture: string, id: string): Promise<Character> {
  const c = getCharacter(venture, id);
  if (!c) throw new QuotesError(`No character "${id}"`);
  if (!c.portrait) throw new QuotesError(`${c.name} has no portrait to cut out`);
  const dir = path.join(charactersDir(venture), id);
  await makeCutout(path.join(dir, c.portrait), path.join(dir, "cutout.png"));
  const file = path.join(dir, "character.json");
  writeJson(file, { ...(tryJson(file) ?? {}), cutout: "cutout.png" });
  return getCharacter(venture, id)!;
}
