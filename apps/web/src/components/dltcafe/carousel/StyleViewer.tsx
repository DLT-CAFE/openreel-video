// DLT Cafe: a carousel style, big. Swipe (trackpad, touch, arrow keys, dots) through real-size
// 1080x1350 slides: the style's demo slides in the brand's colours (static styles), the built
// template slides moving (live styles), the original example post, and the style sheet.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Maximize2, X } from "lucide-react";
import { ventureName } from "@openreel/carousel";
import { api, carouselBase, skillUrl, type CarouselStyleView } from "../../../services/dltcafe/carousel";

const W = 1080;
const H = 1350;

/** A 1080x1350 page scaled to fit its box (contain). */
export const FitSlide: React.FC<{ src?: string; title: string; interactive?: boolean }> = ({ src, title, interactive }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setK(Math.min(el.clientWidth / W, el.clientHeight / H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="relative h-full w-full overflow-hidden">
      {k > 0 && (
        <div className="absolute left-1/2 top-1/2 overflow-hidden rounded-lg shadow-2xl" style={{ width: W * k, height: H * k, transform: "translate(-50%, -50%)" }}>
          <iframe title={title} src={src} sandbox="allow-scripts" {...({ credentialless: "" } as Record<string, string>)}
            style={{ width: W, height: H, transform: `scale(${k})`, transformOrigin: "0 0" }}
            className={`absolute left-0 top-0 border-0 bg-black ${interactive ? "" : "pointer-events-none"}`} />
        </div>
      )}
    </div>
  );
};

/**
 * The example images are strips of 4 slides (1968x600: four 480x600 slides with 16px gaps);
 * a few are a single slide. Shows slide i of it, cropped exactly.
 */
export const StripSlide: React.FC<{ src: string; index: number; count: number; className?: string }> = ({ src, index, count, className }) => (
  <div className={`aspect-[4/5] bg-black bg-no-repeat ${className ?? ""}`}
    style={count > 1
      ? { backgroundImage: `url("${src}")`, backgroundSize: `${count * 100 + (count - 1) * (16 / 480) * 100}% auto`, backgroundPosition: `${(index / (count - 1)) * 100}% 50%` }
      : { backgroundImage: `url("${src}")`, backgroundSize: "cover", backgroundPosition: "center" }} />
);

/** How many slides an example image holds (landscape strip = 4). */
export function useStripCount(src?: string): number {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => setN(img.naturalWidth / img.naturalHeight > 1.5 ? Math.max(1, Math.round((img.naturalWidth + 16) / (img.naturalHeight * 0.8 + 16))) : 1);
    img.src = src;
  }, [src]);
  return n;
}

type Tab = "demo" | "example" | "sheet";
interface DemoSlide { name: string; path: string }

