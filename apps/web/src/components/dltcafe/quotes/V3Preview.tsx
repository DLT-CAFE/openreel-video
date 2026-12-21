// DLT Cafe: the live 4:5 preview of one Quotes post (Word Build V3), and small cover thumbnails.
// Both draw with the export's renderer, so what shows here is what exports.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { QUOTE_SIZE, sceneAt, type QuoteItem, type LayoutWarning } from "@openreel/quotes";
import type { BatchView } from "../../../services/dltcafe/quotes/quotes-api";
import { drawItemCover, drawItemFrame, itemWarnings, loadSources, makeMeasure, planItem, type ItemPlan, type ItemSources } from "../../../services/dltcafe/quotes/quotes-render";

const W = QUOTE_SIZE.width;
const H = QUOTE_SIZE.height;

/** Everything that changes what a post looks like (so previews redraw on these only). */
export const lookKey = (item: QuoteItem): string =>
  JSON.stringify([item.revision, item.script, item.phrases, item.timing, item.background, item.presenter, item.characterId, item.media, item.actor]);

export interface PreviewInfo {
  readonly plan: ItemPlan | null;
  readonly sources: ItemSources | null;
  readonly warnings: readonly LayoutWarning[];
  /** The attached clip's frame size, once known. */
  readonly clip?: { readonly width: number; readonly height: number };
}

