// DLT Cafe: a new carousel: brand, style (the 7 static styles, the live house themes,
// the brand's own), topic, slide count, and any images/videos to build it around. The
// engine makes the run folder; the agent then writes the slides from the brief.
import React, { useEffect, useMemo, useState } from "react";
import { ImagePlus, Loader2, Maximize2, X } from "lucide-react";
import { ASPECT_SIZE, ventureName, type CarouselAspect } from "@openreel/carousel";
import {
  listBrands, listStyles, openCarousel, startCreate, stylePreviewUrl, waitForJob, type BrandSummary, type CarouselStyleView, type JobView,
} from "../../../services/dltcafe/carousel";
import { toast } from "../../../stores/notification-store";
import { MediaPicker } from "./MediaPicker";
import { ExpandButton, FitSlide, StyleCover, StyleViewer } from "./StyleViewer";

const Swatches: React.FC<{ colors?: Record<string, string> | Partial<Record<string, string>> }> = ({ colors }) => (
  <span className="flex gap-0.5">{Object.values(colors ?? {}).filter(Boolean).slice(0, 6).map((c, i) => <span key={i} className="h-3 w-3 rounded-sm border border-black/10" style={{ background: c }} />)}</span>
);

export const NewCarouselDialog: React.FC<{ onClose: () => void; initialBrand?: string; initialMedia?: string[]; initialStyle?: string }> = ({ onClose, initialBrand, initialMedia, initialStyle }) => {
  const [brands, setBrands] = useState<BrandSummary[]>([]);
  const [brand, setBrand] = useState(initialBrand ?? "");
  const [styles, setStyles] = useState<CarouselStyleView[]>([]);
  const [style, setStyle] = useState(initialStyle ?? "");
  const [topic, setTopic] = useState("");
  const [title, setTitle] = useState("");
  const [count, setCount] = useState(6);
  const [aspect, setAspect] = useState<CarouselAspect>("4:5");
  const [media, setMedia] = useState<string[]>(initialMedia ?? []);
  const [render, setRender] = useState(false);
  const [picker, setPicker] = useState(false);
  const [job, setJob] = useState<JobView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [viewing, setViewing] = useState<CarouselStyleView | null>(null);

  useEffect(() => {
    void listBrands().then((r) => setBrands(r.brands)).catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(() => {
    void listStyles(brand || undefined)
      .then((r) => {
        if (!r.ok) setErr(r.error ?? "carousel-studio not found");
        setStyles(r.styles);
        setStyle((cur) => (r.styles.some((s) => s.id === cur) ? cur : r.styles.find((s) => s.kind === "brand" && s.engine === "live")?.id ?? r.styles[0]?.id ?? ""));
      })
      .catch((e: Error) => setErr(e.message));
  }, [brand]);
  const current = styles.find((s) => s.id === style);
  const brandInfo = brands.find((b) => b.id === brand);
  const hasVideo = media.some((m) => /\.(mp4|mov|webm)$/i.test(m));
  const groups = useMemo(() => [
    { label: "Styles", list: styles.filter((s) => s.kind === "builtin") },
    { label: "Live (moving)", list: styles.filter((s) => s.engine === "live") },
    { label: "Brand styles", list: styles.filter((s) => s.kind === "brand" && s.engine === "static") },
  ].filter((g) => g.list.length), [styles]);

  const create = async () => {
    if (!topic.trim() || !style) return;
    setErr(null);
    try {
      const j = await startCreate({ ...(brand ? { brand } : {}), style, topic: topic.trim(), ...(title.trim() ? { title: title.trim() } : {}), slides: count, aspect, ...(media.length ? { media } : {}), render });
      setJob(j);
      const done = await waitForJob(j.id, setJob, 1200);
      if (done.status !== "done" || !done.result?.runDir) throw new Error(done.error ?? "The engine stopped");
      await openCarousel({ dir: done.result.runDir });
      toast.success("Carousel ready", "Ask the agent to write the slides, or edit them here.");
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const running = job?.status === "running";
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-4" onClick={() => !running && onClose()}>
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-bg-1 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h3 className="flex-1 text-[15px] font-semibold">New carousel</h3>
          <button type="button" onClick={onClose} disabled={running} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md hover:bg-bg-2"><X size={15} /></button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-[1fr_380px]">
          <div className="flex min-w-0 flex-col gap-4">
            <label className="flex flex-col gap-1 text-[12px] font-medium">Brand
              <select value={brand} onChange={(e) => setBrand(e.target.value)} className="h-8 rounded-md border border-border bg-bg px-2 text-[12px] font-normal">
                <option value="">No brand</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}{b.colorSource === "none" ? " (no colours yet)" : ""}</option>)}
              </select>
              {brandInfo && brandInfo.colorSource === "none" && <span className="text-[11px] font-normal text-fg-muted">{brandInfo.name} has no colours in its brand doc yet, so styles keep their own colours.</span>}
            </label>
            {groups.map((g) => (
              <div key={g.label} className="flex flex-col gap-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{g.label}</div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                  {g.list.map((s) => (
                    <button key={s.id} type="button" onClick={() => setStyle(s.id)} aria-pressed={style === s.id}
                      onDoubleClick={() => setViewing(s)}
                      className={`group relative overflow-hidden rounded-lg border-2 text-left ${style === s.id ? "border-accent" : "border-border hover:border-accent/40"}`}>
                      <StyleCover style={s} className="w-full" />
                      <ExpandButton onClick={() => setViewing(s)} />
                      <div className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium"><span className="flex-1 truncate">{s.name}</span><Swatches colors={s.colors} /></div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3">
            {current && (
              <div className="overflow-hidden rounded-lg border border-border">
                <button type="button" onClick={() => setViewing(current)} className="group relative block aspect-[4/5] w-full overflow-hidden bg-black" title="View large and swipe">
                  {current.engine === "static" ? <FitSlide title={current.name} src={stylePreviewUrl(current.id, brand || undefined)} /> : <StyleCover style={current} className="h-full w-full" />}
                  <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] text-white"><Maximize2 size={12} />View large · swipe</span>
                </button>
                <p className="px-2 py-1 text-[10px] text-fg-muted">{current.name}{brand && current.engine === "static" && current.recolourable && brandInfo?.colorSource !== "none" ? ` in ${ventureName(brand)}'s colours` : ""}</p>
              </div>
            )}
            {current?.look && <p className="text-[11px] text-fg-2">{current.look}</p>}
            <label className="flex flex-col gap-1 text-[12px] font-medium">Topic
              <textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={3} placeholder="What is it about? The agent writes the slides from this." className="rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] font-normal" />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium">Title (optional)
              <input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 rounded-md border border-border bg-bg px-2 text-[12px] font-normal" />
            </label>
            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1 text-[12px] font-medium">Slides
                <input type="number" min={2} max={20} value={count} onChange={(e) => setCount(Math.max(2, Math.min(20, Number(e.target.value) || 6)))} className="h-8 rounded-md border border-border bg-bg px-2 text-[12px] font-normal" />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-[12px] font-medium">Shape
                <select value={aspect} onChange={(e) => setAspect(e.target.value as CarouselAspect)} className="h-8 rounded-md border border-border bg-bg px-2 text-[12px] font-normal">
                  {(Object.keys(ASPECT_SIZE) as CarouselAspect[]).map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
            </div>
            {current?.engine === "live" && <p className="-mt-1 text-[11px] text-fg-muted">Live slides render at 4:5 (the house engine's size).</p>}
            <div className="flex flex-col gap-1">
              <div className="flex items-center text-[12px] font-medium"><span className="flex-1">Images / videos</span>
                <button type="button" onClick={() => setPicker(true)} className="inline-flex items-center gap-1 text-[11px] font-normal text-accent"><ImagePlus size={12} /> Add</button>
              </div>
              {media.map((m) => (
                <div key={m} className="flex items-center gap-1 text-[11px]"><span className="min-w-0 flex-1 truncate font-mono text-fg-2" title={m}>{m.split("/").pop()}</span>
                  <button type="button" onClick={() => setMedia(media.filter((x) => x !== m))} aria-label="Remove"><X size={11} /></button></div>
              ))}
              {hasVideo && current?.engine === "static" && <span className="text-[11px] text-amber-500">Static styles take images only; pick a live style for video.</span>}
            </div>
            <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={render} onChange={(e) => setRender(e.target.checked)} /> Render right away (otherwise after the slides are written)</label>
            {err && <p className="whitespace-pre-wrap text-[11px] text-red-500">{err}</p>}
            {job && running && <p className="flex items-center gap-1.5 text-[11px] text-fg-muted"><Loader2 size={12} className="animate-spin" /> {job.log.at(-1) ?? "Starting…"}</p>}
            <button type="button" onClick={() => void create()} disabled={!topic.trim() || !style || running} className="h-9 rounded-md bg-accent text-[13px] font-medium text-white disabled:opacity-40">
              {running ? "Making the carousel…" : "Create carousel"}
            </button>
          </div>
        </div>
      </div>
      {picker && <MediaPicker brand={brand || undefined} onClose={() => setPicker(false)} onPick={(p) => { setPicker(false); setMedia((m) => (m.includes(p) ? m : [...m, p])); }} />}
      {viewing && <StyleViewer style={viewing} brand={brand || undefined} onClose={() => setViewing(null)} onUse={() => { setStyle(viewing.id); setViewing(null); }} />}
    </div>
  );
};
