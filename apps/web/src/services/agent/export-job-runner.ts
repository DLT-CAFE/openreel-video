import type { JobKind, JobResult, JobRunner } from "@openreel/agent";
import type {
  VideoExportSettings,
  AudioExportSettings,
  ExportProgress,
  ExportResult,
} from "@openreel/core/export/types";
import type { Project } from "@openreel/core/types/project";
import { getExportEngine, setEncoderBackendFactory, WebCodecsBackend } from "@openreel/core";
import { useProjectStore } from "../../stores/project-store";
import { NativeFFmpegBackend } from "../native-ffmpeg-backend";
import { renderMotionCompositionFrameToDataUrl } from "../../motion/export-motion-frame";
import { keyColorToHex } from "@openreel/core";

const VIDEO_FORMATS = new Set<VideoExportSettings["format"]>(["mp4", "webm", "mov"]);
const AUDIO_FORMATS = new Set<AudioExportSettings["format"]>(["mp3", "wav", "aac", "flac", "ogg"]);

const VIDEO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
const AUDIO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
};

/** Export options an agent can pass (export_video). All optional. */
interface VideoExportOptions {
  format?: string;
  codec?: string;
  resolution?: number;
  fps?: number;
  bitrate?: number;
  quality?: number;
  range?: { in?: number; out?: number };
}

const CODECS: Record<string, { format: VideoExportSettings["format"]; codec: VideoExportSettings["codec"] }> = {
  h264: { format: "mp4", codec: "h264" },
  hevc: { format: "mp4", codec: "h265" },
  h265: { format: "mp4", codec: "h265" },
  prores: { format: "mov", codec: "prores" },
  vp9: { format: "webm", codec: "vp9" },
};

function videoSettings(opts: VideoExportOptions, project: Project): Partial<VideoExportSettings> {
  const format = (opts.format ?? "mp4").toLowerCase();
  const fmt = (VIDEO_FORMATS.has(format as VideoExportSettings["format"]) ? format : "mp4") as VideoExportSettings["format"];
  const picked = opts.codec ? CODECS[opts.codec.toLowerCase()] : undefined;
  const codec = picked?.codec ?? (fmt === "webm" ? "vp9" : fmt === "mov" ? "h265" : "h264");
  let width = project.settings.width;
  let height = project.settings.height;
  if (opts.resolution && opts.resolution > 0) {
    // resolution = the short side (720 / 1080 / 2160), aspect kept, even sizes.
    const k = opts.resolution / Math.min(width, height);
    width = Math.round((width * k) / 2) * 2;
    height = Math.round((height * k) / 2) * 2;
  }
  const out: Partial<VideoExportSettings> = {
    format: picked?.format ?? fmt,
    codec,
    width,
    height,
    frameRate: opts.fps && opts.fps > 0 ? opts.fps : project.settings.frameRate,
    bitrate: opts.bitrate && opts.bitrate > 0 ? opts.bitrate : Math.round(12000 * Math.max(1, (width * height) / (1080 * 1920))),
    bitrateMode: "vbr",
    quality: opts.quality && opts.quality > 0 ? Math.min(100, opts.quality) : 85,
    keyframeInterval: 2,
  };
  if (opts.range && (opts.range.in !== undefined || opts.range.out !== undefined)) {
    out.range = { startTime: opts.range.in ?? 0, endTime: opts.range.out ?? project.timeline.duration };
  }
  return out;
}

function audioSettings(format: string): Partial<AudioExportSettings> {
  const fmt = (AUDIO_FORMATS.has(format as AudioExportSettings["format"])
    ? format
    : "wav") as AudioExportSettings["format"];
  return { format: fmt, sampleRate: 48000, bitDepth: 16, bitrate: 192000, channels: 2 };
}

async function drainExport(
  gen: AsyncGenerator<ExportProgress, ExportResult>,
): Promise<ExportResult> {
  let step = await gen.next();
  while (!step.done) {
    step = await gen.next();
  }
  return step.value;
}

function toUint8(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    const view = data as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  throw new Error("Unsupported chunk type written to export stream");
}

interface MemoryWritable {
  readonly writable: FileSystemWritableFileStream;
  getBlob(type: string): Blob;
}

