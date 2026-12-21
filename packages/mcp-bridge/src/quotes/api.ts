// DLT Cafe: the Quotes HTTP API, shared by the desktop app (app://openreel/__dltcafe/quotes/…)
// and the web bridge hub (http://127.0.0.1:<port>/quotes/k/<pairing code>/…). Like the carousel
// API, callers do transport and access checks; this maps a path to work.
//
//   GET    batches?brand=                     saved batches (owner, last change, counts, spend)
//   POST   plan                               {brief} -> rows, duplicates, left out, estimate (no writes)
//   POST   batches                            {brief, scripts?} -> new batch folder with exactly the planned rows
//   GET    b/<key>                            the batch, its checks, history, export folder
//   PATCH  b/<key>                            {name?, brief?, ui?}  (ui alone: no undo step)
//   POST   b/<key>/undo | redo
//   PATCH  b/<key>/items/<id>                 {patch, force?}  one person's edit (force = edit locked fields)
//   POST   b/<key>/bulk                       {ids, action, patch?, reason?} -> report of changed and skipped rows
//   POST   b/<key>/paste                      {text, ids?}
//   POST   b/<key>/media                      {path, kind, id?, field?} import a file (and set it on an item)
//   POST   b/<key>/cutout                     {id, path} Vision cutout of an image, set as the item's still
//   GET    b/<key>/file/<rel>
//   PUT    b/<key>/export/<id>/<revision>.<mp4|png>   rendered bytes
//   POST   b/<key>/export/<id>/finish         {revision, files, srt?, durationSec?}
//   GET    characters/<brand>[/<id>]   PATCH characters/<brand>/<id>   POST characters/<brand>/<id>/cutout
//   GET    characters/<brand>/<id>/file/<rel>
//   GET    library/<brand>   GET library/<brand>/file/<rel>
//   GET    briefs/<brand>    POST briefs/<brand> {brief}
import { QuotesError } from "../../../quotes/src/model";
import { checkScripts } from "../../../quotes/src/script";
import { isVenture, runDirFromKey, runKey, VENTURES } from "../carousel/config";
import { characterCutout, characterFile, getCharacter, listCharacters, makeCutout, updateCharacter } from "./characters";
import {
  batchFile,
  bulk,
  type BulkAction,
  createBatch,
  editItem,
  exportDir,
  finishExport,
  historyOf,
  importMedia,
  library,
  libraryFile,
  listBatches,
  listBriefs,
  loadBatch,
  pasteScripts,
  patchBatch,
  planFor,
  resolveBatch,
  saveBatch,
  saveBrief,
  undoBatch,
  writeExportFile,
} from "./store";
import path from "node:path";

export type ApiReply = { readonly status: number; readonly json: unknown } | { readonly status: number; readonly file: string };

const ok = (json: unknown): ApiReply => ({ status: 200, json });
const bad = (status: number, error: string): ApiReply => ({ status, json: { error } });

export const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Largest rendered export accepted in one PUT. */
export const MAX_EXPORT_BYTES = 400 * 1024 * 1024;

const BULK: readonly BulkAction[] = ["approve-script", "approve-final", "reject", "reopen", "duplicate", "delete", "patch"];

export function batchView(dir: string) {
  const batch = loadBatch(dir);
  const warnings = checkScripts(
    batch.items.map((i) => ({ id: i.id, script: i.script, ...(i.spoken ? { spoken: i.spoken } : {}), ...(i.pairId ? { pairId: i.pairId } : {}) })),
    { minWords: batch.brief.script.minWords, maxWords: batch.brief.script.maxWords, requiredPhrases: batch.brief.requiredPhrases, exclusions: batch.brief.exclusions, maxHookChars: 90 },
  );
  return { batch, key: runKey(dir), dir, history: historyOf(dir), warnings, exportDir: exportDir(batch), characters: listCharacters(batch.brand), library: library(batch.brand) };
}

function dirOf(key: string | undefined): string {
  const dir = key ? runDirFromKey(key) : null;
  if (!dir) throw new QuotesError("Unknown batch");
  return resolveBatch(dir);
}

