// DLT Cafe: Quotes Batch Studio. One brief makes many 4:5 quote posts: Brief (settings and the
// planned rows), Review (every row, batch actions, the row editor with a live preview) and
// Exports (approved posts only: MP4, cover, caption + hashtags, SRT, manifest). The batch is a
// folder on disk; reopening it brings back the tab, selection, filters and open row.
import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CircleHelp, Download, FolderOpen, Loader2, Redo2, Undo2, X } from "lucide-react";
import { isFinalApproved, type Brief } from "@openreel/quotes";
import { createBatch, useQuotesHost, useQuotesStore, type BatchView } from "../../../services/dltcafe/quotes/quotes-api";
import { exportPost, type ExportProgress } from "../../../services/dltcafe/quotes/quotes-export";
import { checkFonts } from "../../../services/dltcafe/quotes/quotes-render";
import { toast } from "../../../stores/notification-store";
import { DRAG_STYLE, NO_DRAG_STYLE } from "../../editor/shell/editor-chrome";
import { BriefPanel } from "./BriefPanel";
import { QuotesGuide } from "./QuotesGuide";
import { ReviewPanel, statusOf } from "./ReviewPanel";
import { CoverThumb } from "./V3Preview";

const DESKTOP = typeof window !== "undefined" && window.openreel?.platform === "desktop";

