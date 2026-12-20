// DLT Cafe: render, export and keying tools an agent needs to finish a video through MCP alone.
// Kept apart from registry.ts so upstream merges stay clean; registry-dltcafe.ts appends them to
// DLTCAFE_TOOLS, and the registry map lets these replace the upstream tools of the same name
// (export_video, preview_frame, set_clip_chroma_key).
//
// The rendering is done by the app host (apps/web/src/services/agent/export-job-runner.ts) with
// the same engine export uses, so a preview frame is what the exported file will show.
import type { RegisteredTool } from "./registry";
import type { JSONSchema, ToolResult } from "./types";
import type { Action } from "@openreel/core/types/actions";
import { normalizeChromaKey, CHROMA_KEY_FIELDS } from "@openreel/core/video/chroma-key-cpu";

const str: JSONSchema = { type: "string" };
const num: JSONSchema = { type: "number" };
const bool: JSONSchema = { type: "boolean" };
const obj = (properties: Record<string, JSONSchema>, required: string[] = []): JSONSchema => ({ type: "object", properties, required, additionalProperties: false });
const ok = (summary: string, data?: unknown, image?: ToolResult["image"]): ToolResult => ({ ok: true, summary, data, ...(image ? { image } : {}) });
const fail = (message: string, code = "ERROR"): ToolResult => ({ ok: false, summary: message, error: { code, message } });
const genId = () => `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Reject fields the schema does not list, naming the valid ones. */
function unknownFields(args: Record<string, unknown>, schema: JSONSchema): ToolResult | null {
  const props = Object.keys((schema as { properties?: Record<string, unknown> }).properties ?? {});
  const extra = Object.keys(args).filter((k) => !props.includes(k));
  if (!extra.length) return null;
  return fail(`Unknown field${extra.length > 1 ? "s" : ""} ${extra.join(", ")}. Valid fields: ${props.join(", ")}`, "INVALID_PARAMS");
}

const OUTPUT_PATH: JSONSchema = {
  type: "string",
  description: "Where to save: a folder (ends in /) or a full file path, absolute or ~/…, inside your home folder. Default: ~/DLT-Cafe/01-group/03-design-creative/exports/<project>/<project> <date>.<ext> (or ~/Movies/Cafe Content/<project>/ when DLT-Cafe is absent). Never overwrites: adds ' 2', ' 3'…",
};

const EXPORT_SCHEMA = obj({
  format: { type: "string", enum: ["mp4", "webm", "mov"], description: "Container. Default mp4." },
  codec: { type: "string", enum: ["h264", "hevc", "prores", "vp9"], description: "Default h264 for mp4, vp9 for webm." },
  resolution: { type: "number", enum: [720, 1080, 1440, 2160], description: "Short side in pixels (1080 on a 9:16 project = 1080x1920). Default: the project size." },
  fps: num,
  bitrate: { type: "number", description: "kbps. Default 12000 at 1080p, scaled by pixel count." },
  quality: { type: "number", description: "1-100, default 85." },
  range: { type: "object", properties: { in: num, out: num }, additionalProperties: false, description: "Seconds on the timeline: {in, out}." },
  outputPath: OUTPUT_PATH,
  wait: { type: "boolean", description: "true (default): return when the file is written. false: return a jobId at once; poll get_export_status." },
});

function job(kind: string) {
  return async (args: Record<string, unknown>, host: Parameters<RegisteredTool["handler"]>[1]) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return host.runJob(kind as any, args);
  };
}

export const RENDER_TOOLS: RegisteredTool[] = [
  {
    name: "export_video",
    domain: "export",
    title: "Export video",
    description:
      "Render the project to a video file in a named folder and return {path, bytes, durationSec, width, height, fps, codec, jobId}. Options: format, codec, resolution, fps, bitrate, quality, range {in,out}, outputPath, wait. With wait:false it returns a jobId at once; poll get_export_status, stop with cancel_export. One export at a time. Expensive — requires confirmation.",
    inputSchema: EXPORT_SCHEMA,
    readOnly: false,
    destructive: false,
    expensive: true,
    handler: async (args, host) => {
      const bad = unknownFields(args, EXPORT_SCHEMA);
      if (bad) return bad;
      host.requireOpenProject();
      const r = await job("exportVideo")(args, host);
      if (!r.ok) return fail(r.error ?? "Export failed", "JOB_FAILED");
      const d = r.data as { path?: string; status?: string; jobId?: string };
      return ok(d?.path ? `Exported ${d.path}` : `Export started (${d?.jobId})`, r.data);
    },
  },
  {
    name: "get_export_status",
    domain: "export",
    title: "Export status",
    description: "Progress of an export_video job: {jobId, status running|done|failed|cancelled, phase, progress %, currentFrame, totalFrames, elapsedSec, result {path,…} when done, error}. jobId defaults to the running (or last) job.",
    inputSchema: obj({ jobId: str }),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const r = await job("exportStatus")(args, host);
      return r.ok ? ok(`Export ${(r.data as { status: string }).status}`, r.data) : fail(r.error ?? "No export", "NOT_FOUND");
    },
  },
  {
    name: "cancel_export",
    domain: "export",
    title: "Cancel export",
    description: "Stop the running export_video job. Nothing is written.",
    inputSchema: obj({}),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const r = await job("cancelExport")(args, host);
      return r.ok ? ok("Export cancelled", r.data) : fail(r.error ?? "No export is running", "NOT_FOUND");
    },
  },
  {
    name: "preview_frame",
    domain: "export",
    title: "Preview frame",
    description:
      "See the finished composite at a time: every track, text, shape, chroma key and background, rendered by the export engine (so it matches the exported file). Returns a PNG image. time in seconds; maxSize caps the long side (default 1080). For a multicam group pass {groupId, timeMs} instead.",
    inputSchema: obj({ time: num, maxSize: num, groupId: str, timeMs: num }),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownFields(args, obj({ time: num, maxSize: num, groupId: str, timeMs: num }));
      if (bad) return bad;
      if (typeof args.groupId === "string") {
        if (!host.multicam) return fail("Multicam tools are unavailable in this host", "UNSUPPORTED");
        const timeMs = typeof args.timeMs === "number" ? args.timeMs : -1;
        if (timeMs < 0) return fail("timeMs (non-negative) is required with groupId", "INVALID_PARAMS");
        const res = await host.multicam.previewFrame(args.groupId, timeMs);
        return res.ok ? ok("Rendered multicam preview frame", res.data) : fail(res.error ?? "Preview frame failed", "PREVIEW_FAILED");
      }
      if (typeof args.time !== "number" || args.time < 0) return fail("time (seconds, ≥ 0) is required", "INVALID_PARAMS");
      host.requireOpenProject();
      const r = await job("renderTimelineFrame")(args, host);
      if (!r.ok) return fail(r.error ?? "Could not render the frame", "PREVIEW_FAILED");
      const d = r.data as { dataUrl: string; width: number; height: number; time: number };
      return ok(`Frame at ${d.time}s (${d.width}x${d.height})`, { time: d.time, width: d.width, height: d.height }, { dataUrl: d.dataUrl, mimeType: "image/png" });
    },
  },
  {
    name: "preview_contact_sheet",
    domain: "export",
    title: "Preview contact sheet",
    description: "Render several times (up to 12, in seconds) into one labelled grid image, for checking a whole edit in one look.",
    inputSchema: obj({ times: { type: "array", items: num }, cell: { type: "number", description: "Long side of each frame, default 480." } }, ["times"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownFields(args, obj({ times: num, cell: num }));
      if (bad) return bad;
      host.requireOpenProject();
      const r = await job("contactSheet")(args, host);
      if (!r.ok) return fail(r.error ?? "Could not render", "PREVIEW_FAILED");
      const d = r.data as { dataUrl: string; width: number; height: number; times: number[] };
      return ok(`Contact sheet of ${d.times.length} frames`, { times: d.times, width: d.width, height: d.height }, { dataUrl: d.dataUrl, mimeType: "image/png" });
    },
  },
  {
    name: "export_frame",
    domain: "export",
    title: "Export frame",
    description: "Save the full-size composite at a time to an image file (png|jpg|webp, default png) and return its path. outputPath as export_video.",
    inputSchema: obj({ time: num, format: { type: "string", enum: ["png", "jpg", "webp"] }, outputPath: OUTPUT_PATH }, ["time"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownFields(args, obj({ time: num, format: str, outputPath: str }));
      if (bad) return bad;
      if (typeof args.time !== "number" || args.time < 0) return fail("time (seconds, ≥ 0) is required", "INVALID_PARAMS");
      host.requireOpenProject();
      const r = await job("renderTimelineFrame")({ ...args, maxSize: 0, save: true }, host);
      if (!r.ok) return fail(r.error ?? "Could not render the frame", "JOB_FAILED");
      const d = r.data as { path: string; width: number; height: number; time: number };
      return ok(`Saved ${d.path}`, { path: d.path, width: d.width, height: d.height, time: d.time });
    },
  },
  {
    name: "sample_key_color",
    domain: "speed",
    title: "Sample key colour",
    description: "Eyedropper: the colour of a clip's source frame at clip-relative time (seconds) and position x, y (0..1 of the frame, default 0.05, 0.05 = near the top-left corner), averaged over 5x5 pixels. Returns {r,g,b} (0..1) and hex, ready for set_clip_chroma_key keyColor.",
    inputSchema: obj({ clipId: str, time: num, x: num, y: num }, ["clipId"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownFields(args, obj({ clipId: str, time: num, x: num, y: num }));
      if (bad) return bad;
      host.requireOpenProject();
      const r = await job("sampleClipColor")(args, host);
      if (!r.ok) return fail(r.error ?? "Could not sample the clip", "JOB_FAILED");
      return ok(`Key colour ${(r.data as { hex: string }).hex}`, r.data);
    },
  },
  {
    name: "set_clip_chroma_key",
    domain: "speed",
    title: "Chroma key",
    description:
      `Key out a colour (green screen) on a video or image clip, in preview and export. chromaKey fields: ${CHROMA_KEY_FIELDS.join(", ")}. keyColor "#RRGGBB" or {r,g,b} 0..1 (sample it with sample_key_color). tolerance 0..1: distance from the key colour (in units of the key's saturation) that is fully removed — 0.4-0.6 suits most green screens. edgeSoftness 0..1: soft edge width each side. spillSuppression 0..1: removes green fringe from the subject. Fields you leave out keep the clip's current values. Returns the clip's key as stored.`,
    inputSchema: obj({ clipId: str, chromaKey: { type: "object", properties: { enabled: bool, keyColor: { description: '"#RRGGBB" or {r,g,b} 0..1' }, tolerance: num, edgeSoftness: num, spillSuppression: num }, additionalProperties: false } }, ["clipId", "chromaKey"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownFields(args, obj({ clipId: str, chromaKey: str }));
      if (bad) return bad;
      host.requireOpenProject();
      const clipId = typeof args.clipId === "string" ? args.clipId : "";
      const clip = host.getProject().timeline.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
      if (!clip) return fail(`Clip ${clipId} not found on the timeline (text and shape clips can't be keyed)`, "NOT_FOUND");
      const norm = normalizeChromaKey(args.chromaKey, clip.chromaKey);
      if (!norm.ok) return fail(norm.error, "INVALID_PARAMS");
      const action: Action = { type: "clip/setChromaKey", id: genId(), timestamp: Date.now(), params: { clipId, chromaKey: norm.value } };
      const res = await host.applyAction(action);
      if (!res.success) return fail(res.error?.message ?? "Could not set the chroma key", res.error?.code ?? "ACTION_FAILED");
      return ok(`Chroma key ${norm.value.enabled ? "on" : "off"} for ${clipId}`, { clipId, chromaKey: norm.value });
    },
  },
];