export const V3Preview: React.FC<{
  view: BatchView;
  item: QuoteItem;
  className?: string;
  onInfo?: (info: PreviewInfo) => void;
}> = ({ view, item, className, onInfo }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [sources, setSources] = useState<ItemSources | null>(null);
  const [clipDur, setClipDur] = useState<number | undefined>(undefined);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cover, setCover] = useState(false);
  const [frameTick, setFrameTick] = useState(0); // a new actor frame arrived after a seek
  const look = lookKey(item);

  // Pictures for this post.
  useEffect(() => {
    let live = true;
    setSources(null);
    setClipDur(undefined);
    setPlaying(false);
    setT(0);
    void loadSources(view, item).then((s) => {
      if (!live) return;
      setSources(s);
      if (s.clipUrl) {
        const v = document.createElement("video");
        v.crossOrigin = "anonymous";
        v.preload = "auto";
        v.playsInline = true;
        v.muted = Boolean(s.audioUrl);
        v.src = s.clipUrl;
        v.onloadedmetadata = () => live && setClipDur(v.duration);
        v.onseeked = () => live && setFrameTick((n) => n + 1); // redraw on the new frame
        video.current = v;
      } else video.current = null;
      audio.current = s.audioUrl ? Object.assign(new Audio(s.audioUrl), { crossOrigin: "anonymous", preload: "auto" }) : null;
    });
    return () => {
      live = false;
      video.current?.pause();
      audio.current?.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.key, item.id, look, view.library.paper, view.library.photos.length]);

  const plan = useMemo(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return null;
    return planItem(item, makeMeasure(ctx), clipDur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, clipDur, sources]);

  useEffect(() => {
    if (!plan) return;
    const v = video.current;
    onInfo?.({ plan, sources, clip: v?.videoWidth ? { width: v.videoWidth, height: v.videoHeight } : undefined, warnings: itemWarnings(plan, item, item.presenter === "still" && sources?.still ? { width: sources.still.naturalWidth, height: sources.still.naturalHeight } : v?.videoWidth ? { width: v.videoWidth, height: v.videoHeight } : undefined) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, sources]);

  // Draw.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !plan || !sources) return;
    if (cover) drawItemCover(ctx, item, plan, sources, view.batch.brief.handle, video.current);
    else drawItemFrame(ctx, item, plan, sources, view.batch.brief.handle, t, video.current);
  }, [t, frameTick, plan, sources, cover, item, view.batch.brief.handle]);

  // Play: follow the clip or voice when there is one, else the clock.
  useEffect(() => {
    if (!playing || !plan) return;
    const media = video.current && !video.current.muted ? video.current : audio.current ?? video.current;
    const started = performance.now() - t * 1000;
    if (video.current) {
      video.current.currentTime = t;
      void video.current.play().catch(() => undefined);
    }
    if (audio.current) {
      audio.current.currentTime = t;
      void audio.current.play().catch(() => undefined);
    }
    let raf = 0;
    const tick = () => {
      const now = media && !media.paused ? media.currentTime : (performance.now() - started) / 1000;
      if (now >= plan.total) {
        setT(plan.total - 0.001);
        setPlaying(false);
        return;
      }
      setT(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      video.current?.pause();
      audio.current?.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, plan]);

  const seek = (x: number) => {
    setPlaying(false);
    setCover(false);
    setT(x);
    if (video.current) video.current.currentTime = x;
  };
  const scene = plan ? sceneAt(plan.timing, t) : null;

  return (
    <div className={`flex min-h-0 flex-col gap-2 ${className ?? ""}`}>
      {/* The largest 4:5 box that fits, whatever the window or the lines around it do: the canvas never stretches. */}
      <div className="relative min-h-0 flex-1" style={{ containerType: "size" }}>
        <canvas ref={canvas} width={W} height={H} className="absolute left-1/2 top-0 block -translate-x-1/2 rounded-md shadow-lg"
          style={{ width: `min(100cqw, calc(100cqh * ${W} / ${H}))`, aspectRatio: `${W} / ${H}`, height: "auto" }} data-testid="quote-preview" />
        {!sources && <div className="absolute inset-0 grid place-items-center text-[12px] text-fg-muted">Loading…</div>}
        {sources?.problems.length ? <p className="absolute inset-x-2 bottom-2 rounded bg-bg/90 px-2 py-1 text-[11px] text-amber-600">{sources.problems.join(" · ")}</p> : null}
      </div>
      <div className="flex items-center gap-2 text-[11px]">
        <button type="button" onClick={() => { setCover(false); if (plan && t >= plan.total - 0.05) setT(0); setPlaying((p) => !p); }} className="grid h-7 w-7 place-items-center rounded-md border border-border hover:bg-bg-2" aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <button type="button" onClick={() => seek(0)} className="grid h-7 w-7 place-items-center rounded-md border border-border hover:bg-bg-2" aria-label="Back to start"><RotateCcw size={12} /></button>
        <input type="range" min={0} max={plan?.total ?? 1} step={1 / 30} value={Math.min(t, plan?.total ?? 1)} onChange={(e) => seek(Number(e.target.value))} className="min-w-0 flex-1" aria-label="Time" />
        <span className="w-24 text-right font-mono text-fg-muted">{t.toFixed(2)} / {(plan?.total ?? 0).toFixed(2)}s</span>
        <button type="button" onClick={() => { setPlaying(false); setCover((c) => !c); }} aria-pressed={cover} className={`h-7 rounded-md border px-2 ${cover ? "border-accent bg-accent/10 text-accent" : "border-border hover:bg-bg-2"}`}>Cover</button>
      </div>
      <p className="h-4 truncate text-[11px] text-fg-muted">{plan && scene && !cover && plan.scenes.length ? `Scene ${scene.scene + 1} of ${plan.scenes.length}: ${plan.scenes[scene.scene]?.replace(/\|/g, " / ")}` : cover ? "Cover" : ""}</p>
    </div>
  );
};

// ---- thumbnails ----

let shared: HTMLCanvasElement | null = null;
const queue: Array<() => Promise<void>> = [];
let running = false;
async function pump(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length) await queue.shift()!().catch(() => undefined);
  running = false;
}

/** A small still of a post: its cover, or a frame part-way through. Drawn once it scrolls into view. */
export const CoverThumb: React.FC<{ view: BatchView; item: QuoteItem; at?: number; className?: string }> = ({ view, item, at, className }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = lookKey(item);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    const draw = async () => {
      if (!live) return;
      shared ??= Object.assign(document.createElement("canvas"), { width: W, height: H });
      const ctx = shared.getContext("2d")!;
      const src = await loadSources(view, item);
      const plan = planItem(item, makeMeasure(ctx));
      if (at === undefined) drawItemCover(ctx, item, plan, src, view.batch.brief.handle, null);
      else drawItemFrame(ctx, item, plan, src, view.batch.brief.handle, Math.min(at, plan.total - 0.01), null);
      if (!live) return;
      el.getContext("2d")!.drawImage(shared, 0, 0, el.width, el.height);
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        queue.push(draw);
        void pump();
      }
    });
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, view.key, at, view.characters.length]);
  return <canvas ref={ref} width={W / 4} height={H / 4} className={className} style={{ aspectRatio: `${W} / ${H}` }} />;
};
