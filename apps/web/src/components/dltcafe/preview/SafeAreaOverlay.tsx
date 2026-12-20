// DLT Cafe: preview guides for social posts. A toggleable overlay on the player: safe zones where
// each app's buttons and captions cover the video, crop boxes for how a post shows in a profile grid
// or feed, and pixel rulers in project units. Drawn over the canvas only, never into the export.
import React from "react";

export type SafeAreaTemplate =
  | "off"
  | "title"
  | "reels"
  | "tiktok"
  | "shorts"
  | "ig-grid"
  | "ig-feed";

interface Zone {
  /** Insets as fractions of the frame: what the app covers. */
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface TemplateDef {
  label: string;
  note: string;
  /** Platform UI covers these edges: keep text and faces inside. */
  zone?: Zone;
  /** How the post is cropped elsewhere (width / height), centred. */
  crop?: number;
}

// Values are the commonly published guides for a 1080x1920 frame, rounded:
// Instagram Reels 14% top / 35% bottom / 6% sides; TikTok ~8% top / ~23% bottom / right button rail;
// YouTube Shorts ~8% top / ~25% bottom / right button rail.
export const SAFE_AREA_TEMPLATES: Record<Exclude<SafeAreaTemplate, "off">, TemplateDef> = {
  title: { label: "Title & action safe", note: "Broadcast 90% action / 80% title", zone: undefined },
  reels: { label: "Instagram Reels", note: "Keep text inside the box", zone: { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 } },
  tiktok: { label: "TikTok", note: "Keep text inside the box", zone: { top: 0.08, bottom: 0.23, left: 0.06, right: 0.14 } },
  shorts: { label: "YouTube Shorts", note: "Keep text inside the box", zone: { top: 0.08, bottom: 0.25, left: 0.06, right: 0.15 } },
  "ig-grid": { label: "Instagram grid (3:4)", note: "What shows on the profile grid", crop: 3 / 4 },
  "ig-feed": { label: "Instagram feed (4:5)", note: "What shows in the feed", crop: 4 / 5 },
};

const STORAGE_KEY = "dltcafe.preview.guides";

export function useGuidePrefs(): {
  template: SafeAreaTemplate;
  setTemplate: (t: SafeAreaTemplate) => void;
  rulers: boolean;
  setRulers: (v: boolean) => void;
} {
  const [state, setState] = React.useState<{ template: SafeAreaTemplate; rulers: boolean }>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const v = JSON.parse(raw) as { template?: SafeAreaTemplate; rulers?: boolean };
        return { template: v.template && (v.template === "off" || v.template in SAFE_AREA_TEMPLATES) ? v.template : "off", rulers: !!v.rulers };
      }
    } catch {
      /* ignore */
    }
    return { template: "off", rulers: false };
  });
  React.useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [state]);
  return {
    template: state.template,
    setTemplate: (template) => setState((s) => ({ ...s, template })),
    rulers: state.rulers,
    setRulers: (rulers) => setState((s) => ({ ...s, rulers })),
  };
}

const shadow = "shadow-[0_0_1px_rgba(0,0,0,0.9)]";
const pct = (v: number) => `${v * 100}%`;

function Label({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`absolute max-w-[92%] truncate whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white/85 ${className}`}>
      {children}
    </span>
  );
}