function createMemoryWritable(): MemoryWritable {
  const parts: Array<{ pos: number; data: Uint8Array }> = [];
  let position = 0;
  let size = 0;

  const writeChunk = (u8: Uint8Array): void => {
    parts.push({ pos: position, data: u8 });
    position += u8.byteLength;
    if (position > size) size = position;
  };

  const sink = {
    async seek(pos: number): Promise<void> {
      position = pos;
    },
    async truncate(next: number): Promise<void> {
      size = next;
    },
    async close(): Promise<void> {},
    async abort(): Promise<void> {},
    async write(chunk: unknown): Promise<void> {
      if (chunk && typeof chunk === "object" && "type" in chunk) {
        const cmd = chunk as { type: string; data?: unknown; position?: number; size?: number };
        if (cmd.type === "seek") {
          if (typeof cmd.position === "number") position = cmd.position;
          return;
        }
        if (cmd.type === "truncate") {
          if (typeof cmd.size === "number") size = cmd.size;
          return;
        }
        if (cmd.type === "write") {
          if (typeof cmd.position === "number") position = cmd.position;
          writeChunk(toUint8(cmd.data));
          return;
        }
      }
      writeChunk(toUint8(chunk));
    },
  };

  return {
    writable: sink as unknown as FileSystemWritableFileStream,
    getBlob(type: string): Blob {
      const buffer = new Uint8Array(size);
      for (const part of parts) buffer.set(part.data, part.pos);
      return new Blob([buffer], { type });
    },
  };
}

function nativeBackendFactory() {
  return new NativeFFmpegBackend(
    () => (window as { __openreelExportPath?: string }).__openreelExportPath ?? "",
  );
}

async function exportDestination(projectName: string | undefined, ext: string, outputPath?: string, suffix?: string): Promise<string> {
  const dlt = window.openreel?.dltcafe;
  if (dlt?.exportPath) return dlt.exportPath({ outputPath, projectName: projectName || "Untitled", ext, suffix });
  if (outputPath) throw new Error("outputPath needs the Cafe Content desktop app");
  const bridge = window.openreel?.fs;
  if (!bridge) throw new Error("Local export storage is unavailable");
  return bridge.tempFilePath(ext);
}

async function writeBlob(path: string, blob: Blob): Promise<void> {
  const bridge = window.openreel?.fs;
  if (!bridge) throw new Error("Local export storage is unavailable");
  const handleId = await bridge.openWrite(path);
  const reader = blob.stream().getReader();
  let position = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await bridge.writeChunk(handleId, value, position);
      position += value.byteLength;
    }
    await bridge.closeWrite(handleId);
  } catch (error) {
    await bridge.abortWrite(handleId).catch(() => {});
    throw error;
  }
}

async function saveExportLocally(
  blob: Blob,
  projectName: string | undefined,
  ext: string,
  contentType: string,
  outputPath?: string,
  extra: Record<string, unknown> = {},
): Promise<JobResult> {
  const path = await exportDestination(projectName, ext, outputPath);
  await writeBlob(path, blob);
  return {
    ok: true,
    data: {
      path,
      filename: path.split("/").pop(),
      bytes: blob.size,
      format: ext,
      contentType,
      storage: "local",
      ...extra,
    },
  };
}

// ---- Export jobs (export_video wait:false, get_export_status, cancel_export) ----------------
interface ExportJob {
  id: string;
  status: "running" | "done" | "failed" | "cancelled";
  phase: string;
  progress: number;
  currentFrame: number;
  totalFrames: number;
  startedAt: number;
  result?: unknown;
  error?: string;
}
const jobs = new Map<string, ExportJob>();
let runningJob: ExportJob | null = null;

function jobView(j: ExportJob) {
  return { jobId: j.id, status: j.status, phase: j.phase, progress: Math.round(j.progress * 1000) / 10, currentFrame: j.currentFrame, totalFrames: j.totalFrames, elapsedSec: Math.round((Date.now() - j.startedAt) / 100) / 10, ...(j.result ? { result: j.result } : {}), ...(j.error ? { error: j.error } : {}) };
}

