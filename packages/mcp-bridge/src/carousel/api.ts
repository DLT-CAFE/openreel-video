// DLT Cafe: the carousel + brand HTTP API, shared by the desktop app (app://openreel/__dltcafe/carousel/…)
// and the web bridge hub (http://127.0.0.1:<port>/carousel/k/<pairing code>/…). The callers do the
// transport and the access checks (the hub: pairing code, allowed Origin for writes); this module
// only maps a path to work.
import { CarouselError } from "../../../carousel/src/model";
import { brandFile, getBrand, listBrands, listCarousels, requestStyle, styleRequests, updateStyleRequest, writeBrandDoc } from "./brands";
import { isVenture, runDirFromKey, runKey, VENTURES } from "./config";
import { getJob, listJobs, stopJob, type Job } from "./jobs";
import {
  applyPart,
  buildLive,
  createJob,
  duplicate,
  exportCarousel,
  exportDir,
  getCode,
  historyOf,
  loadDoc,
  patchDoc,
  putCode,
  remove,
  renderJob,
  reorder,
  resolveRun,
  runFile,
  saveDoc,
  setMedia,
  slideParts,
  staticSlideHtml,
  undo,
  carouselWarnings,
} from "./runs";
import { listCarouselStyles, skillFile, stylePreviewHtml, liveDemoFile, liveStyleDemo, STATIC_DEMO_SLIDES } from "./styles";

export type ApiReply =
  | { readonly status: number; readonly json: unknown }
  | { readonly status: number; readonly file: string }
  | { readonly status: number; readonly html: string };

const ok = (json: unknown): ApiReply => ({ status: 200, json });
const bad = (status: number, error: string): ApiReply => ({ status, json: { error } });

function jobView(j: Job) {
  return { id: j.id, kind: j.kind, label: j.label, runKey: j.runDir ? runKey(j.runDir) : undefined, runDir: j.runDir, slideIds: j.slideIds, status: j.status, log: j.log.slice(-40), startedAt: j.startedAt, endedAt: j.endedAt, result: j.result, error: j.error };
}

function docView(dir: string) {
  const doc = loadDoc(dir);
  return { doc, key: runKey(dir), history: historyOf(dir), warnings: carouselWarnings(doc), exportDir: exportDir(doc), jobs: listJobs(dir).slice(0, 5).map(jobView) };
}