export function SafeAreaOverlay({ template, width, height }: { template: SafeAreaTemplate; width: number; height: number }) {
  if (template === "off") return null;
  if (template === "title") {
    return (
      <div aria-label="Title and action safe margins" className="pointer-events-none absolute inset-0 z-20">
        <span className={`absolute inset-[5%] border border-dashed border-white/60 ${shadow}`} />
        <span className={`absolute inset-[10%] border border-white/75 ${shadow}`} />
        <Label className="left-[10%] top-[10%] rounded-tl-none">Title safe</Label>
      </div>
    );
  }
  const def = SAFE_AREA_TEMPLATES[template];
  if (def.crop) {
    // Largest box of the crop aspect that fits, centred.
    const frame = width / height;
    const w = def.crop < frame ? def.crop / frame : 1;
    const h = def.crop < frame ? 1 : frame / def.crop;
    const x = (1 - w) / 2;
    const y = (1 - h) / 2;
    return (
      <div aria-label={`${def.label} guide`} className="pointer-events-none absolute inset-0 z-20">
        <span className="absolute inset-x-0 top-0 bg-black/45" style={{ height: pct(y) }} />
        <span className="absolute inset-x-0 bottom-0 bg-black/45" style={{ height: pct(y) }} />
        <span className="absolute inset-y-0 left-0 bg-black/45" style={{ width: pct(x) }} />
        <span className="absolute inset-y-0 right-0 bg-black/45" style={{ width: pct(x) }} />
        <span className={`absolute border border-white/80 ${shadow}`} style={{ left: pct(x), top: pct(y), width: pct(w), height: pct(h) }} />
        <Label className="left-1 top-1">{def.label}</Label>
      </div>
    );
  }
  const z = def.zone!;
  return (
    <div aria-label={`${def.label} safe zone`} className="pointer-events-none absolute inset-0 z-20">
      <span className="absolute inset-x-0 top-0 bg-[rgba(255,70,70,0.22)]" style={{ height: pct(z.top) }} />
      <span className="absolute inset-x-0 bottom-0 bg-[rgba(255,70,70,0.22)]" style={{ height: pct(z.bottom) }} />
      <span className="absolute left-0 bg-[rgba(255,70,70,0.22)]" style={{ top: pct(z.top), bottom: pct(z.bottom), width: pct(z.left) }} />
      <span className="absolute right-0 bg-[rgba(255,70,70,0.22)]" style={{ top: pct(z.top), bottom: pct(z.bottom), width: pct(z.right) }} />
      <span
        className={`absolute border border-white/85 ${shadow}`}
        style={{ top: pct(z.top), bottom: pct(z.bottom), left: pct(z.left), right: pct(z.right) }}
      />
      <Label className="left-1 top-1">{def.label}</Label>
      <Label className="bottom-1 left-1 normal-case tracking-normal">{def.note}</Label>
    </div>
  );
}

/** Pixel rulers along the top and left edges, in project pixels. */
export function PreviewRulers({ width, height }: { width: number; height: number }) {
  const step = (size: number) => (size >= 3000 ? 200 : size >= 1500 ? 100 : 50);
  const ticks = (size: number) => {
    const s = step(size);
    const out: Array<{ at: number; major: boolean; label?: string }> = [];
    for (let v = 0; v <= size; v += s) out.push({ at: v / size, major: v % (s * 5) === 0, label: v % (s * 5) === 0 ? String(v) : undefined });
    return out;
  };
  const band = "bg-black/55 backdrop-blur-[1px]";
  return (
    <div aria-label="Rulers" className="pointer-events-none absolute inset-0 z-20 select-none text-[8px] leading-none text-white/80">
      <div className={`absolute left-0 right-0 top-0 h-4 ${band}`}>
        {ticks(width).map((t) => (
          <span key={t.at} className="absolute bottom-0" style={{ left: pct(t.at) }}>
            <span className={`absolute bottom-0 w-px bg-white/70 ${t.major ? "h-2.5" : "h-1.5"}`} />
            {t.label && t.at > 0 && t.at < 1 ? <span className="absolute left-0.5 top-0.5">{t.label}</span> : null}
          </span>
        ))}
      </div>
      <div className={`absolute bottom-0 left-0 top-0 w-4 ${band}`}>
        {ticks(height).map((t) => (
          <span key={t.at} className="absolute right-0" style={{ top: pct(t.at) }}>
            <span className={`absolute right-0 h-px bg-white/70 ${t.major ? "w-2.5" : "w-1.5"}`} />
            {t.label && t.at > 0 && t.at < 1 ? (
              <span className="absolute left-0.5 top-0.5 origin-top-left -rotate-90 translate-y-[calc(100%+2px)]">{t.label}</span>
            ) : null}
          </span>
        ))}
      </div>
      {/* Centre marks */}
      <span className="absolute left-1/2 top-4 h-2 w-px -translate-x-1/2 bg-accent" />
      <span className="absolute left-4 top-1/2 h-px w-2 -translate-y-1/2 bg-accent" />
    </div>
  );
}
