// DLT Cafe: the carousel studio. Slide strip (drag to reorder, copy, delete), a large
// canvas (drop an image or video on it to put it in the slide's slot), and a panel with
// the slide's fields, its review notes, the post caption and its code. Changes go to the
// carousel-studio run folder on disk, each one undoable; the agent sees and makes the same
// changes over MCP, and this screen picks them up.
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, Bot, Copy, Download, Loader2, MessageSquare, Play, Redo2, Smartphone, SlidersHorizontal, Code2, Trash2, Undo2, Upload, X, FileText,
} from "lucide-react";
import { normalizeReview } from "@openreel/review";
import { ventureName } from "@openreel/carousel";
import { api, useCarouselStore, type DocView } from "../../../services/dltcafe/carousel";
import { toast } from "../../../stores/notification-store";
import { SlideView, type SlideMode } from "./SlideView";
import { ControlPanel } from "./ControlPanel";
import { SlideNotes } from "./SlideNotes";
import { CodeTab } from "./CodeTab";
import { PhonePreview } from "./PhonePreview";
import { pathOfFile } from "./MediaPicker";
import { AgentChat } from "../agents/AgentChat";
import { DRAG_STYLE, NO_DRAG_STYLE } from "../../editor/shell/editor-chrome";

const DESKTOP = typeof window !== "undefined" && window.openreel?.platform === "desktop";

type Tab = "edit" | "notes" | "post" | "code";