const ExportsPanel: React.FC = () => {
  const view = useQuotesStore((s) => s.view)!;
  const [srt, setSrt] = useState(true);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [failures, setFailures] = useState<Array<{ id: string; error: string }>>([]);
  const stop = useRef(false);
  const fonts = checkFonts();
  const approved = view.batch.items.filter(isFinalApproved);
  const current = (id: string) => {
    const i = view.batch.items.find((x) => x.id === id)!;
    return i.exports.find((e) => e.revision === i.revision);
  };
  const waiting = approved.filter((i) => !current(i.id));

  const run = async (ids: string[]) => {
    setRunning(true);
    setFailures([]);
    stop.current = false;
    let v: BatchView = view;
    let done = 0;
    for (const id of ids) {
      if (stop.current) break;
      const item = v.batch.items.find((i) => i.id === id);
      if (!item || !isFinalApproved(item)) continue;
      try {
        const r = await exportPost(v, item, { srt, onProgress: setProgress });
        v = r.view;
        useQuotesStore.getState().take(v);
        done++;
      } catch (error) {
        setFailures((f) => [...f, { id, error: error instanceof Error ? error.message : String(error) }]);
      }
    }
    setRunning(false);
    setProgress(null);
    if (done) toast.success("Exported", `${done} post${done > 1 ? "s" : ""} in ${view.exportDir}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 overflow-y-auto p-6 text-[12px]" data-testid="quotes-exports">
      {!fonts.ok && <p className="flex items-center gap-1.5 rounded-md bg-red-500/10 p-2 text-red-600"><AlertTriangle size={13} /> {fonts.missing.join(", ")} isn't installed. Quotes use Helvetica Neue and won't export with a stand-in font.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-bg-1 p-3">
        <div className="min-w-0 flex-1" data-guide="exports-summary">
          <div className="text-[13px] font-semibold">{approved.length} approved · {waiting.length} not exported at their current revision</div>
          <div className="break-all font-mono text-[11px] text-fg-muted">{view.exportDir}</div>
          <div className="text-[11px] text-fg-muted">Each post: MP4 (H.264, AAC 48 kHz), cover PNG, caption + hashtags TXT{srt ? ", SRT" : ""}, and a manifest entry. Files are named batch_item_rRevision.</div>
        </div>
        <label className="flex items-center gap-1.5" data-guide="exports-srt"><input type="checkbox" checked={srt} onChange={(e) => setSrt(e.target.checked)} /> SRT captions</label>
        {running ? (
          <button type="button" onClick={() => { stop.current = true; }} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3">Stop after this one</button>
        ) : (
          <button type="button" disabled={!fonts.ok || !waiting.length} onClick={() => void run(waiting.map((i) => i.id))} data-testid="quotes-export-all" data-guide="exports-run"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 font-medium text-white disabled:opacity-40"><Download size={14} /> Export {waiting.length} approved</button>
        )}
      </div>
      {progress && <p className="flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> {progress.item}: {progress.stage}{progress.stage === "frames" ? ` ${Math.round(progress.fraction * 100)}%` : "…"}</p>}
      {failures.map((f) => <p key={f.id} className="flex gap-1 text-red-600"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {f.id}: {f.error}</p>)}
      {approved.length === 0 && <p className="text-fg-muted">Nothing approved yet. In Review, approve a row's script, then the post.</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3" data-guide="exports-grid">
        {approved.map((i) => {
          const e = current(i.id);
          return (
            <div key={i.id} className="overflow-hidden rounded-lg border border-border">
              <CoverThumb view={view} item={i} className="block w-full bg-[#F2EDE5]" />
              <div className="flex flex-col gap-0.5 p-1.5 text-[11px]">
                <span className="font-mono">{i.id} r{i.revision}</span>
                {e ? <span className="text-emerald-600">Exported {new Date(e.at).toLocaleString()}</span> : <span className="text-fg-muted">Not exported</span>}
                {e && <span className="truncate text-fg-muted" title={e.files.join("\n")}>{e.files.length} files</span>}
                <button type="button" disabled={running || !fonts.ok} onClick={() => void run([i.id])} className="mt-0.5 self-start text-accent disabled:opacity-40">{e ? "Export again" : "Export"}</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BatchStudio: React.FC = () => {
  const host = useQuotesHost();
  const view = useQuotesStore((s) => s.view);
  const busy = useQuotesStore((s) => s.busy);
  const error = useQuotesStore((s) => s.error);
  const store = useQuotesStore.getState;
  const [creating, setCreating] = useState(false);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    if (host.openKey && view?.key !== host.openKey) void store().open(host.openKey);
  }, [host.openKey, view?.key, store]);

  // Pick up changes made elsewhere (the agent over MCP, another window).
  useEffect(() => {
    if (!view) return;
    const t = setInterval(() => {
      if (!document.hidden && !store().busy) void store().refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [view?.key, store]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (typing || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || !store().view) return;
      e.preventDefault();
      void store().undo(e.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);

  const create = async (brief: Brief, scripts: string) => {
    setCreating(true);
    try {
      const v = await createBatch(brief, scripts || undefined);
      store().take(v);
      useQuotesHost.setState({ openKey: v.key, newBrief: null });
      toast.success("Batch made", `${v.batch.items.length} rows in ${v.dir}`);
    } catch (e) {
      toast.error("Couldn't make the batch", e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  const tab = view?.batch.ui?.tab ?? "review";
  const screen = host.newBrief ? "brief-new" : !view ? null : tab === "brief" ? "brief" : tab === "exports" ? "exports" : view.batch.ui?.open ? "editor" : "review";
  // A new screen closes the guide that was open for the last one.
  useEffect(() => setGuide(false), [screen]);
  const counts = view ? { approved: view.batch.items.filter(isFinalApproved).length, rejected: view.batch.items.filter((i) => i.status === "rejected").length } : null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-bg text-fg" data-testid="quotes-studio">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-bg-1 px-3" style={DESKTOP ? { ...DRAG_STYLE, paddingLeft: 84 } : undefined}>
        <button style={NO_DRAG_STYLE} type="button" onClick={() => host.hide()} aria-label="Back" className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2"><ArrowLeft size={16} /></button>
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold">{host.newBrief ? "New Quotes batch" : view?.batch.name ?? "Opening…"}</div>
          <div className="truncate text-[11px] text-fg-muted">
            {host.newBrief ? `${host.newBrief.brand} · Word Build V3 · 1080 × 1350` : view && counts ? `${view.batch.brand} · ${view.batch.items.length} posts · ${counts.approved} approved${counts.rejected ? ` · ${counts.rejected} rejected` : ""} · ${view.batch.owner || "unknown owner"}` : ""}
          </div>
        </div>
        {view && !host.newBrief && (
          <nav className="ml-4 flex rounded-md border border-border p-0.5 text-[12px]" style={NO_DRAG_STYLE} aria-label="Batch sections" data-guide="studio-tabs">
            {(["brief", "review", "exports"] as const).map((t) => (
              <button key={t} type="button" aria-current={tab === t ? "page" : undefined} onClick={() => store().setUi({ tab: t })} className={`rounded px-3 py-1 capitalize ${tab === t ? "bg-bg-3 font-medium" : "text-fg-2"}`}>{t}</button>
            ))}
          </nav>
        )}
        <span className="flex-1" />
        <div className="flex items-center gap-2 text-[11px]" style={NO_DRAG_STYLE}>
          {screen && (
            <button type="button" onClick={() => setGuide(true)} data-guide="studio-guide" data-testid="quotes-guide-open" title="Show how this screen works"
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-fg-2 hover:bg-bg-2 hover:text-fg"><CircleHelp size={14} /> Guide</button>
          )}
          <span className="rounded-md border border-border px-2 py-1 text-fg-muted" title="Provider credit balances arrive with the provider connections">Credits: not connected</span>
          {busy && <span className="flex items-center gap-1 text-fg-muted"><Loader2 size={12} className="animate-spin" />{busy}…</span>}
          {view && !host.newBrief && (
            <>
              {DESKTOP && <button type="button" title={view.dir} onClick={() => void navigator.clipboard.writeText(view.dir).then(() => toast.success("Copied", "Batch folder path copied"))} className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2"><FolderOpen size={15} /></button>}
              <span className="flex items-center" data-guide="studio-undo">
              <button type="button" title={view.history.undo.length ? `Undo ${view.history.undo.at(-1)}` : "Nothing to undo"} disabled={!view.history.undo.length} onClick={() => void store().undo()} className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2 disabled:opacity-30"><Undo2 size={15} /></button>
              <button type="button" title={view.history.redo.length ? `Redo ${view.history.redo.at(-1)}` : "Nothing to redo"} disabled={!view.history.redo.length} onClick={() => void store().undo(true)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2 disabled:opacity-30"><Redo2 size={15} /></button>
              </span>
            </>
          )}
        </div>
      </header>
      {error && (
        <p className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-[12px] text-red-500"><AlertTriangle size={13} /> {error}
          <button type="button" className="ml-auto" aria-label="Dismiss" onClick={() => useQuotesStore.setState({ error: null })}><X size={13} /></button></p>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {host.newBrief ? (
          <BriefPanel mode="new" initial={{ brand: host.newBrief.brand }} busy={creating} onSubmit={(b, s) => void create(b, s)} />
        ) : !view ? (
          <div className="grid flex-1 place-items-center text-[12px] text-fg-muted"><Loader2 size={16} className="animate-spin" /></div>
        ) : tab === "brief" ? (
          <BriefPanel key={view.batch.updatedAt} mode="existing" initial={view.batch.brief} busy={Boolean(busy)} onSubmit={(b) => void store().patchBatch({ brief: b, name: b.name })} />
        ) : tab === "exports" ? (
          <ExportsPanel />
        ) : (
          <ReviewPanel />
        )}
      </div>
      {screen && <QuotesGuide screen={screen} open={guide} onOpenChange={setGuide} />}
    </div>
  );
};

/** Mounted once at the app root: shows the studio while a batch (or a new brief) is open. */
export const QuotesHost: React.FC = () => {
  const show = useQuotesHost((s) => Boolean(s.openKey || s.newBrief));
  return show ? <BatchStudio /> : null;
};

export { statusOf };