async function drainWithProgress(gen: AsyncGenerator<ExportProgress, ExportResult>, job: ExportJob): Promise<ExportResult> {
  let step = await gen.next();
  while (!step.done) {
    const p = step.value;
    job.phase = p.phase;
    job.progress = p.progress > 1 ? p.progress / 100 : p.progress;
    job.currentFrame = p.currentFrame;
    job.totalFrames = p.totalFrames;
    step = await gen.next();
  }
  return step.value;
}

async function runVideoExport(params: Record<string, unknown>, job: ExportJob): Promise<JobResult> {
  const project = useProjectStore.getState().project;
  const engine = getExportEngine();
  const opts: VideoExportOptions = {
    format: typeof params.format === "string" ? params.format : undefined,
    codec: typeof params.codec === "string" ? params.codec : undefined,
    resolution: typeof params.resolution === "number" ? params.resolution : undefined,
    fps: typeof params.fps === "number" ? params.fps : undefined,
    bitrate: typeof params.bitrate === "number" ? params.bitrate : undefined,
    quality: typeof params.quality === "number" ? params.quality : undefined,
    range: params.range && typeof params.range === "object" ? (params.range as { in?: number; out?: number }) : undefined,
  };
  const settings = videoSettings(opts, project);
  const ext = settings.format ?? "mp4";
  const videoCodec = settings.codec === "h265" ? "hevc" : settings.codec === "vp9" ? "vp9" : "avc";
  setEncoderBackendFactory((mediabunny) =>
    mediabunny && settings.codec !== "prores"
      ? new WebCodecsBackend(mediabunny, { hardwareAcceleration: "prefer-hardware", videoCodecs: [videoCodec], clampResolution: false })
      : nativeBackendFactory(),
  );
  const sink = createMemoryWritable();
  let result: ExportResult;
  try {
    result = await drainWithProgress(engine.exportVideo(project, settings, sink.writable), job);
  } finally {
    setEncoderBackendFactory(() => nativeBackendFactory());
  }
  if (!result.success) return { ok: false, error: result.error?.message ?? "Video export failed" };
  const contentType = VIDEO_MIME[ext];
  const blob = result.blob ?? sink.getBlob(contentType);
  if (blob.size === 0) return { ok: false, error: "Video export produced no data" };
  const range = settings.range;
  const durationSec = Math.round(((range ? range.endTime - range.startTime : project.timeline.duration) || 0) * 1000) / 1000;
  return saveExportLocally(blob, project.name, ext, blob.type || contentType, typeof params.outputPath === "string" ? params.outputPath : undefined, {
    durationSec,
    width: settings.width,
    height: settings.height,
    fps: settings.frameRate,
    codec: settings.codec,
  });
}

/** Render one composited frame (what export would write at that time) to a PNG data URL. */
async function renderTimelineFrame(time: number, maxSize?: number): Promise<{ dataUrl: string; width: number; height: number; blob: Blob }> {
  const project = useProjectStore.getState().project;
  const engine = getExportEngine();
  let width = project.settings.width;
  let height = project.settings.height;
  if (maxSize && maxSize > 0 && Math.max(width, height) > maxSize) {
    const k = maxSize / Math.max(width, height);
    width = Math.round(width * k);
    height = Math.round(height * k);
  }
  const res = await engine.exportFrame(project, time, { format: "png", quality: 100, width, height });
  if (!res.success || !res.blob) throw new Error(res.error?.message ?? `Could not render the frame at ${time}s`);
  const dataUrl = await blobToDataUrl(res.blob);
  return { dataUrl, width, height, blob: res.blob };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function contactSheet(times: number[], cell = 480): Promise<{ dataUrl: string; width: number; height: number }> {
  const project = useProjectStore.getState().project;
  const aspect = project.settings.width / project.settings.height;
  const cw = aspect >= 1 ? cell : Math.round(cell * aspect);
  const ch = aspect >= 1 ? Math.round(cell / aspect) : cell;
  const cols = Math.min(times.length, 4);
  const rows = Math.ceil(times.length / cols);
  const label = 28;
  const canvas = new OffscreenCanvas(cols * cw, rows * (ch + label));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < times.length; i++) {
    const f = await renderTimelineFrame(times[i], Math.max(cw, ch));
    const bmp = await createImageBitmap(f.blob);
    const x = (i % cols) * cw;
    const y = Math.floor(i / cols) * (ch + label);
    ctx.drawImage(bmp, x, y + label, cw, ch);
    bmp.close();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 18px system-ui, sans-serif";
    ctx.fillText(`${times[i].toFixed(2)}s`, x + 8, y + 20);
  }
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return { dataUrl: await blobToDataUrl(blob), width: canvas.width, height: canvas.height };
}

