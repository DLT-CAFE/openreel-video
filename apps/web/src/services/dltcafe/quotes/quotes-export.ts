// DLT Cafe: export one approved Quotes post. Renders every frame with the same V3 renderer as the
// preview, encodes MP4 (H.264, AAC 48 kHz, fast start) with mediabunny in this window, draws the
// cover PNG, and hands both to the file layer, which writes them beside the caption, hashtags,
// SRT and the manifest entry. Only the current approved revision exports (the server checks too).
import { QUOTE_SIZE, type QuoteItem, srtFor } from "@openreel/quotes";
import { finishExport, putExport, type BatchView } from "./quotes-api";
import { checkFonts, drawItemCover, drawItemFrame, loadSources, makeMeasure, planItem, type ItemPlan, type ItemSources } from "./quotes-render";

type MB = typeof import("mediabunny");

export interface ExportProgress {
  readonly item: string;
  readonly stage: "preparing" | "frames" | "encoding" | "saving" | "done";
  readonly fraction: number;
}

const SAMPLE_RATE = 48_000;

async function fetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Couldn't read ${decodeURIComponent(url.split("/").pop() ?? url)} (HTTP ${res.status})`);
  return res.blob();
}

/** The post's sound, resampled to 48 kHz stereo and cut or padded to the post's length. */
async function soundtrack(src: ItemSources, clip: Blob | null, seconds: number): Promise<AudioBuffer> {
  const length = Math.ceil(seconds * SAMPLE_RATE);
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);
  const sourceBlob = src.audioUrl ? await fetchBlob(src.audioUrl) : clip;
  if (sourceBlob) {
    try {
      const decoded = await new AudioContext({ sampleRate: SAMPLE_RATE }).decodeAudioData(await sourceBlob.arrayBuffer());
      const node = ctx.createBufferSource();
      node.buffer = decoded;
      node.connect(ctx.destination);
      node.start(0);
    } catch {
      // A clip without sound (or one this browser can't decode) exports silent.
    }
  }
  return ctx.startRendering();
}

/** Frames of the keyed actor clip, with alpha, in order. */
async function* actorFrames(mb: MB, clip: Blob, times: number[]): AsyncGenerator<HTMLCanvasElement | OffscreenCanvas | null> {
  const input = new mb.Input({ source: new mb.BlobSource(clip), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("The actor clip has no video");
    const sink = new mb.CanvasSink(track, { alpha: true, poolSize: 2 });
    for await (const w of sink.canvasesAtTimestamps(times)) yield w?.canvas ?? null;
  } finally {
    input.dispose();
  }
}

async function clipDuration(mb: MB, clip: Blob): Promise<number> {
  const input = new mb.Input({ source: new mb.BlobSource(clip), formats: mb.ALL_FORMATS });
  try {
    return await input.computeDuration();
  } finally {
    input.dispose();
  }
}

export interface RenderedPost {
  readonly mp4: Blob;
  readonly png: Blob;
  readonly plan: ItemPlan;
}

/** Render one post to MP4 + cover PNG (no upload). */
export async function renderPost(view: BatchView, item: QuoteItem, onProgress?: (p: ExportProgress) => void): Promise<RenderedPost> {
  const fonts = checkFonts();
  if (!fonts.ok) throw new Error(`${fonts.missing.join(", ")} isn't installed. Quotes use Helvetica Neue and won't render with a stand-in.`);
  onProgress?.({ item: item.id, stage: "preparing", fraction: 0 });
  const mb = await import("mediabunny");
  const src = await loadSources(view, item);
  if (item.presenter === "actor" && !src.clipUrl) throw new Error(`${item.id}: no actor clip`);
  const clip = src.clipUrl ? await fetchBlob(src.clipUrl) : null;
  const canvas = document.createElement("canvas");
  canvas.width = QUOTE_SIZE.width;
  canvas.height = QUOTE_SIZE.height;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const measure = makeMeasure(ctx);
  const plan = planItem(item, measure, clip ? await clipDuration(mb, clip) : undefined);
  const handle = view.batch.brief.handle;
  const fps = QUOTE_SIZE.fps;
  const frames = Math.max(1, Math.round(plan.total * fps));
  const seconds = frames / fps;

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const video = new mb.CanvasSource(canvas, { codec: "avc", bitrate: 8_000_000, keyFrameInterval: 2 });
  const audio = new mb.AudioBufferSource({ codec: "aac", bitrate: 192_000 });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);
  let done = false;
  try {
    await output.start();
    const times = Array.from({ length: frames }, (_, i) => i / fps);
    const actor = clip ? actorFrames(mb, clip, times) : null;
    for (let i = 0; i < frames; i++) {
      const frame = actor ? (await actor.next()).value ?? null : null;
      drawItemFrame(ctx, item, plan, src, handle, times[i]!, frame);
      await video.add(times[i]!, 1 / fps);
      if (i % 15 === 0) onProgress?.({ item: item.id, stage: "frames", fraction: i / frames });
    }
    video.close();
    onProgress?.({ item: item.id, stage: "encoding", fraction: 1 });
    await audio.add(await soundtrack(src, clip, seconds));
    audio.close();
    await output.finalize();
    done = true;
  } finally {
    if (!done) await output.cancel().catch(() => undefined);
  }
  if (!target.buffer) throw new Error("The encoder produced no file");
  // Cover: the actor's first frame (or the still) behind the hook.
  let first: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (clip) for await (const f of actorFrames(mb, clip, [0])) first = f;
  drawItemCover(ctx, item, plan, src, handle, first);
  const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't draw the cover"))), "image/png"));
  return { mp4: new Blob([target.buffer], { type: "video/mp4" }), png, plan };
}

/** Render, upload and record one approved post. Returns the files written. */
export async function exportPost(view: BatchView, item: QuoteItem, opts: { srt?: boolean; onProgress?: (p: ExportProgress) => void } = {}): Promise<{ files: string[]; view: BatchView }> {
  const { mp4, png, plan } = await renderPost(view, item, opts.onProgress);
  opts.onProgress?.({ item: item.id, stage: "saving", fraction: 1 });
  const a = await putExport(view.key, item.id, item.revision, "mp4", mp4);
  const b = await putExport(view.key, item.id, item.revision, "png", png);
  const r = await finishExport(view.key, item.id, { revision: item.revision, files: [a.file, b.file], ...(opts.srt ? { srt: srtFor(plan.scenes, plan.timing) } : {}), durationSec: Math.round(plan.total * 100) / 100 });
  opts.onProgress?.({ item: item.id, stage: "done", fraction: 1 });
  return { files: r.files, view: r };
}
