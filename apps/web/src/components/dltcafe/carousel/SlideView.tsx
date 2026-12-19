// DLT Cafe: one slide, scaled to fit its box: the live page (HyperFrames slide or the
// static style's HTML) or the render (MP4 loop / PNG still).
import React, { useEffect, useRef, useState } from "react";
import { ASPECT_SIZE, type CarouselDoc, type CarouselSlide } from "@openreel/carousel";
import { runFileUrl, slidePreviewUrl } from "../../../services/dltcafe/carousel";

export type SlideMode = "live" | "render";

export function slideSrc(doc: CarouselDoc, key: string, slide: CarouselSlide, mode: SlideMode, rev: number): { kind: "iframe" | "video" | "image" | "none"; src?: string } {
  if (mode === "render" && slide.source) {
    const src = runFileUrl(key, slide.source, rev) ?? undefined;
    return { kind: slide.source.endsWith(".mp4") ? "video" : "image", src };
  }
  if (doc.engine === "live") return { kind: "iframe", src: runFileUrl(key, `slides/${slide.id}/index.html`, rev) ?? undefined };
  return { kind: "iframe", src: slidePreviewUrl(key, slide.id, rev) };
}

export const SlideView: React.FC<{
  doc: CarouselDoc;
  runKey: string;
  slide: CarouselSlide;
  mode: SlideMode;
  rev: number;
  /** Thumbnails: no sound, no pointer events. */
  thumb?: boolean;
  muted?: boolean;
  className?: string;
}> = ({ doc, runKey, slide, mode, rev, thumb, muted = true, className }) => {
  const { width, height } = ASPECT_SIZE[doc.aspect] ?? ASPECT_SIZE["4:5"];
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / width, el.clientHeight / height) || 0.1);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);
  const { kind, src } = slideSrc(doc, runKey, slide, thumb && slide.source ? "render" : mode, rev);
  const frame = { width, height, transform: `translate(-50%, -50%) scale(${scale})`, transformOrigin: "center" } as const;
  return (
    <div ref={box} className={`relative overflow-hidden bg-black ${className ?? ""}`} style={{ aspectRatio: `${width} / ${height}` }}>
      {kind === "iframe" && src && (
        // Sandboxed + credentialless: the slide runs its own scripts and nothing else.
        <iframe
          key={src}
          title={`Slide ${slide.id}`}
          src={src}
          sandbox="allow-scripts"
          {...({ credentialless: "" } as Record<string, string>)}
          style={{ ...frame, pointerEvents: thumb ? "none" : undefined }}
          className="absolute left-1/2 top-1/2 border-0 bg-black"
        />
      )}
      {kind === "video" && src && <video key={src} src={src} autoPlay loop muted={muted} playsInline className="absolute inset-0 h-full w-full object-contain" />}
      {kind === "image" && src && <img key={src} src={src} alt={`Slide ${slide.id}`} className="absolute inset-0 h-full w-full object-contain" />}
      {(kind === "none" || !src) && <div className="absolute inset-0 grid place-items-center text-[11px] text-white/60">Not rendered</div>}
    </div>
  );
};