const PostTab: React.FC = () => {
  const view = useCarouselStore((s) => s.view)!;
  const patch = useCarouselStore((s) => s.patch);
  const exportAll = useCarouselStore((s) => s.exportAll);
  const [caption, setCaption] = useState(view.doc.caption ?? "");
  const [tags, setTags] = useState((view.doc.hashtags ?? []).join(" "));
  useEffect(() => {
    setCaption(view.doc.caption ?? "");
    setTags((view.doc.hashtags ?? []).join(" "));
  }, [view.doc.caption, view.doc.hashtags]);
  const save = () => patch({ caption, hashtags: tags.split(/[\s,]+/).map((t) => t.replace(/^#/, "")).filter(Boolean) });
  return (
    <div className="flex flex-col gap-3 p-3">
      <label className="flex flex-col gap-1 text-[12px] font-medium">Caption
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={save} rows={6} className="rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] font-normal focus:border-accent focus:outline-none" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-medium">Hashtags
        <input value={tags} onChange={(e) => setTags(e.target.value)} onBlur={save} placeholder="design motion carousel" className="h-8 rounded-md border border-border bg-bg px-2 text-[12px] font-normal" />
      </label>
      <div className="rounded-md bg-bg-2 p-2 text-[11px] text-fg-2">Export writes <span className="font-mono">01.mp4, 02.png…</span> and <span className="font-mono">caption.txt</span> to<br /><span className="break-all font-mono">{view.exportDir}</span></div>
      <button type="button" onClick={async () => {
        const r = await exportAll(view.warnings.length > 0 && confirm(`${view.warnings.join("\n")}\n\nExport anyway (slides without a render are left out)?`));
        if (r) toast.success("Exported", `${r.files.length} files in ${r.dir}`);
      }} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-accent text-[12px] font-medium text-white"><Download size={13} /> Export</button>
    </div>
  );
};

export const CarouselStudio: React.FC = () => {
  const view = useCarouselStore((s) => s.view);
  const selected = useCarouselStore((s) => s.selected);
  const rev = useCarouselStore((s) => s.rev);
  const busy = useCarouselStore((s) => s.busy);
  const error = useCarouselStore((s) => s.error);
  const job = useCarouselStore((s) => s.activeJob);
  const store = useCarouselStore.getState;
  const [tab, setTab] = useState<Tab>("edit");
  const [mode, setMode] = useState<SlideMode>("live");
  const [phone, setPhone] = useState(false);
  const [chat, setChat] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState(false);
  const seen = useRef("");

  // Pick up changes made elsewhere (the agent over MCP, another window).
  useEffect(() => {
    if (!view) return;
    seen.current = `${view.doc.updatedAt}|${view.history.undo.length}|${view.history.redo.length}`;
    const t = setInterval(async () => {
      if (document.hidden || store().busy) return;
      try {
        const v = await api<DocView>("GET", `runs/${view.key}`);
        const sig = `${v.doc.updatedAt}|${v.history.undo.length}|${v.history.redo.length}`;
        if (sig !== seen.current) {
          seen.current = sig;
          await store().refresh();
        }
      } catch {
        // offline for a moment
      }
    }, 3000);
    return () => clearInterval(t);
  }, [view?.key, view?.doc.updatedAt, view?.history.undo.length, view?.history.redo.length, store]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (typing || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      void store().undo(e.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDropHint(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    const p = pathOfFile(f);
    if (!p) {
      toast.error("Drop needs the desktop app", "In the browser, use Replace in the panel and pick from the brand's photos or type a path.");
      return;
    }
    if (await store().setMedia(p)) toast.success("Placed", `${f.name} is on this slide.`);
  }, [store]);

  if (!view) return null;
  const { doc } = view;
  const slide = doc.slides.find((s) => s.id === selected) ?? doc.slides[0];
  const review = normalizeReview(doc.review ?? {});
  const notesOn = (id: string) => review.notes.filter((n) => n.clipId === id && n.status === "open").length;
  const renderingIds = job?.status === "running" ? new Set(job.slideIds ?? []) : new Set<string>();

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-bg text-fg" data-testid="carousel-studio">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg-1 px-3" style={DESKTOP ? { ...DRAG_STYLE, paddingLeft: 84 } : undefined}>
        <button style={NO_DRAG_STYLE} type="button" onClick={() => store().close()} aria-label="Back" className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2"><ArrowLeft size={16} /></button>
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold">{doc.name}</div>
          <div className="truncate text-[11px] text-fg-muted">{doc.brand ? ventureName(doc.brand) : "No brand"} · {doc.engine === "live" ? `live · ${doc.theme ?? "house"}` : doc.style} · {doc.slides.length} slides · {doc.aspect}</div>
        </div>
        <span className="flex-1" />
        <div className="flex items-center gap-2" style={NO_DRAG_STYLE}>
        {busy && <span className="flex items-center gap-1 text-[11px] text-fg-muted"><Loader2 size={12} className="animate-spin" />{busy}…</span>}
        <button type="button" title={view.history.undo.length ? `Undo ${view.history.undo.at(-1)}` : "Nothing to undo"} disabled={!view.history.undo.length} onClick={() => void store().undo()} className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2 disabled:opacity-30"><Undo2 size={15} /></button>
        <button type="button" title={view.history.redo.length ? `Redo ${view.history.redo.at(-1)}` : "Nothing to redo"} disabled={!view.history.redo.length} onClick={() => void store().undo(true)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2 disabled:opacity-30"><Redo2 size={15} /></button>
        <div className="mx-1 flex rounded-md border border-border p-0.5 text-[12px]">
          {(["live", "render"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded px-2 py-0.5 ${mode === m ? "bg-bg-3 font-medium" : "text-fg-2"}`}>{m === "live" ? "Live" : "Render"}</button>
          ))}
        </div>
        <button type="button" onClick={() => setPhone(true)} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-[12px] hover:bg-bg-2"><Smartphone size={14} /> Phone</button>
        <button type="button" onClick={() => setChat((c) => !c)} aria-pressed={chat} className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] ${chat ? "border-accent bg-accent/10 text-accent" : "border-border hover:bg-bg-2"}`}><MessageSquare size={14} /> Chat</button>
        <button type="button" disabled={job?.status === "running"} onClick={() => void store().render(doc.slides.filter((s) => s.stale || !s.source).map((s) => s.id).length ? doc.slides.filter((s) => s.stale || !s.source).map((s) => s.id) : undefined)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[12px] font-medium text-white disabled:opacity-50">
          {job?.status === "running" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
          {job?.status === "running" ? "Rendering…" : doc.slides.some((s) => s.stale || !s.source) ? `Render changed (${doc.slides.filter((s) => s.stale || !s.source).length})` : "Render all"}
        </button>
        </div>
      </header>

      {(error || doc.brief?.status === "waiting") && (
        <div className="flex flex-col gap-1 border-b border-border px-3 py-2 text-[12px]">
          {error && <p className="flex items-center gap-1.5 text-red-500"><AlertTriangle size={13} /> {error}<button type="button" className="ml-auto" onClick={() => useCarouselStore.setState({ error: null })}><X size={13} /></button></p>}
          {doc.brief?.status === "waiting" && (
            <p className="flex items-center gap-1.5 text-fg-2"><Bot size={13} className="text-accent" /> Waiting for the agent to write the slides about “{doc.brief.topic}”. Ask in chat: <span className="font-mono text-[11px]">write the carousel {doc.id}</span></p>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* slide strip */}
        <aside className="flex w-40 shrink-0 flex-col gap-2 overflow-y-auto border-r border-border bg-bg-1 p-2" aria-label="Slides">
          {doc.slides.map((s, i) => (
            <div key={s.id} draggable onDragStart={() => setDragId(s.id)} onDragEnd={() => setDragId(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!dragId || dragId === s.id) return;
                const ids = doc.slides.map((x) => x.id).filter((id) => id !== dragId);
                ids.splice(ids.indexOf(s.id) + (doc.slides.findIndex((x) => x.id === dragId) < i ? 1 : 0), 0, dragId);
                void store().reorder(ids);
              }}
              className={`group relative cursor-pointer rounded-md border-2 ${s.id === slide?.id ? "border-accent" : "border-transparent hover:border-border"} ${dragId === s.id ? "opacity-40" : ""}`}
              onClick={() => void store().select(s.id)}>
              <SlideView doc={doc} runKey={view.key} slide={s} mode="render" rev={rev} thumb className="w-full rounded" />
              <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{i + 1}</span>
              {s.stale && <span className="absolute right-1 top-1 rounded bg-amber-500 px-1 text-[9px] font-medium text-black">changed</span>}
              {renderingIds.has(s.id) && <span className="absolute inset-0 grid place-items-center bg-black/40"><Loader2 size={16} className="animate-spin text-white" /></span>}
              {notesOn(s.id) > 0 && <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded bg-accent px-1 text-[9px] text-white"><MessageSquare size={9} />{notesOn(s.id)}</span>}
              <div className="absolute bottom-1 left-1 hidden gap-1 group-hover:flex">
                <button type="button" title="Duplicate" onClick={(e) => { e.stopPropagation(); void store().duplicate(s.id); }} className="grid h-5 w-5 place-items-center rounded bg-black/60 text-white"><Copy size={10} /></button>
                <button type="button" title="Delete" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete slide ${i + 1}? (Undo brings it back.)`)) void store().remove(s.id); }} className="grid h-5 w-5 place-items-center rounded bg-black/60 text-white"><Trash2 size={10} /></button>
              </div>
            </div>
          ))}
          {view.warnings.length > 0 && <div className="mt-1 text-[10px] text-fg-muted">{view.warnings.map((w) => <p key={w}>{w}</p>)}</div>}
        </aside>

        {/* canvas */}
        <main className="relative grid min-w-0 flex-1 place-items-center overflow-hidden bg-bg-2 p-6"
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropHint(true); } }}
          onDragLeave={() => setDropHint(false)} onDrop={onDrop}>
          {slide && <SlideView doc={doc} runKey={view.key} slide={slide} mode={mode} rev={rev} className="h-full max-h-full max-w-full rounded-lg shadow-xl" />}
          {dropHint && <div className="pointer-events-none absolute inset-4 grid place-items-center rounded-xl border-2 border-dashed border-accent bg-accent/10 text-[13px] font-medium text-accent"><span className="flex items-center gap-2"><Upload size={16} /> Drop to put it in this slide's {doc.engine === "static" ? "background" : "media slot"}</span></div>}
          {slide && mode === "render" && !slide.source && <p className="absolute bottom-3 text-[11px] text-fg-muted">This slide has no render yet: press Render, or switch to Live.</p>}
        </main>

        {/* panel */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-border bg-bg-1">
          <div className="flex border-b border-border text-[12px]">
            {([["edit", "Edit", SlidersHorizontal], ["notes", "Notes", MessageSquare], ["post", "Post", FileText], ["code", "Advanced", Code2]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`flex flex-1 items-center justify-center gap-1 py-2 ${tab === id ? "border-b-2 border-accent font-medium" : "text-fg-2"}`}>
                <Icon size={13} /> {label}{id === "notes" && review.notes.some((n) => n.status === "open") ? ` (${review.notes.filter((n) => n.status === "open").length})` : ""}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "edit" && <ControlPanel />}
            {tab === "notes" && <SlideNotes />}
            {tab === "post" && <PostTab />}
            {tab === "code" && <CodeTab />}
          </div>
        </aside>
        {chat && <AgentChat onClose={() => setChat(false)} />}
      </div>
      {phone && <PhonePreview view={view} rev={rev} onClose={() => setPhone(false)} />}
    </div>
  );
};

/** Mounted once at the app root: shows the studio while a carousel is open. */
export const CarouselHost: React.FC = () => {
  const open = useCarouselStore((s) => Boolean(s.view));
  return open ? <CarouselStudio /> : null;
};
