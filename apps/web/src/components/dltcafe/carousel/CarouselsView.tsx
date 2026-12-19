// DLT Cafe: the Carousels section of the home screen: every venture's carousels (from
// its active/carousels folder), a new carousel, a new one from a dropped image or video,
// or any carousel-studio run folder opened by path.
import React, { useCallback, useEffect, useState } from "react";
import { FolderOpen, Images, Loader2, Plus, Upload } from "lucide-react";
import { ventureName } from "@openreel/carousel";
import { listCarousels, openCarousel, useCarouselStore, type CarouselEntry } from "../../../services/dltcafe/carousel";
import { NewCarouselDialog } from "./NewCarouselDialog";
import { pathOfFile } from "./MediaPicker";
import { toast } from "../../../stores/notification-store";

export const CarouselsView: React.FC<{ brand?: string; limit?: number; compact?: boolean }> = ({ brand, limit, compact }) => {
  const [items, setItems] = useState<CarouselEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ media?: string[] } | null>(null);
  const [path, setPath] = useState("");
  const [drop, setDrop] = useState(false);
  const busy = useCarouselStore((s) => s.busy);
  const openError = useCarouselStore((s) => s.error);
  const load = useCallback(() => {
    listCarousels(brand)
      .then((r) => setItems(r.carousels))
      .catch((e: Error) => setErr(e.message));
  }, [brand]);
  useEffect(load, [load]);
  const open = async (target: { dir?: string; key?: string }) => {
    const v = await openCarousel(target);
    if (!v) toast.error("Couldn't open", useCarouselStore.getState().error ?? "Not a carousel folder");
  };
  const list = (items ?? []).slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setDialog({})} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-medium text-white"><Plus size={15} /> New carousel</button>
        {!compact && (
          <form className="flex min-w-[260px] flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); if (path.trim()) void open({ dir: path.trim() }); }}>
            <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Open a carousel-studio folder: ~/DLT-Cafe/…/motion/my-carousel" className="h-9 flex-1 rounded-md border border-border bg-bg px-2 text-[12px]" />
            <button type="submit" className="inline-flex h-9 items-center gap-1 rounded-md border border-border px-3 text-[12px] hover:bg-bg-2"><FolderOpen size={14} /> Open</button>
          </form>
        )}
      </div>
      {!compact && (
        <div onDragOver={(e) => { e.preventDefault(); setDrop(true); }} onDragLeave={() => setDrop(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrop(false);
            const paths = [...e.dataTransfer.files].map(pathOfFile).filter((p): p is string => Boolean(p));
            if (paths.length) setDialog({ media: paths });
            else toast.error("Drop needs the desktop app", "In the browser, use New carousel and add images from the brand's photos.");
          }}
          className={`flex items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-[12px] ${drop ? "border-accent bg-accent/10 text-accent" : "border-border text-fg-muted"}`}>
          <Upload size={15} /> Drop an image or video here to start a carousel from it
        </div>
      )}
      {(err || openError) && <p className="text-[12px] text-red-500">{err ?? openError}</p>}
      {busy === "Opening" && <p className="flex items-center gap-1.5 text-[12px] text-fg-muted"><Loader2 size={12} className="animate-spin" /> Opening…</p>}
      {items === null && !err && <p className="text-[12px] text-fg-muted">Looking for carousels…</p>}
      {items && !items.length && <p className="text-[12px] text-fg-muted">No carousels yet{brand ? ` for ${ventureName(brand)}` : ""}. They are kept in each venture's <span className="font-mono">03-design-creative/active/carousels</span>.</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
        {list.map((c) => (
          <button key={c.runDir} type="button" onClick={() => void open({ dir: c.runDir })} title={c.runDir}
            className="flex items-center gap-3 rounded-lg border border-border bg-bg-1 p-3 text-left hover:border-accent/50">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent/10 text-accent"><Images size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{c.name}</span>
              <span className="block text-[11px] text-fg-muted">{c.brand ? `${ventureName(c.brand)} · ` : ""}{c.engine === "live" ? "live" : "static"} · {new Date(c.updated).toLocaleDateString()}</span>
            </span>
          </button>
        ))}
      </div>
      {dialog && <NewCarouselDialog onClose={() => { setDialog(null); load(); }} initialBrand={brand} initialMedia={dialog.media} />}
    </div>
  );
};
