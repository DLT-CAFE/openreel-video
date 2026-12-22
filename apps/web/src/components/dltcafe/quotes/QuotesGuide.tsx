// DLT Cafe: the Quotes guide overlay. Dims the studio, spotlights the control the current step
// is about and shows a card beside it with Back / Next. It opens by itself the first time a
// creator reaches each screen, and from the Guide button any time after.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { GUIDE_SEEN_KEY, GUIDE_STEPS, placeCard, type GuideScreen, type GuideStep, type Rect } from "../../../services/dltcafe/quotes/quotes-guide";

const PAD = 6;
const find = (target?: string): HTMLElement | null => (target ? document.querySelector<HTMLElement>(`[data-guide="${target}"]`) : null);
const seen = (screen: GuideScreen) => { try { return localStorage.getItem(GUIDE_SEEN_KEY(screen)) === "1"; } catch { return true; } };
const markSeen = (screen: GuideScreen) => { try { localStorage.setItem(GUIDE_SEEN_KEY(screen), "1"); } catch { /* private mode */ } };

/** Runs the guide for one screen. `open` is controlled; first visits open it by themselves. */
export const QuotesGuide: React.FC<{ screen: GuideScreen; open: boolean; onOpenChange: (open: boolean) => void }> = ({ screen, open, onOpenChange }) => {
  const [steps, setSteps] = useState<readonly GuideStep[]>([]);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);

  // First visit to this screen: wait for it to draw, then start.
  useEffect(() => {
    if (open || seen(screen)) return;
    const t = setTimeout(() => onOpenChange(true), 700);
    return () => clearTimeout(t);
  }, [screen, open, onOpenChange]);

  // Only the steps whose control is on screen right now.
  useEffect(() => {
    if (!open) { setSteps([]); return; }
    setSteps(GUIDE_STEPS[screen].filter((s) => !s.target || find(s.target)));
    setIndex(0);
  }, [open, screen]);

  const close = useCallback(() => { markSeen(screen); onOpenChange(false); }, [screen, onOpenChange]);
  const step = steps[index];

  useEffect(() => {
    if (!open || !step) return;
    find(step.target)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [open, step]);

  // Follow the control while it scrolls into view or the window changes size.
  useEffect(() => {
    if (!open || !step) return;
    let raf = 0;
    let last = "";
    const tick = () => {
      const el = find(step.target);
      const r = el?.getBoundingClientRect();
      const next = r ? { left: r.left - PAD, top: r.top - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } : null;
      const key = next ? `${next.left},${next.top},${next.width},${next.height}` : "none";
      if (key !== last) { last = key; setRect(next); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [open, step]);

  useLayoutEffect(() => {
    if (!open || !card.current) return;
    const { width, height } = card.current.getBoundingClientRect();
    const vis = rect && {
      left: Math.max(rect.left, 0), top: Math.max(rect.top, 0),
      width: Math.min(rect.left + rect.width, window.innerWidth) - Math.max(rect.left, 0),
      height: Math.min(rect.top + rect.height, window.innerHeight) - Math.max(rect.top, 0),
    };
    setCardPos(placeCard(vis, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
    // `step` is a dependency: a step with no control (the welcome card) leaves rect at null and
    // index at 0, so without it the card was never placed and stayed hidden behind the dimmer.
  }, [open, rect, index, step]);

  useEffect(() => { if (!open) setCardPos(null); }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); if (index < steps.length - 1) setIndex(index + 1); else close(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); setIndex(Math.max(0, index - 1)); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, index, steps.length, close]);

  if (!open || !step) return null;
  const last = index === steps.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-[90]" data-testid="quotes-guide" role="dialog" aria-modal="true" aria-label={`Guide: ${step.title}`}>
      {rect ? (
        <div className="pointer-events-none absolute rounded-lg transition-all duration-200 ease-out"
          style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, boxShadow: "0 0 0 2px var(--accent), 0 0 0 6px color-mix(in oklab, var(--accent) 30%, transparent), 0 0 0 9999px rgba(0,0,0,0.68)" }} />
      ) : (
        <div className="absolute inset-0 bg-black/[0.68]" />
      )}
      {/* Clicks outside the card do nothing, so the studio can't change under the guide. */}
      <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
      <div ref={card} className="absolute w-[320px] rounded-xl border border-border bg-bg-1 p-4 text-fg shadow-2xl"
        style={cardPos ?? { left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}>
        <div className="mb-1 flex items-start gap-2">
          <span className="mt-0.5 shrink-0 rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-white">{index + 1}/{steps.length}</span>
          <h3 className="flex-1 text-[14px] font-semibold leading-5">{step.title}</h3>
          <button type="button" onClick={close} aria-label="Close guide" className="-mr-1 -mt-1 grid h-6 w-6 place-items-center rounded-md text-fg-muted hover:bg-bg-2"><X size={14} /></button>
        </div>
        <p className="text-[12px] leading-[1.5] text-fg-2">{step.body}</p>
        <div className="mt-3 flex items-center gap-1">
          {steps.map((s, i) => (
            <button key={`${s.title}-${i}`} type="button" aria-label={`Step ${i + 1}`} onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-accent" : "w-1.5 bg-border hover:bg-fg-muted"}`} />
          ))}
          <span className="flex-1" />
          {index > 0 ? (
            <button type="button" onClick={() => setIndex(index - 1)} className="h-7 rounded-md px-2 text-[12px] text-fg-2 hover:bg-bg-2">Back</button>
          ) : (
            <button type="button" onClick={close} className="h-7 rounded-md px-2 text-[12px] text-fg-muted hover:bg-bg-2">Skip</button>
          )}
          <button type="button" onClick={() => (last ? close() : setIndex(index + 1))} data-testid="quotes-guide-next"
            className="h-7 rounded-md bg-accent px-3 text-[12px] font-medium text-white">{last ? "Done" : "Next"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
