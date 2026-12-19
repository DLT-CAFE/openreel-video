// DLT Cafe: pick an image or video for a slide: a file from this computer (desktop),
// the brand's photos, characters and logos, or a path typed in.
import React, { useEffect, useRef, useState } from "react";
import { FolderOpen, X } from "lucide-react";
import { brandFileUrl, getBrand, type BrandDetail } from "../../../services/dltcafe/carousel";

export const pathOfFile = (file: File): string | null => {
  try {
    return window.openreel?.dltcafe?.pathForFile?.(file) || null;
  } catch {
    return null;
  }
};

const IMG = /\.(jpe?g|png|webp|gif)$/i;
const VID = /\.(mp4|mov|webm)$/i;

export const MediaPicker: React.FC<{
  brand?: string;
  accept?: "image" | "video" | "any";
  onPick: (path: string) => void;
  onClose: () => void;
}> = ({ brand, accept = "any", onPick, onClose }) => {
  const [detail, setDetail] = useState<BrandDetail | null>(null);
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const desktop = window.openreel?.platform === "desktop";
  useEffect(() => {
    if (brand) void getBrand(brand).then(setDetail).catch(() => setDetail(null));
  }, [brand]);
  const ok = (f: string) => (accept === "image" ? IMG.test(f) : accept === "video" ? VID.test(f) : IMG.test(f) || VID.test(f));
  const groups = detail
    ? (["photos", "characters", "logos"] as const).map((g) => ({ g, files: (detail.files[g] ?? []).filter(ok) })).filter((x) => x.files.length)
    : [];
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-6" onClick={onClose}>
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col gap-3 overflow-hidden rounded-xl border border-border bg-bg-1 p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[14px] font-semibold">Add {accept === "any" ? "an image or video" : accept === "image" ? "an image" : "a video"}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md hover:bg-bg-2"><X size={15} /></button>
        </div>
        {desktop && (
          <>
            <input ref={input} type="file" hidden accept={accept === "image" ? "image/*" : accept === "video" ? "video/*" : "image/*,video/*"}
              onChange={(e) => {
                const f = e.target.files?.[0];
                const p = f ? pathOfFile(f) : null;
                if (p) onPick(p);
              }} />
            <button type="button" onClick={() => input.current?.click()} className="inline-flex h-9 items-center gap-2 self-start rounded-md border border-border px-3 text-[13px] hover:bg-bg-2">
              <FolderOpen size={15} /> Choose a file…
            </button>
          </>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {brand && !groups.length && <p className="text-[12px] text-fg-muted">No photos, characters or logos in this brand's folder yet.</p>}
          {groups.map(({ g, files }) => (
            <div key={g} className="mb-3">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-fg-muted">{g}</div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                {files.map((f) => (
                  <button key={f} type="button" title={f} onClick={() => onPick(`${detail!.dir}/${g}/${f}`)} className="overflow-hidden rounded-md border border-border hover:border-accent">
                    {VID.test(f) ? <video src={brandFileUrl(brand!, `${g}/${f}`)} muted className="aspect-square w-full object-cover" /> : <img src={brandFileUrl(brand!, `${g}/${f}`)} alt={f} className="aspect-square w-full object-cover" />}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onPick(typed.trim()); }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…or a full path, e.g. ~/DLT-Cafe/…/photo.jpg" className="h-8 flex-1 rounded-md border border-border bg-bg px-2 text-[12px]" />
          <button type="submit" className="h-8 rounded-md bg-accent px-3 text-[12px] font-medium text-white">Use</button>
        </form>
      </div>
    </div>
  );
};
