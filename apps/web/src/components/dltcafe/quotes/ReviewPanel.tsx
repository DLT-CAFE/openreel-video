// DLT Cafe: Quotes review. Every row of the batch as a grid of covers or a table, filters,
// batch actions that skip locked and approved rows and say which, and the row editor: live 4:5
// preview, script with phrase breaks and timing, spoken forms, caption, hashtags, notes, locks,
// placement, media, version history and two-stage approval.
import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, CheckCheck, Copy, LayoutGrid, Lock, RotateCcw, Rows3, Trash2, X, XCircle } from "lucide-react";
import {
  BACKGROUNDS, LOCKABLE, PRESENTER_MODES, isFinalApproved, shapeOf, isScriptApproved, readingTiming, scenesFor, scenesMatchScript, speakability, splitHook, wordsOf,
  type LockableField, type QuoteItem,
} from "@openreel/quotes";
import { useQuotesStore, type BatchView, type BulkAction } from "../../../services/dltcafe/quotes/quotes-api";
import { CoverThumb, V3Preview, type PreviewInfo } from "./V3Preview";
import { modelsSummary } from "./ModelsPanel";
import { Label } from "./BriefPanel";

const field = "h-8 rounded-md border border-border bg-bg px-2 text-[12px] focus:border-accent focus:outline-none";
const area = "rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] focus:border-accent focus:outline-none";

export const statusOf = (i: QuoteItem): { label: string; tone: string } =>
  i.status === "rejected" ? { label: "Rejected", tone: "bg-red-500/15 text-red-600" }
  : isFinalApproved(i) ? { label: "Approved", tone: "bg-emerald-500/15 text-emerald-600" }
  : isScriptApproved(i) ? { label: "Script OK", tone: "bg-sky-500/15 text-sky-600" }
  : { label: "Draft", tone: "bg-bg-3 text-fg-2" };

const STATUS_FILTER = { all: "All", draft: "Draft", script: "Script OK", approved: "Approved", rejected: "Rejected", warnings: "With warnings" } as const;

