// DLT Cafe: one creator style card. The loop plays while the card is on screen
// (muted, poster underneath); the description shows in a popover on hover, or
// inline with the (i) button for touch and keyboard.
import React, { useEffect, useRef, useState } from "react";
import { Info, PlayCircle, Sparkles } from "lucide-react";
import { KIND_LABEL, archetypeLabel, measuredLine, styleMediaUrl, type CreatorStyle } from "../../../services/dltcafe/creator-styles";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export const StyleCard: React.FC<{ style: CreatorStyle; onOpen: (s: CreatorStyle) => void; compact?: boolean }> = ({ style, onOpen, compact }) => {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [hover, setHover] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const poster = styleMediaUrl(style.media.poster);
  const loop = styleMediaUrl(style.media.loop);
  const tall = style.kind !== "long";
  // Play while on screen (or only on hover when the person prefers less motion).
  const playing = !!loop && (reducedMotion() ? hover : visible || hover);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting && e.intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing) void v.play().catch(() => undefined);
    else v.pause();
  }, [playing]);

  const details = (
    <>
      {style.blurb && <p className="text-[12px] leading-snug text-fg">{style.blurb}</p>}
      {style.cues && (
        <p className="mt-1 text-[11px] text-fg-2">
          <span className="font-medium text-fg-3">Best for:</span> {style.cues}
        </p>
      )}
      {measuredLine(style.measured) && <p className="mt-1 text-[11px] text-fg-muted">{measuredLine(style.measured)}</p>}
    </>
  );

  return (
    <div
      ref={box}
      data-style-id={style.id}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="group relative flex min-w-0 flex-col overflow-visible rounded-xl border border-border bg-bg-1 text-left transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lg"
    >
      <button type="button" aria-label={`${style.name} style`} onClick={() => onOpen(style)}
        className="flex min-w-0 flex-col overflow-hidden rounded-t-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <div className={`relative w-full overflow-hidden bg-bg-3 ${tall ? "aspect-[4/5]" : "aspect-video"}`}>
          {poster ? (
            <img src={poster} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-accent/20 via-bg-2 to-bg-3 text-fg-muted">
              <Sparkles size={28} aria-hidden />
            </div>
          )}
          {loop && (
            <video
              ref={video}
              src={playing || video.current?.src ? loop : undefined}
              poster={poster}
              muted
              loop
              playsInline
              preload="none"
              data-loop
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${playing ? "opacity-100" : "opacity-0"}`}
            />
          )}
          <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
            {KIND_LABEL[style.kind] ?? style.kind}
          </span>
          {style.media.live && (
            <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
              <PlayCircle size={11} aria-hidden /> Live
            </span>
          )}
        </div>
      </button>
      <div className="relative flex min-w-0 items-start gap-1 px-3 pb-2.5 pt-2">
        {!expanded && (style.blurb || style.cues) && (
          // Hover popover (pointer devices only): just above the title, over the bottom of the preview.
          <div role="tooltip" data-testid="style-popover"
            className="pointer-events-none absolute inset-x-2 bottom-full z-20 mb-1 hidden translate-y-1 rounded-lg border border-border bg-bg-1 p-2.5 opacity-0 shadow-xl transition duration-150 group-hover:translate-y-0 group-hover:opacity-100 [@media(hover:hover)]:block">
            {details}
          </div>
        )}
        <button type="button" onClick={() => onOpen(style)} className="min-w-0 flex-1 text-left" tabIndex={-1}>
          <span className="block truncate text-[13px] font-semibold text-fg">{style.name}</span>
          {style.archetype && <span className="block truncate text-[11px] font-medium text-accent" title="Script skeleton">{archetypeLabel(style.archetype)}</span>}
          {!compact && measuredLine(style.measured, true) && (
            <span className="block truncate font-mono text-[10px] text-fg-muted" title={`Measured from the original reel: ${measuredLine(style.measured)}`}>
              {measuredLine(style.measured, true)}
            </span>
          )}
          {!compact && (style.tags?.length ?? 0) > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1">
              {style.tags!.slice(0, 3).map((t) => (
                <span key={t} className="rounded-full bg-bg-3 px-1.5 py-0.5 text-[10px] text-fg-2">{t}</span>
              ))}
            </span>
          )}
        </button>
        {(style.blurb || style.cues) && (
          <button type="button" aria-expanded={expanded} aria-label={expanded ? `Hide description of ${style.name}` : `Show description of ${style.name}`}
            onClick={() => setExpanded((e) => !e)}
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${expanded ? "bg-accent/15 text-accent" : "text-fg-muted hover:bg-bg-2 hover:text-fg"}`}>
            <Info size={13} aria-hidden />
          </button>
        )}
      </div>
      {expanded && <div className="border-t border-border px-3 py-2" data-testid="style-description">{details}</div>}
    </div>
  );
};