export const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function handleCarouselApi(method: string, rel: string, query: URLSearchParams, readBody: () => Promise<string>): Promise<ApiReply> {
  const parts = rel.replace(/^\/+/, "").split("/");
  const body = async (): Promise<Record<string, unknown>> => {
    if (!WRITE_METHODS.has(method)) return {};
    const text = await readBody();
    if (!text) return {};
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  };
  try {
    const [head, a, b, c, d] = parts;
    // ---- brands ----
    if (head === "brands") {
      if (!a && method === "GET") return ok({ brands: listBrands(), ventures: VENTURES });
      if (!isVenture(a)) return bad(404, "Unknown brand");
      if (!b && method === "GET") return ok(getBrand(a));
      if (b === "doc" && method === "PUT") {
        writeBrandDoc(a, String((await body()).text ?? ""));
        return ok(getBrand(a));
      }
      if (b === "style-request" && method === "POST") {
        const x = await body();
        return ok(requestStyle(a, String(x.board ?? ""), typeof x.note === "string" ? x.note : undefined));
      }
      if (b === "style-request" && method === "PATCH") {
        const x = await body();
        return ok(updateStyleRequest(a, String(x.board ?? ""), x as never));
      }
      if (b === "file" && method === "GET") {
        const f = brandFile(a, parts.slice(3).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      return bad(404, "Not found");
    }
    if (head === "styles" && method === "GET") {
      const brand = query.get("brand") ?? undefined;
      if (brand && !isVenture(brand)) return bad(404, "Unknown brand");
      if (!a) return ok(listCarouselStyles(brand));
      if (b === "preview.html") return { status: 200, html: await stylePreviewHtml(a, brand, Number(query.get("index") ?? 1)) };
      // Big swipeable preview: static styles -> numbered demo slides; live styles -> the template slides, built and cached.
      const sid = decodeURIComponent(a);
      if (b === "demo") {
        if (sid.startsWith("live:")) {
          const d = await liveStyleDemo(sid, brand);
          return ok({ engine: "live", slides: d.slides.map((n) => ({ name: n, path: `styles/${encodeURIComponent(sid)}/live/${brand ?? "_"}/${n}/index.html` })) });
        }
        return ok({ engine: "static", slides: Array.from({ length: STATIC_DEMO_SLIDES }, (_, i) => ({ name: String(i + 1), path: `styles/${encodeURIComponent(sid)}/preview.html?index=${i + 1}${brand ? `&brand=${brand}` : ""}` })) });
      }
      if (b === "live" && sid.startsWith("live:")) {
        const v = parts[3] && parts[3] !== "_" ? parts[3] : undefined;
        if (v && !isVenture(v)) return bad(404, "Unknown brand");
        const d = await liveStyleDemo(sid, v);
        const f = liveDemoFile(d.dir, parts.slice(4).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      return bad(404, "Not found");
    }
    if (head === "skill" && method === "GET") {
      const f = skillFile(parts.slice(1).join("/"));
      return f ? { status: 200, file: f } : bad(404, "Not found");
    }
    if (head === "carousels" && method === "GET") {
      const brand = query.get("brand");
      if (brand) return isVenture(brand) ? ok({ carousels: listCarousels(brand).map((e) => ({ ...e, key: runKey(e.runDir) })) }) : bad(404, "Unknown brand");
      return ok({ carousels: VENTURES.flatMap((v) => listCarousels(v).map((e) => ({ ...e, brand: v, key: runKey(e.runDir) }))) });
    }
    // Everything waiting for the agent: style requests from inspiration boards, carousels whose slides need writing.
    if (head === "requests" && method === "GET") {
      const styles = VENTURES.flatMap((v) => styleRequests(v).map((r) => ({ brand: v, ...r })));
      const carousels = VENTURES.flatMap((v) => listCarousels(v).filter((e) => e.hasDoc).map((e) => ({ brand: v, ...e, key: runKey(e.runDir) })))
        .map((e) => {
          try {
            const d = loadDoc(e.runDir);
            return d.brief && d.brief.status !== "done" ? { brand: e.brand, key: e.key, runDir: e.runDir, name: d.name, brief: d.brief } : null;
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      return ok({ styles, carousels });
    }
    if (head === "create" && method === "POST") {
      const args = await body();
      const job = createJob(args as never);
      return ok(jobView(job));
    }
    if (head === "jobs") {
      if (!a && method === "GET") {
        const dir = query.get("run") ? runDirFromKey(query.get("run")!) : undefined;
        return ok({ jobs: listJobs(dir ?? undefined).map(jobView) });
      }
      const job = a ? getJob(a) : undefined;
      if (!job) return bad(404, "No such job");
      if (!b && method === "GET") return ok(jobView(job));
      if (b === "stop" && method === "POST") return ok({ stopped: stopJob(job.id), job: jobView(job) });
      return bad(404, "Not found");
    }
    // ---- runs ----
    if (head === "runs") {
      if (a === "open" && method === "POST") {
        const dir = resolveRun(String((await body()).dir ?? ""));
        const doc = saveDoc(loadDoc(dir));
        // Live slides preview from their built page: build the ones that have none yet.
        if (doc.engine === "live") {
          const missing = doc.slides.filter((s) => !runFile(dir, `slides/${s.id}/index.html`)).map((s) => s.id);
          await buildLive(dir, missing).catch(() => undefined);
        }
        return ok(docView(dir));
      }
      const dir = a ? runDirFromKey(a) : null;
      if (!dir) return bad(404, "Unknown carousel (open its folder again)");
      if (!b) {
        if (method === "GET") return ok(docView(dir));
        if (method === "PATCH") {
          patchDoc(dir, await body());
          return ok(docView(dir));
        }
      }
      if (b === "file" && method === "GET") {
        const f = runFile(dir, parts.slice(3).join("/"));
        return f ? { status: 200, file: f } : bad(404, "Not found");
      }
      if (b === "reorder" && method === "POST") {
        const ids = (await body()).ids;
        if (!Array.isArray(ids)) return bad(400, "ids: every slide id in the new order");
        reorder(dir, ids.map(String));
        return ok(docView(dir));
      }
      if ((b === "undo" || b === "redo") && method === "POST") {
        const r = undo(dir, b === "redo");
        return ok({ ...docView(dir), undone: r.label });
      }
      if (b === "render" && method === "POST") {
        const ids = (await body()).ids;
        return ok(jobView(renderJob(dir, Array.isArray(ids) ? ids.map(String) : undefined)));
      }
      if (b === "export" && method === "POST") {
        return ok(exportCarousel(dir, Boolean((await body()).force)));
      }
      if (b === "slides" && c) {
        const id = decodeURIComponent(c);
        if (!d && method === "DELETE") {
          remove(dir, id);
          return ok(docView(dir));
        }
        if (d === "parts" && method === "GET") return ok(slideParts(dir, id));
        if (d === "part" && method === "POST") {
          const x = await body();
          const r = await applyPart(dir, id, String(x.key ?? ""), (x.value ?? null) as string | number | null, Boolean(x.everywhere));
          return ok({ ...r, ...docView(dir), parts: slideParts(dir, id) });
        }
        if (d === "media" && method === "POST") {
          const x = await body();
          const r = await setMedia(dir, id, typeof x.slot === "string" && x.slot ? x.slot : undefined, String(x.path ?? ""));
          return ok({ ...r, ...docView(dir), parts: slideParts(dir, id) });
        }
        if (d === "duplicate" && method === "POST") {
          const r = duplicate(dir, id);
          return ok({ newId: r.newId, ...docView(dir) });
        }
        if (d === "code") {
          if (method === "GET") return ok(getCode(dir, id));
          if (method === "PUT") {
            const r = await putCode(dir, id, String((await body()).text ?? ""));
            return ok({ ...r, ...docView(dir) });
          }
        }
        if (d === "preview.html" && method === "GET") return { status: 200, html: await staticSlideHtml(dir, id) };
      }
      return bad(404, "Not found");
    }
    return bad(404, "Not found");
  } catch (error) {
    if (error instanceof SyntaxError) return bad(400, "Bad JSON");
    const msg = error instanceof Error ? error.message : String(error);
    // Plain Errors are refusals with a message for the person (bad part, bad value); others are bugs.
    const known = error instanceof CarouselError || (error instanceof Error && error.constructor === Error);
    return bad(known ? 400 : 500, msg);
  }
}