/** The colour of a clip's source frame at clip-local time, at (x, y) in 0..1 of the source frame. */
async function sampleClipColor(clipId: string, time: number, x: number, y: number): Promise<{ r: number; g: number; b: number; hex: string }> {
  const project = useProjectStore.getState().project;
  const clip = project.timeline.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  if (!clip) throw new Error(`Clip ${clipId} not found on the timeline`);
  const media = project.mediaLibrary.items.find((m) => m.id === clip.mediaId);
  if (!media?.blob) throw new Error("The clip's media is not loaded (relink it first)");
  const url = URL.createObjectURL(media.blob);
  try {
    let source: CanvasImageSource;
    let w: number, h: number;
    if (media.type === "image") {
      const bmp = await createImageBitmap(media.blob);
      source = bmp;
      w = bmp.width;
      h = bmp.height;
    } else {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      video.src = url;
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("Could not decode the clip's video"));
      });
      const t = Math.max(0, Math.min((video.duration || 0) - 0.01, clip.inPoint + time));
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = t;
      });
      source = video;
      w = video.videoWidth;
      h = video.videoHeight;
    }
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No 2D canvas");
    ctx.drawImage(source, 0, 0, w, h);
    // Average a 5x5 patch so compression noise doesn't decide the key colour.
    const px = Math.max(2, Math.min(w - 3, Math.round(x * w)));
    const py = Math.max(2, Math.min(h - 3, Math.round(y * h)));
    const d = ctx.getImageData(px - 2, py - 2, 5, 5).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
    }
    const n = d.length / 4;
    const c = { r: r / n / 255, g: g / n / 255, b: b / n / 255 };
    return { r: Math.round(c.r * 1000) / 1000, g: Math.round(c.g * 1000) / 1000, b: Math.round(c.b * 1000) / 1000, hex: keyColorToHex(c) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createExportJobRunner(): JobRunner {
  return async (kind: JobKind, params: Record<string, unknown>): Promise<JobResult> => {
    try {
      const project = useProjectStore.getState().project;
      const engine = getExportEngine();

      if (kind === "exportVideo") {
        if (runningJob?.status === "running") {
          return { ok: false, error: `An export is already running (job ${runningJob.id}). Check it with get_export_status or stop it with cancel_export.` };
        }
        const job: ExportJob = { id: `export-${Date.now().toString(36)}`, status: "running", phase: "preparing", progress: 0, currentFrame: 0, totalFrames: 0, startedAt: Date.now() };
        jobs.set(job.id, job);
        runningJob = job;
        const done = runVideoExport(params, job)
          .then((r) => {
            if (job.status === "cancelled") return { ok: false, error: "Export cancelled" } as JobResult;
            job.status = r.ok ? "done" : "failed";
            job.progress = r.ok ? 1 : job.progress;
            job.result = r.data;
            job.error = r.error;
            return r.ok ? { ok: true, data: { jobId: job.id, ...(r.data as object) } } : r;
          })
          .catch((e: unknown) => {
            job.status = job.status === "cancelled" ? "cancelled" : "failed";
            job.error = e instanceof Error ? e.message : String(e);
            return { ok: false, error: job.error } as JobResult;
          })
          .finally(() => {
            if (runningJob === job) runningJob = null;
          });
        if (params.wait === false) return { ok: true, data: { ...jobView(job), note: "Export started. Poll get_export_status with this jobId." } };
        return await done;
      }

      if (kind === "exportStatus") {
        const id = typeof params.jobId === "string" ? params.jobId : runningJob?.id;
        const job = id ? jobs.get(id) : undefined;
        if (!job) return { ok: false, error: id ? `No export job ${id}` : "No export job has run yet" };
        return { ok: true, data: jobView(job) };
      }

      if (kind === "cancelExport") {
        const job = runningJob;
        if (!job) return { ok: false, error: "No export is running" };
        job.status = "cancelled";
        engine.cancel();
        return { ok: true, data: jobView(job) };
      }

      if (kind === "renderTimelineFrame") {
        const time = typeof params.time === "number" && Number.isFinite(params.time) ? Math.max(0, params.time) : 0;
        const maxSize = typeof params.maxSize === "number" ? params.maxSize : 1080;
        const frame = await renderTimelineFrame(time, maxSize);
        let path: string | undefined;
        if (typeof params.outputPath === "string" || params.save === true) {
          const ext = typeof params.format === "string" && ["png", "jpg", "webp"].includes(params.format) ? params.format : "png";
          const full = ext === "png" && !maxSize ? frame : await renderTimelineFrame(time, 0);
          const res = ext === "png" ? full.blob : await (await createImageBitmap(full.blob).then(async (bmp) => {
            const c = new OffscreenCanvas(bmp.width, bmp.height);
            c.getContext("2d")?.drawImage(bmp, 0, 0);
            bmp.close();
            return c.convertToBlob({ type: ext === "jpg" ? "image/jpeg" : "image/webp", quality: 0.92 });
          }));
          path = await exportDestination(project.name, ext, typeof params.outputPath === "string" ? params.outputPath : undefined, `frame ${time.toFixed(2)}s`);
          await writeBlob(path, res);
        }
        return { ok: true, data: { dataUrl: frame.dataUrl, width: frame.width, height: frame.height, time, ...(path ? { path } : {}) } };
      }

      if (kind === "contactSheet") {
        const times = Array.isArray(params.times) ? params.times.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(0, 12) : [];
        if (!times.length) return { ok: false, error: "times must be a list of seconds" };
        const sheet = await contactSheet(times, typeof params.cell === "number" ? params.cell : 480);
        return { ok: true, data: { ...sheet, times } };
      }

      if (kind === "sampleClipColor") {
        const clipId = typeof params.clipId === "string" ? params.clipId : "";
        const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        const color = await sampleClipColor(clipId, n(params.time, 0), n(params.x, 0.05), n(params.y, 0.05));
        return { ok: true, data: color };
      }

      if (kind === "exportAudio") {
        const format = typeof params.format === "string" ? params.format : "wav";
        const result = await drainExport(engine.exportAudio(project, audioSettings(format)));
        if (!result.success || !result.blob) {
          return { ok: false, error: result.error?.message ?? "Audio export failed" };
        }
        const ext = (AUDIO_FORMATS.has(format as AudioExportSettings["format"]) ? format : "wav");
        return await saveExportLocally(result.blob, project.name, ext, result.blob.type || AUDIO_MIME[ext]);
      }

      if (kind === "exportFrame") {
        const compositionId =
          typeof params.compositionId === "string" ? params.compositionId : "";
        if (!compositionId) {
          return { ok: false, error: "exportFrame requires a compositionId" };
        }
        const composition = (project.motionCompositions ?? []).find(
          (candidate) => candidate.id === compositionId,
        );
        if (!composition) {
          return {
            ok: false,
            error: `Motion composition not found: ${compositionId}`,
          };
        }
        const timeSeconds =
          typeof params.timeSeconds === "number" && Number.isFinite(params.timeSeconds)
            ? params.timeSeconds
            : 0;
        const scale =
          typeof params.scale === "number" && Number.isFinite(params.scale)
            ? params.scale
            : undefined;
        const frame = await renderMotionCompositionFrameToDataUrl({
          composition,
          time: timeSeconds,
          compositionLibrary: project.motionCompositions ?? [composition],
          mediaItems: project.mediaLibrary.items,
          creation: project.creation,
          scale,
        });
        return {
          ok: true,
          data: {
            dataUrl: frame.dataUrl,
            width: frame.width,
            height: frame.height,
          },
        };
      }

      return { ok: false, error: `Job '${kind}' is not supported by the export runner` };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}
