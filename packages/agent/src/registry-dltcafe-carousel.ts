// DLT Cafe: carousel and brand tools. Kept apart from registry.ts so upstream merges stay
// clean; registry-dltcafe.ts appends them to DLTCAFE_TOOLS.
//
// The work happens in the carousel API (packages/mcp-bridge/src/carousel/api.ts), reached
// through host.carouselApi: the desktop app serves it in its main process, the browser via
// the paired openreel-mcp hub. Cafe Content's carousel studio uses the same API, so a
// change made here shows up there (and is undoable there) and the other way round.
import type { RegisteredTool } from "./registry";
import type { EditingHost } from "./host";
import type { JSONSchema, ToolResult } from "./types";
import { markClaudeSeen, normalizeReview, replyToNote, setNoteStatus, sortedNotes, summarize, type ReviewState } from "@openreel/review";

const str: JSONSchema = { type: "string" };
const num: JSONSchema = { type: "number" };
const bool: JSONSchema = { type: "boolean" };
const strList: JSONSchema = { type: "array", items: str };
const obj = (properties: Record<string, JSONSchema>, required: string[] = []): JSONSchema => ({ type: "object", properties, required, additionalProperties: true });
const ok = (summary: string, data?: unknown): ToolResult => ({ ok: true, summary, data });
const fail = (message: string, code = "ERROR"): ToolResult => ({ ok: false, summary: message, error: { code, message } });

type Api = NonNullable<EditingHost["carouselApi"]>;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const CAROUSEL: JSONSchema = { type: "string", description: "The carousel: its run folder path (absolute or ~/…) or the key list_carousels / create_carousel returned." };
const SLIDE: JSONSchema = { type: "string", description: "Slide id (live: the src name such as \"02-easing\"; static: \"s<index>\")." };

function apiOf(host: EditingHost): Api | null {
  return typeof host.carouselApi === "function" ? host.carouselApi.bind(host) : null;
}

/** Path -> opens the run (creating its carousel.openreel.json) and gives its key; a key passes through. */
async function keyOf(api: Api, ref: unknown): Promise<string> {
  const s = String(ref ?? "").trim();
  if (!s) throw new Error("carousel: give the run folder path or its key");
  if (s.startsWith("/") || s.startsWith("~")) return ((await api("POST", "runs/open", { dir: s })) as Json).key as string;
  return s;
}

const enc = encodeURIComponent;

async function waitJob(api: Api, job: Json, maxMs: number): Promise<Json> {
  const end = Date.now() + maxMs;
  let j = job;
  while (j.status === "running" && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 1500));
    j = (await api("GET", `jobs/${j.id}`)) as Json;
  }
  return j;
}

