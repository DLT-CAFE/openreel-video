// DLT Cafe: Premiere-style rulers and guides for the player. The rulers run along the top and left of
// the view (not over the video) in project pixels, with 0 at the frame's edge. Drag from the top ruler
// for a horizontal guide, from the left ruler for a vertical one; drag a guide to move it, back onto
// a ruler to remove it. Right-click a ruler to clear all guides. Guides are kept per project and are
// never drawn into the export.
import React from "react";

export const RULER_SIZE = 20;

interface Guide {
  id: string;
  /** "x": vertical line at x; "y": horizontal line at y. Project pixels. */
  axis: "x" | "y";
  pos: number;
}

interface FrameBox {
  /** Frame position in the area's content coordinates. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** The area's scroll offset and visible size. */
  sl: number;
  st: number;
  areaW: number;
  areaH: number;
}

const key = (projectId: string) => `dltcafe.preview.guides.${projectId}`;

function loadGuides(projectId: string): Guide[] {
  try {
    const raw = localStorage.getItem(key(projectId));
    const v = raw ? (JSON.parse(raw) as Guide[]) : [];
    return Array.isArray(v) ? v.filter((g) => (g.axis === "x" || g.axis === "y") && Number.isFinite(g.pos)) : [];
  } catch {
    return [];
  }
}

