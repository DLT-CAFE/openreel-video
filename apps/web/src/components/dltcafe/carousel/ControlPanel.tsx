// DLT Cafe: the control panel for one slide: its parts (data-edit marks on live slides,
// plan.json fields on static ones) as fields. Every change is one undoable step on disk.
import React, { useEffect, useState } from "react";
import { AlertTriangle, Copy, Image as ImageIcon } from "lucide-react";
import { contrastWarning, type SlidePart } from "@openreel/carousel";
import { useCarouselStore } from "../../../services/dltcafe/carousel";
import { MediaPicker } from "./MediaPicker";

const GROUPS: Array<{ id: SlidePart["group"]; label: string }> = [
  { id: "text", label: "Text" },
  { id: "media", label: "Media" },
  { id: "data", label: "Numbers & chart" },
  { id: "timing", label: "Timing" },
  { id: "colour", label: "Colours" },
  { id: "layout", label: "Layout" },
];

const field = "w-full rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] focus:border-accent focus:outline-none";

const TextField: React.FC<{ part: SlidePart; onSave: (v: string | number | null, everywhere?: boolean) => void }> = ({ part, onSave }) => {
  const [v, setV] = useState(String(part.value ?? ""));
  useEffect(() => setV(String(part.value ?? "")), [part.value]);
  const dirty = v !== String(part.value ?? "");
  const commit = () => dirty && onSave(part.type === "number" || part.type === "time" ? (v === "" ? null : Number(v)) : v);
  const multi = part.type === "longtext" || part.type === "data";
  return (
    <div className="flex flex-col gap-1">
      {multi ? (
        <textarea value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} rows={part.type === "data" ? 8 : 3} readOnly={part.readOnly}
          className={`${field} ${part.type === "data" ? "font-mono text-[11px]" : ""}`} />
      ) : (
        <input value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} readOnly={part.readOnly}
          type={part.type === "number" || part.type === "time" ? "number" : "text"} min={part.min} max={part.max} step={part.step ?? (part.type === "time" ? 0.05 : undefined)} className={field} />
      )}
      {part.scope === "slide" && (part.type === "text" || part.type === "longtext") && !part.readOnly && (
        <button type="button" onClick={() => onSave(v, true)} className="inline-flex items-center gap-1 self-end text-[11px] text-fg-muted hover:text-accent" title="Set this on every slide that has this field">
          <Copy size={11} /> Replace everywhere
        </button>
      )}
      {part.readOnly && <span className="text-[11px] text-fg-muted">Holds other markup: edit it in Advanced.</span>}
    </div>
  );
};

const ColourField: React.FC<{ part: SlidePart; options: string[]; against?: string; onSave: (v: string) => void }> = ({ part, options, against, onSave }) => {
  const warn = part.value && against ? contrastWarning(String(part.value), against) : null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1.5">
        {options.map((hex) => (
          <button key={hex} type="button" title={hex} onClick={() => onSave(hex)} aria-pressed={String(part.value).toLowerCase() === hex.toLowerCase()}
            className={`h-6 w-6 rounded-md border ${String(part.value).toLowerCase() === hex.toLowerCase() ? "ring-2 ring-accent ring-offset-1 ring-offset-bg-1" : "border-border"}`} style={{ background: hex }} />
        ))}
        {!options.length && <span className="text-[11px] text-fg-muted">No brand colours to pick from.</span>}
      </div>
      {warn && <span className="flex items-center gap-1 text-[11px] text-amber-500"><AlertTriangle size={11} /> {warn}</span>}
    </div>
  );
};

export const ControlPanel: React.FC = () => {
  const parts = useCarouselStore((s) => s.parts);
  const view = useCarouselStore((s) => s.view);
  const setPart = useCarouselStore((s) => s.setPart);
  const setMedia = useCarouselStore((s) => s.setMedia);
  const [picker, setPicker] = useState<SlidePart | null>(null);
  if (!view) return null;
  if (!parts) return <p className="p-3 text-[12px] text-fg-muted">Loading fields…</p>;
  const byKey = new Map(parts.parts.map((p) => [p.key, p]));
  // The colour a colour field is read against (for the contrast warning).
  const againstOf = (key: string): string | undefined => {
    const v = (k: string) => (byKey.get(k)?.value as string) || undefined;
    if (key === "color:paper") return v("color:hero");
    if (key === "color:ink") return v("color:accent");
    if (key === "color:text") return v("color:background");
    if (key === "color:accent" && view.doc.engine === "static") return v("color:background");
    return undefined;
  };
  return (
    <div className="flex flex-col gap-4 p-3">
      {parts.warnings.map((w) => (
        <p key={w} className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-600 dark:text-amber-400"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}</p>
      ))}
      {GROUPS.map((g) => {
        const list = parts.parts.filter((p) => p.group === g.id);
        if (!list.length) return null;
        return (
          <section key={g.id} className="flex flex-col gap-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{g.label}</h4>
            {list.map((p) => (
              <label key={p.key} className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-[12px] font-medium">
                  {p.label}
                  {p.scope === "carousel" && <span className="rounded bg-bg-3 px-1 text-[10px] font-normal text-fg-muted">all slides</span>}
                </span>
                {p.type === "color" ? (
                  <ColourField part={p} options={p.options ? (p.options as string[]) : parts.colourOptions} against={againstOf(p.key)} onSave={(v) => void setPart(p.key, v)} />
                ) : p.type === "duration" ? (
                  <div className="flex gap-1.5">
                    {[4, 6, 8].map((n) => (
                      <button key={n} type="button" onClick={() => void setPart(p.key, n)} aria-pressed={p.value === n}
                        className={`h-7 rounded-md border px-2.5 text-[12px] ${p.value === n ? "border-accent bg-accent/10 text-accent" : "border-border hover:bg-bg-2"}`}>{n} s</button>
                    ))}
                    <span className="self-center text-[11px] text-fg-muted">whole bars at 120 BPM</span>
                  </div>
                ) : p.type === "image" || p.type === "video" ? (
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-2" title={String(p.value ?? "")}>{String(p.value || "—").split("/").pop()}</span>
                    <button type="button" onClick={() => setPicker(p)} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] hover:bg-bg-2"><ImageIcon size={13} /> Replace</button>
                    {p.value && p.source === "plan" && <button type="button" onClick={() => void setPart(p.key, null)} className="text-[11px] text-fg-muted hover:text-red-500">Clear</button>}
                  </div>
                ) : (
                  <TextField part={p} onSave={(v, everywhere) => void setPart(p.key, v, everywhere)} />
                )}
              </label>
            ))}
          </section>
        );
      })}
      {picker && (
        <MediaPicker brand={view.doc.brand} accept={picker.type === "video" ? "video" : view.doc.engine === "static" ? "image" : "any"} onClose={() => setPicker(null)}
          onPick={(path) => { const slot = picker.key; setPicker(null); void setMedia(path, slot); }} />
      )}
    </div>
  );
};
