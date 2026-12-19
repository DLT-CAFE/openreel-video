// DLT Cafe: review notes per slide (packages/review, anchored to the slide id). Claude reads
// and answers them over MCP (list_carousel_notes / reply_carousel_note), like video notes.
import React, { useState } from "react";
import { Check, CheckCheck, RotateCcw, Send } from "lucide-react";
import { addNote, approve, normalizeReview, reopenReview, replyToNote, sendNotesToClaude, setNoteStatus, summarize, type ReviewState } from "@openreel/review";
import { useCarouselStore } from "../../../services/dltcafe/carousel";
import { toast } from "../../../stores/notification-store";

export const SlideNotes: React.FC = () => {
  const view = useCarouselStore((s) => s.view);
  const selected = useCarouselStore((s) => s.selected);
  const patch = useCarouselStore((s) => s.patch);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false);
  if (!view) return null;
  const review = normalizeReview(view.doc.review ?? {});
  const save = async (next: ReviewState) => patch({ review: next });
  const run = (fn: () => ReviewState) => {
    try {
      void save(fn());
    } catch (error) {
      toast.error("Notes", error instanceof Error ? error.message : String(error));
    }
  };
  const notes = review.notes.filter((n) => all || n.clipId === selected);
  const s = summarize(review);
  const order = new Map(view.doc.slides.map((sl, i) => [sl.id, i + 1]));
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex items-center gap-2 text-[11px] text-fg-muted">
        <span className="flex-1">{s.open} open · {s.done} done · {review.approval.status === "approved" ? "approved" : review.approval.status === "changes_requested" ? "sent to Claude" : "draft"}</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> all slides</label>
      </div>
      <form className="flex flex-col gap-1.5" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || !selected) return;
        run(() => addNote(review, { t: 0, clipId: selected, text: text.trim(), author: "user" }).state);
        setText("");
      }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={`Note on slide ${order.get(selected ?? "") ?? ""}…`}
          className="w-full rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] focus:border-accent focus:outline-none" />
        <button type="submit" disabled={!text.trim()} className="self-end rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white disabled:opacity-40">Add note</button>
      </form>
      {notes.length === 0 && <p className="text-[12px] text-fg-muted">No notes {all ? "yet" : "on this slide"}.</p>}
      {notes.map((n) => (
        <div key={n.id} className={`rounded-lg border p-2 text-[12px] ${n.status === "done" ? "border-border opacity-60" : "border-accent/40"}`}>
          <div className="mb-1 flex items-center gap-1.5 text-[10px] text-fg-muted">
            <span className="font-medium">{n.author === "claude" ? "Claude" : "You"}</span>
            {all && n.clipId && <span>· slide {order.get(n.clipId) ?? n.clipId}</span>}
            <span className="flex-1" />
            <button type="button" title={n.status === "done" ? "Reopen" : "Resolve"} onClick={() => run(() => setNoteStatus(review, n.id, n.status === "done" ? "open" : "done"))} className="hover:text-accent">
              {n.status === "done" ? <RotateCcw size={12} /> : <Check size={12} />}
            </button>
          </div>
          <p className="whitespace-pre-wrap">{n.text}</p>
          {n.replies.map((r) => (
            <p key={r.id} className="mt-1.5 whitespace-pre-wrap border-l-2 border-border pl-2 text-fg-2"><span className="font-medium">{r.author === "claude" ? "Claude" : "You"}:</span> {r.text}</p>
          ))}
          <form className="mt-1.5 flex gap-1" onSubmit={(e) => {
            e.preventDefault();
            const t = reply[n.id]?.trim();
            if (!t) return;
            run(() => replyToNote(review, n.id, { text: t, author: "user" }).state);
            setReply({ ...reply, [n.id]: "" });
          }}>
            <input value={reply[n.id] ?? ""} onChange={(e) => setReply({ ...reply, [n.id]: e.target.value })} placeholder="Reply…" className="h-7 flex-1 rounded-md border border-border bg-bg px-2 text-[11px]" />
          </form>
        </div>
      ))}
      <div className="mt-1 flex flex-wrap gap-1.5 border-t border-border pt-3">
        <button type="button" disabled={!s.open} onClick={() => run(() => sendNotesToClaude(review))} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] hover:bg-bg-2 disabled:opacity-40">
          <Send size={12} /> Send notes to Claude
        </button>
        {review.approval.status === "approved" ? (
          <button type="button" onClick={() => run(() => reopenReview(review))} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] hover:bg-bg-2"><RotateCcw size={12} /> Reopen</button>
        ) : (
          <button type="button" onClick={() => run(() => approve(review))} className="inline-flex h-7 items-center gap-1 rounded-md bg-green-600 px-2 text-[12px] font-medium text-white"><CheckCheck size={12} /> Approve all</button>
        )}
      </div>
    </div>
  );
};