function useFrameBox(areaRef: React.RefObject<HTMLElement | null>, frameRef: React.RefObject<HTMLElement | null>): FrameBox | null {
  const [box, setBox] = React.useState<FrameBox | null>(null);
  // Passive effect: the parent's refs are attached by now (a layout effect here runs first).
  React.useEffect(() => {
    const area = areaRef.current;
    const frame = frameRef.current;
    if (!area || !frame) return;
    const measure = () => {
      const a = area.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      setBox((prev) => {
        const next: FrameBox = {
          left: f.left - a.left + area.scrollLeft,
          top: f.top - a.top + area.scrollTop,
          width: f.width,
          height: f.height,
          sl: area.scrollLeft,
          st: area.scrollTop,
          areaW: area.clientWidth,
          areaH: area.clientHeight,
        };
        const same = prev && (Object.keys(next) as Array<keyof FrameBox>).every((k) => Math.abs(prev[k] - next[k]) < 0.5);
        return same ? prev : next;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(area);
    ro.observe(frame);
    area.addEventListener("scroll", measure, { passive: true });
    // The frame animates size (transition-all); re-measure for a moment after changes.
    const t = window.setInterval(measure, 250);
    return () => {
      ro.disconnect();
      area.removeEventListener("scroll", measure);
      window.clearInterval(t);
    };
  }, [areaRef, frameRef]);
  return box;
}

function niceStep(pxPerUnit: number): number {
  // Smallest step (in project px) whose ticks are at least 8 screen px apart.
  for (const s of [5, 10, 25, 50, 100, 250, 500, 1000, 2500]) if (s * pxPerUnit >= 8) return s;
  return 5000;
}

export function ViewRulers({
  areaRef,
  frameRef,
  projectId,
  width,
  height,
}: {
  areaRef: React.RefObject<HTMLElement | null>;
  frameRef: React.RefObject<HTMLElement | null>;
  projectId: string;
  width: number;
  height: number;
}): React.JSX.Element | null {
  const box = useFrameBox(areaRef, frameRef);
  const [guides, setGuides] = React.useState<Guide[]>(() => loadGuides(projectId));
  const [drag, setDrag] = React.useState<{ id: string; axis: "x" | "y"; pos: number; overRuler: boolean } | null>(null);

  React.useEffect(() => setGuides(loadGuides(projectId)), [projectId]);
  React.useEffect(() => {
    try {
      localStorage.setItem(key(projectId), JSON.stringify(guides));
    } catch {
      /* ignore */
    }
  }, [guides, projectId]);

  const area = areaRef.current;
  if (!box || !area || box.width <= 0) return null;
  const scale = box.width / width; // screen px per project px
  const { areaW, areaH, sl, st } = box;

  // Convert a pointer event to project pixels on an axis.
  const toProject = (axis: "x" | "y", e: React.PointerEvent | PointerEvent) => {
    const a = area.getBoundingClientRect();
    const screen = axis === "x" ? e.clientX - a.left + sl - box.left : e.clientY - a.top + st - box.top;
    return Math.round(screen / scale);
  };
  const isOverRuler = (axis: "x" | "y", e: PointerEvent) => {
    const a = area.getBoundingClientRect();
    return axis === "x" ? e.clientX - a.left < RULER_SIZE : e.clientY - a.top < RULER_SIZE;
  };

  const startDrag = (axis: "x" | "y", existing: Guide | null, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const id = existing?.id ?? `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setDrag({ id, axis, pos: existing?.pos ?? toProject(axis, e), overRuler: !existing });
    const move = (ev: PointerEvent) => setDrag({ id, axis, pos: toProject(axis, ev), overRuler: isOverRuler(axis, ev) });
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const pos = toProject(axis, ev);
      const remove = isOverRuler(axis, ev);
      setGuides((gs) => {
        const rest = gs.filter((g) => g.id !== id);
        return remove ? rest : [...rest, { id, axis, pos }];
      });
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const clearAll = (e: React.MouseEvent) => {
    e.preventDefault();
    if (guides.length) setGuides([]);
  };

  const ticks = (axis: "x" | "y") => {
    const step = niceStep(scale);
    const major = step * (step >= 100 ? 5 : 10);
    const origin = axis === "x" ? box.left - sl : box.top - st; // screen offset of project 0 inside the view
    const length = axis === "x" ? areaW : areaH;
    const first = Math.ceil((RULER_SIZE - origin) / scale / step) * step;
    const last = Math.floor((length - origin) / scale / step) * step;
    const out: React.JSX.Element[] = [];
    for (let v = first; v <= last; v += step) {
      const p = origin + v * scale;
      const isMajor = v % major === 0;
      const inFrame = v >= 0 && v <= (axis === "x" ? width : height);
      out.push(
        axis === "x" ? (
          <span key={v} className="absolute bottom-0" style={{ left: p }}>
            <span className={`absolute bottom-0 w-px ${inFrame ? "bg-fg-2" : "bg-fg-muted opacity-60"} ${isMajor ? "h-2.5" : "h-1"}`} />
            {isMajor ? <span className={`absolute left-0.5 top-0.5 ${inFrame ? "text-fg-2" : "text-fg-muted"}`}>{v}</span> : null}
          </span>
        ) : (
          <span key={v} className="absolute right-0" style={{ top: p }}>
            <span className={`absolute right-0 h-px ${inFrame ? "bg-fg-2" : "bg-fg-muted opacity-60"} ${isMajor ? "w-2.5" : "w-1"}`} />
            {isMajor ? (
              <span className={`absolute left-[3px] top-0.5 [writing-mode:vertical-rl] rotate-180 ${inFrame ? "text-fg-2" : "text-fg-muted"}`}>{v}</span>
            ) : null}
          </span>
        ),
      );
    }
    return out;
  };

  const shown: Guide[] = drag
    ? [...guides.filter((g) => g.id !== drag.id), { id: drag.id, axis: drag.axis, pos: drag.pos }]
    : guides;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 select-none text-[9px] leading-none" style={{ left: sl, top: st, width: areaW, height: areaH }}>
      {/* Guides */}
      {shown.map((g) => {
        const isDragging = drag?.id === g.id;
        const p = (g.axis === "x" ? box.left - sl : box.top - st) + g.pos * scale;
        const removing = isDragging && drag?.overRuler;
        const line = removing ? "bg-fg-muted opacity-50" : "bg-[#22d3ee]";
        return g.axis === "x" ? (
          <div
            key={g.id}
            className="pointer-events-auto absolute top-0 bottom-0 -ml-[3px] w-[7px] cursor-col-resize"
            style={{ left: p }}
            onPointerDown={(e) => startDrag("x", g, e)}
            title={`Vertical guide at ${g.pos}px — drag to the ruler to remove`}
          >
            <span className={`absolute inset-y-0 left-[3px] w-px ${line}`} />
            {isDragging ? <span className="absolute left-2 top-6 rounded bg-black/75 px-1 py-0.5 text-white">{removing ? "Remove" : `x ${g.pos}`}</span> : null}
          </div>
        ) : (
          <div
            key={g.id}
            className="pointer-events-auto absolute left-0 right-0 -mt-[3px] h-[7px] cursor-row-resize"
            style={{ top: p }}
            onPointerDown={(e) => startDrag("y", g, e)}
            title={`Horizontal guide at ${g.pos}px — drag to the ruler to remove`}
          >
            <span className={`absolute inset-x-0 top-[3px] h-px ${line}`} />
            {isDragging ? <span className="absolute left-6 top-2 rounded bg-black/75 px-1 py-0.5 text-white">{removing ? "Remove" : `y ${g.pos}`}</span> : null}
          </div>
        );
      })}

      {/* Top ruler: drag down for a horizontal guide */}
      <div
        aria-label="Horizontal ruler — drag down to add a guide"
        className="pointer-events-auto absolute left-0 right-0 top-0 cursor-s-resize overflow-hidden border-b border-border bg-bg-1"
        style={{ height: RULER_SIZE }}
        onPointerDown={(e) => startDrag("y", null, e)}
        onContextMenu={clearAll}
        title="Drag down for a horizontal guide · right-click to clear guides"
      >
        <span className="absolute inset-y-0 bg-accent/10" style={{ left: box.left - sl, width: box.width }} />
        {ticks("x")}
      </div>
      {/* Left ruler: drag right for a vertical guide */}
      <div
        aria-label="Vertical ruler — drag right to add a guide"
        className="pointer-events-auto absolute bottom-0 left-0 top-0 cursor-e-resize overflow-hidden border-r border-border bg-bg-1"
        style={{ width: RULER_SIZE }}
        onPointerDown={(e) => startDrag("x", null, e)}
        onContextMenu={clearAll}
        title="Drag right for a vertical guide · right-click to clear guides"
      >
        <span className="absolute inset-x-0 bg-accent/10" style={{ top: box.top - st, height: box.height }} />
        {ticks("y")}
      </div>
      {/* Corner */}
      <div
        className="pointer-events-auto absolute left-0 top-0 border-b border-r border-border bg-bg-1"
        style={{ width: RULER_SIZE, height: RULER_SIZE }}
        onContextMenu={clearAll}
        title={guides.length ? "Right-click to clear guides" : undefined}
      />
    </div>
  );
}