export const StyleViewer: React.FC<{ style: CarouselStyleView; brand?: string; onClose: () => void; onUse?: () => void }> = ({ style, brand, onClose, onUse }) => {
  const exampleUrl = skillUrl(style.example);
  const sheetUrl = skillUrl(style.preview);
  const stripCount = useStripCount(exampleUrl);
  const [tab, setTab] = useState<Tab>("demo");
  const [demo, setDemo] = useState<DemoSlide[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const track = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDemo(null);
    setErr(null);
    void api<{ slides: DemoSlide[] }>("GET", `styles/${encodeURIComponent(style.id)}/demo${brand ? `?brand=${brand}` : ""}`)
      .then((r) => setDemo(r.slides))
      .catch((e: Error) => setErr(e.message));
  }, [style.id, brand]);

  const tabs = useMemo(() => [
    { id: "demo" as const, label: style.engine === "live" ? "Live slides" : brand ? `In ${ventureName(brand)}'s colours` : "Demo slides" },
    ...(exampleUrl ? [{ id: "example" as const, label: "Example post" }] : []),
    ...(sheetUrl ? [{ id: "sheet" as const, label: "Style sheet" }] : []),
  ], [style.engine, brand, exampleUrl, sheetUrl]);

  const count = tab === "demo" ? demo?.length ?? 0 : tab === "example" ? stripCount : 1;
  const go = useCallback((n: number) => {
    const el = track.current;
    const j = Math.max(0, Math.min(count - 1, n));
    setI(j);
    el?.scrollTo({ left: j * el.clientWidth, behavior: "smooth" });
  }, [count]);

  useEffect(() => {
    setI(0);
    track.current?.scrollTo({ left: 0 });
  }, [tab]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, i, onClose]);

  const base = carouselBase();
  const slides: React.ReactNode[] =
    tab === "demo"
      ? (demo ?? []).map((d) => <FitSlide key={d.path} title={d.name} src={base ? base + d.path : undefined} />)
      : tab === "example" && exampleUrl
        ? Array.from({ length: stripCount }, (_, n) => (
            <div key={n} className="flex h-full w-full items-center justify-center"><StripSlide src={exampleUrl} index={n} count={stripCount} className="h-full max-h-full rounded-lg shadow-2xl" /></div>
          ))
        : sheetUrl
          ? [<div key="sheet" className="flex h-full w-full items-center justify-center"><img src={sheetUrl} alt="Style sheet" className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" /></div>]
          : [];

  return (
    <div className="fixed inset-0 z-[80] flex bg-black/80 backdrop-blur-sm" onClick={onClose}>
      <div className="m-auto flex h-[94vh] w-[96vw] max-w-[1500px] overflow-hidden rounded-2xl border border-border bg-bg-1 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="relative flex min-w-0 flex-1 flex-col bg-neutral-950">
          <div className="flex items-center gap-1 px-4 pt-3">
            {tabs.map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)}
                className={`rounded-full px-3 py-1 text-[12px] ${tab === t.id ? "bg-white text-black" : "text-white/70 hover:bg-white/10"}`}>{t.label}</button>
            ))}
            <span className="ml-auto text-[11px] text-white/50">{count > 1 ? `${i + 1} / ${count} · swipe or use ← →` : ""}</span>
          </div>
          <div className="relative min-h-0 flex-1">
            {tab === "demo" && !demo && !err && (
              <div className="absolute inset-0 grid place-items-center text-[12px] text-white/60"><span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />{style.engine === "live" ? "Building the live slides (first time only)…" : "Rendering…"}</span></div>
            )}
            {tab === "demo" && err && <div className="absolute inset-0 grid place-items-center p-8 text-center text-[12px] text-red-300">{err}</div>}
            <div ref={track} onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}
              className="flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
              {slides.map((node, n) => <div key={n} className="h-full w-full shrink-0 snap-center p-5">{node}</div>)}
            </div>
            {count > 1 && (
              <>
                <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous slide" className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:opacity-20"><ChevronLeft size={20} /></button>
                <button type="button" onClick={() => go(i + 1)} disabled={i >= count - 1} aria-label="Next slide" className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:opacity-20"><ChevronRight size={20} /></button>
              </>
            )}
          </div>
          {count > 1 && (
            <div className="flex justify-center gap-1.5 pb-3">
              {Array.from({ length: count }, (_, n) => <button key={n} type="button" onClick={() => go(n)} aria-label={`Slide ${n + 1}`} className={`h-1.5 rounded-full transition-all ${n === i ? "w-5 bg-white" : "w-1.5 bg-white/35"}`} />)}
            </div>
          )}
        </div>
        <aside className="flex w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-border p-5">
          <div className="flex items-start gap-2">
            <h3 className="flex-1 text-[17px] font-semibold leading-tight">{style.name}</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md hover:bg-bg-2"><X size={15} /></button>
          </div>
          <span className="text-[11px] text-fg-muted">{style.engine === "live" ? "Live: moving HyperFrames slides (MP4 loops)" : "Static: PNG slides"}{brand ? ` · ${ventureName(brand)}` : ""}</span>
          {style.colors && (
            <div className="flex gap-1">{Object.values(style.colors).filter(Boolean).slice(0, 8).map((c, n) => <span key={n} className="h-6 w-6 rounded border border-black/10" style={{ background: c }} title={c} />)}</div>
          )}
          {style.look && <p className="text-[12px] leading-relaxed text-fg-2">{style.look}</p>}
          {style.bestFor && <p className="text-[12px] text-fg-2"><span className="font-medium text-fg">Best for:</span> {style.bestFor.replace(/,/g, ", ")}</p>}
          {style.engine === "static" && <p className="text-[11px] text-fg-muted">{style.freeImages ? "Backgrounds can be made for free." : "Needs your photos (or paid images through Yapper, with the cost shown first)."}</p>}
          {tab === "demo" && style.engine === "static" && <p className="text-[11px] text-fg-muted">Demo text: the real slides use your topic. {brand && !style.recolourable ? "This style isn't recoloured yet." : ""}</p>}
          {onUse && (
            <button type="button" onClick={onUse} className="mt-auto h-10 rounded-lg bg-accent text-[13px] font-medium text-white">Use this style</button>
          )}
        </aside>
      </div>
    </div>
  );
};

/** A style's cover: the first slide of its example post (cropped from the strip), or the sheet, or its colours. */
export const StyleCover: React.FC<{ style: CarouselStyleView; className?: string }> = ({ style, className }) => {
  const ex = skillUrl(style.example);
  const count = useStripCount(ex);
  if (ex) return <StripSlide src={ex} index={0} count={count} className={className} />;
  const sheet = skillUrl(style.preview);
  if (sheet) return <img src={sheet} alt="" className={`aspect-[4/5] object-cover ${className ?? ""}`} />;
  return (
    <div className={`grid aspect-[4/5] place-items-center ${className ?? ""}`} style={{ background: style.colors?.hero ?? style.colors?.bg ?? "#222" }}>
      <span className="text-[26px] font-black" style={{ color: style.colors?.paper ?? style.colors?.text ?? "#fff" }}>Aa<span style={{ color: style.colors?.accent }}>.</span></span>
    </div>
  );
};

/** The expand button laid over a style card. */
export const ExpandButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <span role="button" tabIndex={0} aria-label="View large" title="View large and swipe"
    onClick={(e) => { e.stopPropagation(); onClick(); }}
    onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onClick(); } }}
    className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-md bg-black/60 text-white opacity-0 transition-opacity hover:bg-black/80 group-hover:opacity-100">
    <Maximize2 size={14} />
  </span>
);