export async function handleQuotesApi(method: string, rel: string, query: URLSearchParams, readBody: () => Promise<string>, readBytes: () => Promise<Buffer>): Promise<ApiReply> {
  const parts = rel.replace(/^\/+/, "").split("/").map(decodeURIComponent);
  const body = async (): Promise<Record<string, unknown>> => {
    if (!WRITE_METHODS.has(method)) return {};
    const text = await readBody();
    if (!text) return {};
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  };
  try {
    const [head, a, b, c, d] = parts;
    if (head === "batches" && !a) {
      if (method === "GET") {
        const brand = query.get("brand") ?? undefined;
        if (brand && !isVenture(brand)) return bad(404, "Unknown brand");
        return ok({ batches: listBatches(brand), ventures: VENTURES });
      }
      if (method === "POST") {
        const x = await body();
        const dir = createBatch(x.brief, { ...(typeof x.scripts === "string" ? { scripts: x.scripts } : {}) });
        return ok(batchView(dir));
      }
    }
    if (head === "plan" && method === "POST") {
      const x = await body();
      return ok(planFor(x.brief));
    }
    if (head === "characters") {
      if (!isVenture(a)) return bad(404, "Unknown brand");
      if (!b && method === "GET") return ok({ characters: listCharacters(a) });
      if (!b) return bad(405, "Method not allowed");
      if (!c && method === "GET") {
        const ch = getCharacter(a, b);
        return ch ? ok(ch) : bad(404, "Unknown character");
      }
      if (!c && method === "PATCH") return ok(updateCharacter(a, b, await body()));
      if (c === "cutout" && method === "POST") return ok(await characterCutout(a, b));
      if (c === "file" && method === "GET") {
        const f = characterFile(a, b, parts.slice(4).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      return bad(404, "Not found");
    }
    if (head === "library") {
      if (!isVenture(a)) return bad(404, "Unknown brand");
      if (!b && method === "GET") return ok(library(a));
      if (b === "file" && method === "GET") {
        const f = libraryFile(a, parts.slice(3).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      return bad(404, "Not found");
    }
    if (head === "briefs") {
      if (!isVenture(a)) return bad(404, "Unknown brand");
      if (method === "GET") return ok({ briefs: listBriefs(a) });
      if (method === "POST") return ok(saveBrief(a, { ...((await body()).brief as object), brand: a }));
      return bad(405, "Method not allowed");
    }
    if (head === "b") {
      const dir = dirOf(a);
      if (!b) {
        if (method === "GET") return ok(batchView(dir));
        if (method === "PATCH") {
          patchBatch(dir, await body());
          return ok(batchView(dir));
        }
        return bad(405, "Method not allowed");
      }
      if ((b === "undo" || b === "redo") && method === "POST") {
        const label = undoBatch(dir, b === "redo");
        return ok({ label, ...batchView(dir) });
      }
      if (b === "items" && c && method === "PATCH") {
        const x = await body();
        const r = editItem(dir, c, x.patch, Boolean(x.force));
        return ok({ changed: r.changed, skipped: r.skipped, ...batchView(dir) });
      }
      if (b === "bulk" && method === "POST") {
        const x = await body();
        const action = String(x.action ?? "") as BulkAction;
        if (!BULK.includes(action)) return bad(400, `Unknown action "${action}". Use ${BULK.join(", ")}`);
        const ids = Array.isArray(x.ids) ? x.ids.map(String) : [];
        if (!ids.length) return bad(400, "Choose rows first");
        const r = bulk(dir, ids, action, { ...(x.patch !== undefined ? { patch: x.patch } : {}), ...(typeof x.reason === "string" ? { reason: x.reason } : {}) });
        return ok({ report: r.report, ...batchView(dir) });
      }
      if (b === "paste" && method === "POST") {
        const x = await body();
        const r = pasteScripts(dir, String(x.text ?? ""), Array.isArray(x.ids) ? x.ids.map(String) : undefined);
        return ok({ report: r.report, ...batchView(dir) });
      }
      if (b === "media" && method === "POST") {
        const x = await body();
        const kind = String(x.kind ?? "") as "cutout" | "clip" | "audio" | "image";
        if (!["cutout", "clip", "audio", "image"].includes(kind)) return bad(400, "kind must be cutout, clip, audio or image");
        const relPath = importMedia(dir, String(x.path ?? ""), kind);
        if (typeof x.id === "string" && x.id) {
          const field = kind === "image" ? "cutout" : kind;
          const item = loadBatch(dir).items.find((i) => i.id === x.id);
          if (!item) return bad(404, `No item "${x.id}"`);
          editItem(dir, x.id, { media: { ...(item.media ?? {}), [field]: relPath } }, true);
        }
        return ok({ path: relPath, ...batchView(dir) });
      }
      if (b === "cutout" && method === "POST") {
        const x = await body();
        const id = String(x.id ?? "");
        const item = loadBatch(dir).items.find((i) => i.id === id);
        if (!item) return bad(404, `No item "${id}"`);
        const src = importMedia(dir, String(x.path ?? ""), "image");
        const out = path.join(dir, "media", `${id}-cutout-${Date.now().toString(36)}.png`);
        await makeCutout(path.join(dir, src), out);
        editItem(dir, id, { media: { ...(item.media ?? {}), cutout: path.relative(dir, out) } }, true);
        return ok(batchView(dir));
      }
      if (b === "file" && method === "GET") {
        const f = batchFile(dir, parts.slice(3).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      if (b === "export" && c) {
        if (d === "finish" && method === "POST") {
          const x = await body();
          const r = finishExport(dir, c, Number(x.revision), Array.isArray(x.files) ? x.files.map(String) : [], { ...(typeof x.srt === "string" ? { srt: x.srt } : {}), ...(typeof x.durationSec === "number" ? { durationSec: x.durationSec } : {}) });
          return ok({ files: r.files, manifest: r.manifest, ...batchView(dir) });
        }
        const m = d ? /^(\d+)\.(mp4|png)$/.exec(d) : null;
        if (m && method === "PUT") {
          const bytes = await readBytes();
          return ok({ file: writeExportFile(dir, c, Number(m[1]), m[2]!, bytes) });
        }
      }
      if (b === "save" && method === "POST") {
        // Re-save as-is (touch): used after a restore to mark the batch as just opened.
        saveBatch(dir, loadBatch(dir), null);
        return ok(batchView(dir));
      }
      return bad(404, "Not found");
    }
    return bad(404, "Not found");
  } catch (error) {
    if (error instanceof SyntaxError) return bad(400, "Bad JSON");
    const msg = error instanceof Error ? error.message : String(error);
    const known = error instanceof QuotesError || (error instanceof Error && error.constructor === Error);
    return bad(known ? 400 : 500, msg);
  }
}
