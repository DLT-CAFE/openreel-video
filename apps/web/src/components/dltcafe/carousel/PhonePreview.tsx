// DLT Cafe: the carousel as it will look in the feed: a phone, swipe (or arrow keys)
// through the slides; loops play with their sound when sound is on.
import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Volume2, VolumeX, X } from "lucide-react";
import type { DocView } from "../../../services/dltcafe/carousel";
import { SlideView } from "./SlideView";

export const PhonePreview: React.FC<{ view: DocView; rev: number; onClose: () => void }> = ({ view, rev, onClose }) => {
  const [i, setI] = useState(0);
  const [sound, setSound] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const n = view.doc.slides.length;
  const go = (to: number) => {
    const next = Math.max(0, Math.min(n - 1, to));
    setI(next);
    track.current?.children[next]?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70" onClick={onClose}>
      <div className="relative flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="relative h-[760px] max-h-[86vh] w-[372px] overflow-hidden rounded-[44px] border-[10px] border-neutral-900 bg-white shadow-2xl dark:bg-neutral-950">
          <div className="flex h-12 items-center gap-2 px-3 pt-3 text-[12px] font-semibold text-neutral-900 dark:text-white">
            <span className="h-7 w-7 rounded-full bg-gradient-to-br from-amber-400 to-pink-500" />
            {view.doc.brand ?? "your account"}
          </div>
          <div ref={track} className="flex snap-x snap-mandatory overflow-x-auto" style={{ scrollbarWidth: "none" }}
            onScroll={(e) => {
              const el = e.currentTarget;
              const at = Math.round(el.scrollLeft / el.clientWidth);
              if (at !== i) setI(at);
            }}>
            {view.doc.slides.map((s, k) => (
              <div key={s.id} className="w-full shrink-0 snap-start">
                <SlideView doc={view.doc} runKey={view.key} slide={s} mode={s.source ? "render" : "live"} rev={rev} muted={!sound || k !== i} className="w-full" />
              </div>
            ))}
          </div>
          <div className="flex justify-center gap-1 py-2">
            {view.doc.slides.map((s, k) => <span key={s.id} className={`h-1.5 w-1.5 rounded-full ${k === i ? "bg-blue-500" : "bg-neutral-300 dark:bg-neutral-700"}`} />)}
          </div>
          {view.doc.caption && <p className="line-clamp-3 px-3 text-[12px] text-neutral-800 dark:text-neutral-200">{view.doc.caption}</p>}
        </div>
        <div className="flex items-center gap-2 text-white">
          <button type="button" onClick={() => go(i - 1)} aria-label="Previous slide" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20"><ChevronLeft size={18} /></button>
          <span className="w-14 text-center text-[12px]">{i + 1} / {n}</span>
          <button type="button" onClick={() => go(i + 1)} aria-label="Next slide" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20"><ChevronRight size={18} /></button>
          <button type="button" onClick={() => setSound(!sound)} aria-label={sound ? "Sound off" : "Sound on"} className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20">{sound ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
          <button type="button" onClick={onClose} aria-label="Close preview" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/20"><X size={16} /></button>
        </div>
      </div>
    </div>
  );
};