export const ReviewPanel: React.FC = () => {
  const view = useQuotesStore((s) => s.view)!;
  const store = useQuotesStore.getState;
  const report = useQuotesStore((s) => s.report);
  const { batch } = view;
  const ui = batch.ui ?? {};
  const selected = new Set(ui.selected ?? []);
  const filters = ui.filters ?? {};
  const warnBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const w of view.warnings) m.set(w.itemId, [...(m.get(w.itemId) ?? []), w.message]);
    return m;
  }, [view.warnings]);
  const chars = new Map(view.characters.map((c) => [c.id, c.name]));

  const shown = batch.items.filter((i) => {
    const s = filters.status ?? "all";
    if (s === "draft" && (i.status === "rejected" || isScriptApproved(i))) return false;
    if (s === "script" && !(isScriptApproved(i) && !isFinalApproved(i) && i.status !== "rejected")) return false;
    if (s === "approved" && !isFinalApproved(i)) return false;
    if (s === "rejected" && i.status !== "rejected") return false;
    if (s === "warnings" && !warnBy.has(i.id)) return false;
    if (filters.character && i.characterId !== filters.character) return false;
    if (filters.theme && i.theme !== filters.theme) return false;
    if (filters.background && i.background !== filters.background) return false;
    return true;
  });
  const setFilter = (k: string, v: string) => store().setUi({ filters: { ...filters, [k]: v } });
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    store().setUi({ selected: [...next] });
  };
  const ids = [...selected].filter((id) => batch.items.some((i) => i.id === id));
  const act = async (action: BulkAction, extra?: { patch?: Partial<QuoteItem>; reason?: string }) => {
    if (!ids.length) return;
    await store().bulk(ids, action, extra);
  };
  const themes = [...new Set(batch.items.map((i) => i.theme))];
  const open = ui.open ? batch.items.find((i) => i.id === ui.open) : undefined;

  if (open) return <RowEditor view={view} item={open} warnings={warnBy.get(open.id) ?? []} onClose={() => store().setUi({ open: undefined })} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="quotes-review">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-[12px]" data-guide="review-toolbar">
        <div className="flex rounded-md border border-border p-0.5">
          <button type="button" aria-label="Grid" onClick={() => store().setUi({ view: "grid" })} className={`rounded px-1.5 py-0.5 ${ui.view !== "table" ? "bg-bg-3" : "text-fg-2"}`}><LayoutGrid size={14} /></button>
          <button type="button" aria-label="Table" onClick={() => store().setUi({ view: "table" })} className={`rounded px-1.5 py-0.5 ${ui.view === "table" ? "bg-bg-3" : "text-fg-2"}`}><Rows3 size={14} /></button>
        </div>
        <select className={field} value={filters.status ?? "all"} onChange={(e) => setFilter("status", e.target.value)} aria-label="Status">{Object.entries(STATUS_FILTER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className={field} value={filters.character ?? ""} onChange={(e) => setFilter("character", e.target.value)} aria-label="Character"><option value="">All characters</option>{[...new Set(batch.items.map((i) => i.characterId).filter(Boolean))].map((c) => <option key={c} value={c}>{chars.get(c!) ?? c}</option>)}</select>
        <select className={field} value={filters.theme ?? ""} onChange={(e) => setFilter("theme", e.target.value)} aria-label="Theme"><option value="">All themes</option>{themes.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        <select className={field} value={filters.background ?? ""} onChange={(e) => setFilter("background", e.target.value)} aria-label="Background"><option value="">All backgrounds</option>{BACKGROUNDS.map((b) => <option key={b} value={b}>{b}</option>)}</select>
        <span className="text-fg-muted">{shown.length} of {batch.items.length}</span>
        <span className="flex-1" />
        <button type="button" data-guide="review-select" className="text-fg-2 hover:text-fg" onClick={() => store().setUi({ selected: ids.length === shown.length ? [] : shown.map((i) => i.id) })}>{ids.length === shown.length && shown.length ? "Select none" : "Select all shown"}</button>
      </div>

      {ids.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-accent/5 px-4 py-1.5 text-[12px]" data-testid="quotes-bulk">
          <span className="font-medium">{ids.length} selected</span>
          <BulkButton icon={Check} label="Approve script" onClick={() => act("approve-script")} />
          <BulkButton icon={CheckCheck} label="Approve post" onClick={() => act("approve-final")} />
          <BulkButton icon={XCircle} label="Reject" onClick={() => { const reason = prompt("Why are these rejected?"); if (reason !== null) void act("reject", { reason }); }} />
          <BulkButton icon={RotateCcw} label="Reopen" onClick={() => act("reopen")} />
          <BulkButton icon={Copy} label="Duplicate" onClick={() => act("duplicate")} />
          <select className={field} value="" onChange={(e) => e.target.value && void act("patch", { patch: { background: e.target.value as QuoteItem["background"] } })} aria-label="Set background"><option value="">Background…</option>{BACKGROUNDS.map((b) => <option key={b} value={b}>{b}</option>)}</select>
          <select className={field} value="" onChange={(e) => e.target.value && void act("patch", { patch: { presenter: e.target.value as QuoteItem["presenter"] } })} aria-label="Set presenter"><option value="">Presenter…</option>{PRESENTER_MODES.map((p) => <option key={p} value={p}>{p}</option>)}</select>
          <BulkButton icon={Trash2} label="Delete" onClick={() => { if (confirm(`Delete ${ids.length} rows? Approved rows are kept. Undo brings them back.`)) void act("delete"); }} />
        </div>
      )}
      {report && (report.skipped.length > 0 || report.changed.length > 0) && (
        <div className="flex items-start gap-2 border-b border-border px-4 py-1.5 text-[12px]" data-testid="quotes-report">
          <span>{report.action}: {report.changed.length} changed{report.skipped.length ? `, ${report.skipped.length} skipped: ` : ""}
            {report.skipped.map((s) => `${s.id} (${s.reason})`).join(", ")}</span>
          <button type="button" className="ml-auto" aria-label="Dismiss" onClick={() => useQuotesStore.setState({ report: null })}><X size={13} /></button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {ui.view === "table" ? (
          <table className="w-full text-[12px]" data-testid="quotes-table" data-guide="review-rows">
            <thead className="sticky top-0 bg-bg text-left text-[11px] text-fg-muted"><tr><th className="w-6" /><th>Row</th><th>Character</th><th>Theme</th><th>Background</th><th>Presenter</th><th>Hook</th><th>Words</th><th>Status</th><th>Checks</th></tr></thead>
            <tbody>
              {shown.map((i) => {
                const st = statusOf(i);
                return (
                  <tr key={i.id} className="cursor-pointer border-t border-border hover:bg-bg-1" onClick={() => store().setUi({ open: i.id })}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.id}`} /></td>
                    <td className="py-1.5 font-mono">{i.id}<span className="text-fg-muted"> r{i.revision}</span>{i.locks.length ? <Lock size={10} className="ml-1 inline text-fg-muted" /> : null}</td>
                    <td>{i.characterId ? chars.get(i.characterId) ?? i.characterId : "—"}</td>
                    <td>{i.theme}</td><td>{i.background}</td><td>{i.presenter}</td>
                    <td className="max-w-[260px] truncate">{splitHook(i.script).hook || <span className="text-fg-muted">No script</span>}</td>
                    <td>{wordsOf(i.script).length}</td>
                    <td><span className={`rounded px-1.5 py-0.5 text-[11px] ${st.tone}`}>{st.label}</span></td>
                    <td className="text-amber-600">{warnBy.get(i.id)?.length ? <span title={warnBy.get(i.id)!.join("\n")}><AlertTriangle size={12} className="inline" /> {warnBy.get(i.id)!.length}</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3" data-testid="quotes-grid" data-guide="review-rows">
            {shown.map((i) => {
              const st = statusOf(i);
              return (
                <div key={i.id} className={`group relative overflow-hidden rounded-lg border-2 ${selected.has(i.id) ? "border-accent" : "border-transparent hover:border-border"}`}>
                  <button type="button" className="block w-full" onClick={() => store().setUi({ open: i.id })} aria-label={`Open ${i.id}`}>
                    <CoverThumb view={view} item={i} className="block w-full bg-[#F2EDE5]" />
                  </button>
                  <input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.id}`} className="absolute left-1.5 top-1.5 h-4 w-4" />
                  <span className={`absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${st.tone} backdrop-blur`}>{st.label}</span>
                  <div className="flex items-center gap-1 px-1.5 py-1 text-[11px]">
                    <span className="font-mono">{i.id}</span>
                    <span className="truncate text-fg-muted">{i.characterId ? chars.get(i.characterId) : "no actor"} · {i.background}</span>
                    {i.locks.length > 0 && <Lock size={10} className="text-fg-muted" />}
                    {warnBy.has(i.id) && <AlertTriangle size={11} className="ml-auto shrink-0 text-amber-600" aria-label={warnBy.get(i.id)!.join("; ")} />}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

const BulkButton: React.FC<{ icon: React.ElementType; label: string; onClick: () => void }> = ({ icon: Icon, label, onClick }) => (
  <button type="button" onClick={onClick} className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-bg px-2 hover:bg-bg-2"><Icon size={12} /> {label}</button>
);

// ---- row editor ----

const RowEditor: React.FC<{ view: BatchView; item: QuoteItem; warnings: string[]; onClose: () => void }> = ({ view, item, warnings, onClose }) => {
  const store = useQuotesStore.getState;
  const busy = useQuotesStore((s) => s.busy);
  const [info, setInfo] = useState<PreviewInfo | null>(null);
  const [script, setScript] = useState(item.script);
  const [phrases, setPhrases] = useState((item.phrases?.length ? item.phrases : []).join("\n"));
  const [timing, setTiming] = useState((item.timing ?? []).join(", "));
  const [caption, setCaption] = useState(item.caption);
  const [tags, setTags] = useState(item.hashtags.join(" "));
  const [notes, setNotes] = useState(item.notes ?? "");
  const [mediaPath, setMediaPath] = useState("");
  useEffect(() => {
    setScript(item.script);
    setPhrases((item.phrases ?? []).join("\n"));
    setTiming((item.timing ?? []).join(", "));
    setCaption(item.caption);
    setTags(item.hashtags.join(" "));
    setNotes(item.notes ?? "");
  }, [item.id, item.revision, item.script, item.phrases, item.timing, item.caption, item.hashtags, item.notes]);

  const save = (patch: Partial<QuoteItem>) => void store().editItem(item.id, patch, true);
  const index = view.batch.items.findIndex((i) => i.id === item.id);
  const go = (d: number) => {
    const next = view.batch.items[index + d];
    if (next) store().setUi({ open: next.id });
  };
  const st = statusOf(item);
  const autoScenes = scenesFor(script);
  const phraseList = phrases.split("\n").map((s) => s.trim()).filter(Boolean);
  const phrasesOk = !phraseList.length || scenesMatchScript(phraseList, script);
  const flags = speakability(script, item.spoken ?? {});
  const toggleLock = (f: LockableField) => save({ locks: item.locks.includes(f) ? item.locks.filter((x) => x !== f) : [...item.locks, f] });

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[minmax(300px,460px)_1fr]" data-testid="quotes-row-editor">
      <div className="flex min-h-0 flex-col gap-2" data-guide="editor-preview">
        <div className="flex items-center gap-2 text-[12px]" data-guide="editor-nav">
          <button type="button" onClick={onClose} className="rounded-md border border-border px-2 py-1 hover:bg-bg-2">← All rows</button>
          <button type="button" disabled={index <= 0} onClick={() => go(-1)} className="rounded-md border border-border px-2 py-1 disabled:opacity-40">‹</button>
          <button type="button" disabled={index >= view.batch.items.length - 1} onClick={() => go(1)} className="rounded-md border border-border px-2 py-1 disabled:opacity-40">›</button>
          <span className="font-mono">{item.id}</span><span className="text-fg-muted">revision {item.revision}</span>
          <span className={`ml-auto rounded px-1.5 py-0.5 text-[11px] ${st.tone}`}>{st.label}</span>
        </div>
        <V3Preview view={view} item={item} onInfo={setInfo} className="min-h-0 flex-1" />
        {/* Fixed height, so moving between posts with more or fewer warnings never resizes the preview. */}
        <div className="h-16 shrink-0 overflow-y-auto" data-testid="quotes-editor-notes">
          <p className="text-[11px] text-fg-muted" data-guide="editor-models" title="Set in the brief, under Models and shot shapes">
            {modelsSummary(view.batch.brief.models, item.presenter, info?.clip ? { ...info.clip, shape: shapeOf(info.clip.width, info.clip.height) } : undefined)}
          </p>
          {[...(info?.warnings.map((w) => w.message) ?? []), ...warnings].map((w) => <p key={w} className="flex gap-1 text-[11px] text-amber-600"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}</p>)}
        </div>
      </div>

      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1 text-[12px]">
        <div className="flex flex-wrap gap-2" data-guide="editor-approve">
          <button type="button" disabled={Boolean(busy) || !item.script.trim() || isScriptApproved(item)} onClick={() => void store().bulk([item.id], "approve-script")} className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 hover:bg-bg-2 disabled:opacity-40"><Check size={13} /> Approve script</button>
          <button type="button" disabled={Boolean(busy) || !isScriptApproved(item) || isFinalApproved(item)} onClick={() => void store().bulk([item.id], "approve-final")} className="inline-flex h-8 items-center gap-1 rounded-md bg-accent px-2.5 font-medium text-white disabled:opacity-40"><CheckCheck size={13} /> Approve post</button>
          <button type="button" onClick={() => { const r = prompt("Why is this rejected?", item.rejectedReason ?? ""); if (r !== null) void store().bulk([item.id], "reject", { reason: r }); }} className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 hover:bg-bg-2"><XCircle size={13} /> Reject</button>
          {(item.status !== "draft" || item.approvals.script !== undefined) && <button type="button" onClick={() => void store().bulk([item.id], "reopen")} className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 hover:bg-bg-2"><RotateCcw size={13} /> Reopen</button>}
          {item.rejectedReason && item.status === "rejected" && <span className="self-center text-red-600">Rejected: {item.rejectedReason}</span>}
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-guide="editor-choices">
          <Label title="Character"><select className={field} value={item.characterId ?? ""} onChange={(e) => save({ characterId: e.target.value || undefined, characterVersion: view.characters.find((c) => c.id === e.target.value)?.version })}><option value="">None</option>{view.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Label>
          <Label title="Presenter"><select className={field} value={item.presenter} onChange={(e) => save({ presenter: e.target.value as QuoteItem["presenter"] })}>{PRESENTER_MODES.map((p) => <option key={p} value={p}>{p}</option>)}</select></Label>
          <Label title="Background"><select className={field} value={item.background} onChange={(e) => save({ background: e.target.value as QuoteItem["background"] })}>{BACKGROUNDS.map((b) => <option key={b} value={b}>{b}</option>)}</select></Label>
          <Label title="Theme"><input className={field} defaultValue={item.theme} key={item.theme} onBlur={(e) => e.target.value !== item.theme && save({ theme: e.target.value })} /></Label>
        </div>

        <Label guide="editor-script" title="Script" hint={`${wordsOf(script).length} words · first sentence is the cover headline`}>
          <textarea rows={5} className={area} value={script} onChange={(e) => setScript(e.target.value)} onBlur={() => script !== item.script && save({ script })} data-testid="quotes-script" />
        </Label>
        {flags.length > 0 && (
          <div className="flex flex-col gap-1 rounded-md bg-bg-1 p-2">
            <span className="font-medium">Spoken forms <span className="font-normal text-fg-muted">stored beside the display words, for the voice</span></span>
            {flags.map((f) => (
              <label key={`${f.index}-${f.word}`} className="flex items-center gap-2">
                <span className="w-24 font-mono">{f.word}</span>→
                <input className={`${field} flex-1`} defaultValue={item.spoken?.[f.word] ?? f.spoken} onBlur={(e) => save({ spoken: { ...(item.spoken ?? {}), [f.word]: e.target.value } })} />
              </label>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-guide="editor-timing">
          <Label title="Phrase breaks" hint="one scene per line, | splits a line; empty = automatic">
            <textarea rows={6} className={`${area} font-mono ${phrasesOk ? "" : "border-red-500"}`} value={phrases} placeholder={autoScenes.join("\n")} onChange={(e) => setPhrases(e.target.value)}
              onBlur={() => { if (phrasesOk && phraseList.join("\n") !== (item.phrases ?? []).join("\n")) save({ phrases: phraseList, timing: [] }); }} />
            {!phrasesOk && <span className="font-normal text-red-500">The scenes must hold exactly the script's words, in order.</span>}
          </Label>
          <Label title="Timing" hint="seconds per scene; empty = a word every 0.38 s without a voice or the clip">
            <textarea rows={6} className={`${area} font-mono`} value={timing} placeholder={readingTiming(phraseList.length ? phraseList : autoScenes).join(", ")} onChange={(e) => setTiming(e.target.value)}
              onBlur={() => {
                const t = timing.split(/[,\s]+/).filter(Boolean).map(Number);
                if (t.some((x) => !Number.isFinite(x) || x <= 0)) return;
                if (t.join(",") !== (item.timing ?? []).join(",")) save({ timing: t });
              }} />
            <span className="font-normal text-fg-muted">{info?.plan ? `${info.plan.scenes.length} scenes · ${info.plan.total.toFixed(2)} s` : ""}{timing && info?.plan && timing.split(/[,\s]+/).filter(Boolean).length !== info.plan.scenes.length ? " · count doesn't match the scenes: reading pace is used" : ""}</span>
          </Label>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-guide="editor-social">
          <Label title="Caption"><textarea rows={4} className={area} value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={() => caption !== item.caption && save({ caption })} /></Label>
          <div className="flex flex-col gap-3">
            <Label title="Hashtags" hint={`${item.hashtags.length} of ${view.batch.brief.social.hashtagCount}`}><input className={field} value={tags} onChange={(e) => setTags(e.target.value)} onBlur={() => { const h = tags.split(/[\s,]+/).filter(Boolean); if (h.join(" ") !== item.hashtags.join(" ")) save({ hashtags: h }); }} /></Label>
            <Label title="Notes"><textarea rows={2} className={area} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (item.notes ?? "") && save({ notes })} /></Label>
          </div>
        </div>

        {item.presenter !== "none" && (
          <div className="flex flex-col gap-2 rounded-md bg-bg-1 p-2" data-guide="editor-media">
            <span className="font-medium">Presenter media and placement</span>
            <div className="grid grid-cols-3 gap-3">
              {(["scale", "dx", "dy"] as const).map((k) => (
                <Label key={k} title={k === "scale" ? "Size" : k === "dx" ? "Left / right" : "Up / down"}>
                  <input type="range" min={k === "scale" ? 0.6 : -200} max={k === "scale" ? 1.4 : 200} step={k === "scale" ? 0.01 : 1} value={item.actor?.[k] ?? (k === "scale" ? 1 : 0)}
                    onChange={(e) => save({ actor: { scale: 1, dx: 0, dy: 0, ...(item.actor ?? {}), [k]: Number(e.target.value) } })} />
                </Label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${field} min-w-[240px] flex-1`} value={mediaPath} onChange={(e) => setMediaPath(e.target.value)} placeholder="/Users/…/take.webm, cutout.png or a photo of the presenter" />
              <button type="button" disabled={!mediaPath} onClick={() => void store().importMedia(mediaPath.trim(), "clip", item.id)} className="h-8 rounded-md border border-border px-2 hover:bg-bg-2 disabled:opacity-40">Use as actor clip</button>
              <button type="button" disabled={!mediaPath} onClick={() => void store().importMedia(mediaPath.trim(), "cutout", item.id)} className="h-8 rounded-md border border-border px-2 hover:bg-bg-2 disabled:opacity-40">Use as cutout</button>
              <button type="button" disabled={!mediaPath} onClick={() => void store().cutout(item.id, mediaPath.trim())} className="h-8 rounded-md border border-border px-2 hover:bg-bg-2 disabled:opacity-40" title="Remove the background on this Mac (Apple Vision)">Cut out from photo</button>
              <button type="button" disabled={!mediaPath} onClick={() => void store().importMedia(mediaPath.trim(), "audio", item.id)} className="h-8 rounded-md border border-border px-2 hover:bg-bg-2 disabled:opacity-40">Use as voice</button>
            </div>
            <span className="text-fg-muted">{item.media?.clip ? `Clip: ${item.media.clip}` : item.media?.cutout ? `Cutout: ${item.media.cutout}` : "Using the character's stored cutout."}{item.media?.audio ? ` · Voice: ${item.media.audio}` : ""}</span>
          </div>
        )}

        <div className="flex flex-col gap-1" data-guide="editor-locks">
          <span className="font-medium">Locks <span className="font-normal text-fg-muted">batch actions leave locked fields alone</span></span>
          <div className="flex flex-wrap gap-1.5">
            {LOCKABLE.map((f) => (
              <button key={f} type="button" aria-pressed={item.locks.includes(f)} onClick={() => toggleLock(f)} className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 ${item.locks.includes(f) ? "border-accent bg-accent/10 text-accent" : "border-border text-fg-2"}`}>
                {item.locks.includes(f) && <Lock size={10} />}{f}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-medium">Version history</span>
          {item.history.length === 0 && <span className="text-fg-muted">No earlier versions.</span>}
          {item.history.map((h) => (
            <details key={`${h.revision}-${h.at}`} className="rounded-md border border-border px-2 py-1">
              <summary className="cursor-pointer">r{h.revision} · {new Date(h.at).toLocaleString()} · {h.by} changed {h.fields.join(", ")}</summary>
              <p className="mt-1 whitespace-pre-wrap text-fg-2">{h.script}</p>
              <button type="button" className="mt-1 text-accent" onClick={() => save({ script: h.script, caption: h.caption, hashtags: [...h.hashtags] })}>Restore this script and copy</button>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
};