/** Every tool: refuses cleanly without the carousel API, turns API errors into results. */
function tool(def: Omit<RegisteredTool, "handler"> & { run: (args: Json, api: Api, host: EditingHost) => Promise<ToolResult> }): RegisteredTool {
  const { run, ...rest } = def;
  return {
    ...rest,
    handler: async (args, host) => {
      const api = apiOf(host);
      if (!api) return fail("Carousels aren't available in this host (open Cafe Content, or pair the browser tab in Settings > MCP)", "UNSUPPORTED");
      try {
        return await run(args as Json, api, host);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

const slideLine = (s: Json, i: number): string => `${i + 1}. ${s.id}${s.source ? "" : " (not rendered)"}${s.stale ? " (changed since render)" : ""}`;

async function saveReview(api: Api, key: string, review: ReviewState): Promise<void> {
  await api("PATCH", `runs/${key}`, { review });
}

export const CAROUSEL_TOOLS: RegisteredTool[] = [
  tool({
    name: "list_brands",
    domain: "read",
    title: "List brands",
    description:
      "The six ventures' brands (dltcafe = DLT Cafe, goalgen, coagent-labs, fde, introduck, prenima) from their reference/brand folders: name, whether the brand doc is filled in, colours (from sheet/brand-sheet.json or the doc's Colours section; never invent colours), handle, file counts, inspiration boards and carousel count.",
    inputSchema: obj({}),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (_a, api) => {
      const r = (await api("GET", "brands")) as Json;
      return ok(`${r.brands.length} brands`, r);
    },
  }),
  tool({
    name: "get_brand",
    domain: "read",
    title: "Get brand",
    description:
      "One brand in full: brand-doc.md text, colours, handle, files (logos, fonts, characters, photos: paths relative to its brand folder `dir`), inspiration boards and their images, the live house theme made from its colours (with contrast warnings), its carousels, and style requests waiting for you (\"Build style from this\" on a board: build it with the carousel-studio skill into <workspace>/styles/, add it to styles/index.json, then update_brand_style_request).",
    inputSchema: obj({ brand: str }, ["brand"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const b = (await api("GET", `brands/${enc(String(a.brand ?? ""))}`)) as Json;
      return ok(`${b.name}: ${b.docFilled ? "brand doc filled in" : "brand doc not filled in yet"}, colours from ${b.colorSource}`, b);
    },
  }),
  tool({
    name: "update_brand_style_request",
    domain: "project",
    title: "Update brand style request",
    description: "Move a \"Build style from this\" request along: status (in-progress | done | cancelled), styleId of the style you built, and a short note the brand page shows.",
    inputSchema: obj({ brand: str, board: str, status: { type: "string", enum: ["in-progress", "done", "cancelled"] }, styleId: str, note: str }, ["brand", "board"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const r = (await api("PATCH", `brands/${enc(String(a.brand))}/style-request`, { board: a.board ?? "", ...(a.status ? { status: a.status } : {}), ...(a.styleId ? { styleId: a.styleId } : {}), ...(a.note ? { note: a.note } : {}) })) as Json;
      return ok(`Style request for "${a.board}" is ${r.status}`, r);
    },
  }),
  tool({
    name: "list_carousel_styles",
    domain: "read",
    title: "List carousel styles",
    description:
      "Carousel styles: the 7 static carousel-studio styles (midnight, archival, celestial, chalk, sunfaded, skyblue, surf: look, best for, whether they need photos), the live house themes (id live:<theme>, moving HyperFrames slides), and with a brand: its live theme (live:<brand>) and its own styles. A brand with colours recolours the static styles (never redesigns them).",
    inputSchema: obj({ brand: str }),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const r = (await api("GET", `styles${a.brand ? `?brand=${enc(String(a.brand))}` : ""}`)) as Json;
      if (!r.ok) return fail(r.error ?? "carousel-studio not found", "NOT_FOUND");
      return ok(`${r.styles.length} carousel styles`, r);
    },
  }),
  tool({
    name: "list_carousels",
    domain: "read",
    title: "List carousels",
    description: "Carousels in the ventures' active/carousels folders (or one brand's): name, engine (live | static), run folder and key. Also list_carousel_requests for work waiting for you.",
    inputSchema: obj({ brand: str }),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const r = (await api("GET", `carousels${a.brand ? `?brand=${enc(String(a.brand))}` : ""}`)) as Json;
      return ok(`${r.carousels.length} carousel(s)`, r);
    },
  }),
  tool({
    name: "list_carousel_requests",
    domain: "read",
    title: "List carousel requests",
    description:
      "Work waiting for you from Cafe Content: carousels made from a brief whose slides need writing (brief.status waiting: write each slide's text with update_carousel_slide following the carousel-studio skill, render, then update_carousel brief.status done), and brand style requests from inspiration boards.",
    inputSchema: obj({}),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (_a, api) => {
      const r = (await api("GET", "requests")) as Json;
      return ok(`${r.carousels.length} carousel brief(s), ${r.styles.filter((s: Json) => s.status === "waiting").length} style request(s) waiting`, r);
    },
  }),
  tool({
    name: "create_carousel",
    domain: "project",
    title: "Create a carousel",
    description:
      "Make a new carousel with carousel-studio and open it in Cafe Content: brand (venture id, optional), style (from list_carousel_styles: a static style id, or live:<theme> / live:<brand> for moving slides), topic (the brief), title, slides (2-20, default 6), aspect (4:5 default, 1:1, 9:16), media (absolute paths of images/videos to build it around), render (render now; otherwise render after writing). The run lands in the brand's active/carousels folder. Then write the slides (get_carousel shows each slide's fields) and render.",
    inputSchema: obj({ brand: str, style: str, topic: str, title: str, slides: num, aspect: { type: "string", enum: ["4:5", "1:1", "9:16"] }, media: strList, render: bool, open: bool }, ["style", "topic"]),
    readOnly: false,
    destructive: false,
    expensive: true,
    run: async (a, api, host) => {
      const job = (await api("POST", "create", { brand: a.brand, style: a.style, topic: a.topic, title: a.title, slides: a.slides, aspect: a.aspect, media: a.media, render: a.render })) as Json;
      const done = await waitJob(api, job, 25 * 60_000);
      if (done.status !== "done") return fail(done.error ?? `Create ${done.status}: ${done.log?.slice(-3).join(" / ")}`, "FAILED");
      const doc = done.result.doc as Json;
      if (a.open !== false && typeof host.openCarousel === "function") await host.openCarousel(done.result.runDir as string).catch(() => undefined);
      const key = ((await api("POST", "runs/open", { dir: done.result.runDir })) as Json).key;
      return ok(`Carousel "${doc.name}" made with ${doc.slides.length} slides (${doc.engine}) in ${done.result.runDir}`, { key, runDir: done.result.runDir, doc });
    },
  }),
  tool({
    name: "get_carousel",
    domain: "read",
    title: "Get carousel",
    description:
      "A carousel in full: the document (slides in order, brand, style, caption, brief), every slide's editable fields (key, label, type, value, scope; live slides: data-edit marks, loop length, theme colours; static: plan.json fields and brand colour roles), the brand palette colour fields accept, warnings, undo history and open review notes per slide.",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE }, ["carousel"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const v = (await api("GET", `runs/${key}`)) as Json;
      const ids: string[] = (v.doc.slides as Json[]).map((s) => s.id as string).filter((id) => !a.slide || id === a.slide);
      const fields: Record<string, unknown> = {};
      for (const id of ids) {
        const p = (await api("GET", `runs/${key}/slides/${enc(id)}/parts`)) as Json;
        fields[id] = { parts: (p.parts as Json[]).map(({ key: k, label, type, value, scope, readOnly, options }) => ({ key: k, label, type, value, scope, ...(readOnly ? { readOnly } : {}), ...(options && type !== "color" ? { options } : {}) })), warnings: p.warnings };
        if (!fields.palette) fields.palette = p.palette;
      }
      const review = normalizeReview(v.doc.review ?? {});
      const s = summarize(review);
      return ok(`${v.doc.name}: ${v.doc.slides.length} slides\n${(v.doc.slides as Json[]).map(slideLine).join("\n")}\n${s.open} open note(s)`, { key, ...v, fields, notes: { ...s, open: sortedNotes(review.notes).filter((n) => n.status === "open") } });
    },
  }),
  tool({
    name: "open_carousel",
    domain: "project",
    title: "Open carousel",
    description: "Open a carousel in Cafe Content's carousel studio (run folder path or key), so the person sees it.",
    inputSchema: obj({ carousel: CAROUSEL }, ["carousel"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api, host) => {
      const key = await keyOf(api, a.carousel);
      const v = (await api("GET", `runs/${key}`)) as Json;
      if (typeof host.openCarousel !== "function") return fail("This host can't show carousels", "UNSUPPORTED");
      await host.openCarousel(v.doc.runDir as string);
      return ok(`Opened "${v.doc.name}"`, { key });
    },
  }),
  tool({
    name: "update_carousel_slide",
    domain: "project",
    title: "Update carousel slide",
    description:
      "Change a slide's fields (keys from get_carousel): headline, accent word, body, numbers/chart data (JSON), handle, CTA, loop length (duration: 4, 6 or 8), timing parameters, colours (key color:<role>, value one of the brand palette's hex values only), media paths. Give `changes` [{key, value}] or one key + value. everywhere: apply to every slide that has the field (Replace everywhere). Each change is one undoable step; changed slides are marked for re-render (render_carousel_slide).",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE, key: str, value: {}, changes: { type: "array", items: obj({ key: str, value: {} }, ["key"]) }, everywhere: bool }, ["carousel", "slide"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const changes: Json[] = Array.isArray(a.changes) ? a.changes : a.key ? [{ key: a.key, value: a.value }] : [];
      if (!changes.length) return fail("Give key + value, or changes [{key, value}]", "INVALID_PARAMS");
      const warnings: string[] = [];
      const stale = new Set<string>();
      for (const c of changes) {
        const r = (await api("POST", `runs/${key}/slides/${enc(String(a.slide))}/part`, { key: c.key, value: c.value ?? null, everywhere: Boolean(a.everywhere) })) as Json;
        for (const id of r.stale ?? []) stale.add(id);
        warnings.push(...(r.warnings ?? []));
      }
      return ok(`${changes.length} change(s) on ${a.everywhere ? "every slide" : a.slide}; to re-render: ${[...stale].join(", ") || "none"}`, { stale: [...stale], warnings });
    },
  }),
  tool({
    name: "set_carousel_slide_media",
    domain: "media",
    title: "Put media on a carousel slide",
    description:
      "Put an image or video (absolute path inside an approved folder) into a slide's slot: static styles: bg_file (background, default), subject_file (cut-out subject), flora (front layer), logo; live slides: an image/video data-edit slot (slot = its key; default the first that fits). Videos on live slides are cut to the slide's loop length (whole bars). Undoable; the slide is marked for re-render.",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE, path: str, slot: str }, ["carousel", "slide", "path"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const r = (await api("POST", `runs/${key}/slides/${enc(String(a.slide))}/media`, { path: a.path, slot: a.slot })) as Json;
      return ok(`Placed in ${r.slot} on ${a.slide}${r.trim ? ` (cut to ${r.trim.duration} s)` : ""}`, { slot: r.slot, file: r.file, trim: r.trim, stale: r.stale });
    },
  }),
  tool({
    name: "arrange_carousel_slides",
    domain: "project",
    title: "Arrange carousel slides",
    description: "Reorder (order: every slide id in the new order), duplicate (slide) or undo / redo the last change (as the person's Undo button). Deleting is delete_carousel_slide.",
    inputSchema: obj({ carousel: CAROUSEL, action: { type: "string", enum: ["reorder", "duplicate", "undo", "redo"] }, order: strList, slide: SLIDE }, ["carousel", "action"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      if (a.action === "reorder") {
        const v = (await api("POST", `runs/${key}/reorder`, { ids: a.order })) as Json;
        return ok(`New order: ${(v.doc.slides as Json[]).map((s) => s.id).join(", ")}`);
      }
      if (a.action === "duplicate") {
        const v = (await api("POST", `runs/${key}/slides/${enc(String(a.slide))}/duplicate`)) as Json;
        return ok(`Copied ${a.slide} as ${v.newId}`, { newId: v.newId });
      }
      const v = (await api("POST", `runs/${key}/${a.action === "redo" ? "redo" : "undo"}`)) as Json;
      return ok(v.undone ? `${a.action === "redo" ? "Redid" : "Undid"}: ${v.undone}` : `Nothing to ${a.action}`, { history: v.history });
    },
  }),
  tool({
    name: "delete_carousel_slide",
    domain: "project",
    title: "Delete carousel slide",
    description: "Remove a slide from the carousel (its source stays on disk; undo with arrange_carousel_slides action undo).",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE }, ["carousel", "slide"]),
    readOnly: false,
    destructive: true,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const v = (await api("DELETE", `runs/${key}/slides/${enc(String(a.slide))}`)) as Json;
      return ok(`Deleted ${a.slide}; ${v.doc.slides.length} slides left`);
    },
  }),
  tool({
    name: "get_carousel_slide_code",
    domain: "read",
    title: "Get carousel slide code",
    description: "The slide's code: a live slide's HyperFrames HTML (src/<id>.html; parts carry data-edit attributes, see the carousel-studio skill), or a static style's template for this run (shared by every slide).",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE }, ["carousel", "slide"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const c = (await api("GET", `runs/${key}/slides/${enc(String(a.slide))}/code`)) as Json;
      return ok(`${c.path} (${c.text.length} chars)`, c);
    },
  }),
  tool({
    name: "set_carousel_slide_code",
    domain: "project",
    title: "Set carousel slide code",
    description: "Replace the slide's code (see get_carousel_slide_code). One undoable step; live slides are rebuilt for the preview, then need a render.",
    inputSchema: obj({ carousel: CAROUSEL, slide: SLIDE, text: str }, ["carousel", "slide", "text"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const r = (await api("PUT", `runs/${key}/slides/${enc(String(a.slide))}/code`, { text: a.text })) as Json;
      return ok(`Saved; to re-render: ${(r.stale ?? []).join(", ")}`, { stale: r.stale, warnings: r.warnings });
    },
  }),
  tool({
    name: "update_carousel",
    domain: "project",
    title: "Update carousel",
    description: "Carousel-level fields: name, caption, hashtags (list, no #), aspect, brand, brief ({topic, status: waiting | in-progress | done, note}: set status done once you have written the slides).",
    inputSchema: obj({ carousel: CAROUSEL, name: str, caption: str, hashtags: strList, aspect: str, brand: str, brief: obj({ topic: str, status: str, note: str }) }, ["carousel"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const patch: Json = {};
      for (const k of ["name", "caption", "hashtags", "aspect", "brand"]) if (a[k] !== undefined) patch[k] = a[k];
      if (a.brief) {
        const cur = ((await api("GET", `runs/${key}`)) as Json).doc.brief ?? {};
        patch.brief = { ...cur, ...a.brief };
      }
      const v = (await api("PATCH", `runs/${key}`, patch)) as Json;
      return ok(`Updated "${v.doc.name}"`, { doc: v.doc });
    },
  }),
  tool({
    name: "render_carousel_slide",
    domain: "project",
    title: "Render carousel slides",
    description: "Render slides (slides: ids; default: the ones changed since their last render, or all if none changed): live slides to MP4 loops (HyperFrames), static slides to PNG. Only the named slides re-render. Waits until done.",
    inputSchema: obj({ carousel: CAROUSEL, slides: strList }, ["carousel"]),
    readOnly: false,
    destructive: false,
    expensive: true,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      let ids: string[] | undefined = Array.isArray(a.slides) && a.slides.length ? a.slides : undefined;
      if (!ids) {
        const v = (await api("GET", `runs/${key}`)) as Json;
        const changed = (v.doc.slides as Json[]).filter((s) => s.stale || !s.source).map((s) => s.id as string);
        ids = changed.length ? changed : undefined;
      }
      const job = await waitJob(api, (await api("POST", `runs/${key}/render`, ids ? { ids } : {})) as Json, 28 * 60_000);
      if (job.status !== "done") return fail(job.error ?? `Render ${job.status}: ${job.log?.slice(-3).join(" / ")}`, "FAILED");
      return ok(`Rendered ${(job.slideIds ?? []).join(", ")}`, { rendered: job.slideIds });
    },
  }),
  tool({
    name: "list_carousel_notes",
    domain: "project", // marks the notes as read by Claude
    title: "List carousel notes",
    description: "The person's review notes on a carousel, per slide (clipId = slide id), with replies and the approval state. Marks them as read by Claude. Answer with reply_carousel_note after changing the slides.",
    inputSchema: obj({ carousel: CAROUSEL, status: { type: "string", enum: ["open", "done", "all"] } }, ["carousel"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const v = (await api("GET", `runs/${key}`)) as Json;
      const review = normalizeReview(v.doc.review ?? {});
      await saveReview(api, key, markClaudeSeen(review));
      const want = a.status ?? "open";
      const order = new Map((v.doc.slides as Json[]).map((s, i) => [s.id, i + 1]));
      const notes = sortedNotes(review.notes)
        .filter((n) => want === "all" || n.status === want)
        .map((n) => ({ ...n, slide: n.clipId, slideNumber: n.clipId ? order.get(n.clipId) : undefined }));
      return ok(`${notes.length} ${want === "all" ? "" : `${want} `}note(s); approval ${review.approval.status}`, { notes, summary: summarize(review), approval: review.approval });
    },
  }),
  tool({
    name: "reply_carousel_note",
    domain: "project",
    title: "Reply to a carousel note",
    description: "Answer a note (say what you changed, or ask); resolve: also mark it done.",
    inputSchema: obj({ carousel: CAROUSEL, noteId: str, text: str, resolve: bool }, ["carousel", "noteId", "text"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const review = normalizeReview(((await api("GET", `runs/${key}`)) as Json).doc.review ?? {});
      const next = replyToNote(review, String(a.noteId), { text: String(a.text ?? ""), author: "claude", ...(a.resolve ? { status: "done" as const } : {}) }).state;
      await saveReview(api, key, next);
      return ok(`Replied${a.resolve ? " and resolved" : ""}`);
    },
  }),
  tool({
    name: "resolve_carousel_note",
    domain: "project",
    title: "Resolve a carousel note",
    description: "Mark a carousel note done (or open again with reopen: true).",
    inputSchema: obj({ carousel: CAROUSEL, noteId: str, reopen: bool }, ["carousel", "noteId"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const review = normalizeReview(((await api("GET", `runs/${key}`)) as Json).doc.review ?? {});
      await saveReview(api, key, setNoteStatus(review, String(a.noteId), a.reopen ? "open" : "done"));
      return ok(a.reopen ? "Reopened" : "Resolved");
    },
  }),
  tool({
    name: "export_carousel",
    domain: "project",
    title: "Export carousel",
    description: "Write the post: numbered files in slide order (01.mp4, 02.png…) and caption.txt (caption + hashtags) into the brand's active/carousels/<carousel>/export/ (or <run>/export/ without a brand). Refuses while slides have no render unless force.",
    inputSchema: obj({ carousel: CAROUSEL, force: bool }, ["carousel"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    run: async (a, api) => {
      const key = await keyOf(api, a.carousel);
      const r = (await api("POST", `runs/${key}/export`, { force: Boolean(a.force) })) as Json;
      return ok(`Exported ${r.files.length} files to ${r.dir}${r.warnings.length ? ` (${r.warnings.join(" ")})` : ""}`, r);
    },
  }),
];

/** Long tools (create and render wait for the engine). */
export const CAROUSEL_LONG_TOOLS = ["create_carousel", "render_carousel_slide"] as const;
