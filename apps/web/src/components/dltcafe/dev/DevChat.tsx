// DLT Cafe: the Dev chat panel. Opens over any screen with Cmd+Shift+D, from the AI chat header's
// bug icon, or with "Report as bug" on a chat message. Only shown where the app's source checkout
// exists (see services/dltcafe/dev/dev-chat.ts).
import React, { useEffect, useRef, useState } from "react";
import { Bug, GitBranch, Plus, Square, X, ArrowUp } from "lucide-react";
import { ChatMessage } from "../../editor/chat/ChatMessage";
import { useDevChat } from "../../../services/dltcafe/dev/dev-chat";

function PermissionCard(): React.JSX.Element | null {
  const permission = useDevChat((s) => s.permission);
  const answer = useDevChat((s) => s.answer);
  if (!permission) return null;
  const input = typeof permission.input === "object" && permission.input !== null ? (permission.input as Record<string, unknown>) : { value: permission.input };
  const headline =
    typeof input.command === "string" ? input.command : typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : undefined;
  return (
    <div role="alertdialog" aria-label="Claude Code asks to run a tool" className="rounded-lg border border-accent/50 bg-bg-2 p-3 text-[12px]">
      <div className="mb-1 font-medium text-fg">Claude Code wants to use {permission.tool}</div>
      {headline && <code className="mb-2 block break-all rounded bg-bg-1 px-2 py-1 text-[11px] text-fg-2">{headline}</code>}
      {permission.reason && <p className="mb-2 text-fg-muted">{permission.reason}</p>}
      <details className="mb-2">
        <summary className="cursor-pointer text-[11px] text-fg-muted">Details</summary>
        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-bg-1 p-2 text-[10px] text-fg-2">{JSON.stringify(input, null, 2).slice(0, 6000)}</pre>
      </details>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => answer(true)} className="h-7 rounded-md bg-accent px-3 text-[11px] font-medium text-accent-fg">Approve</button>
        <button type="button" onClick={() => answer(true, true)} className="h-7 rounded-md border border-border px-3 text-[11px] text-fg-2 hover:bg-hover">Approve rest of this turn</button>
        <button type="button" onClick={() => answer(false)} className="h-7 rounded-md border border-border px-3 text-[11px] text-fg-2 hover:bg-hover">Deny</button>
      </div>
    </div>
  );
}

export function DevChat(): React.JSX.Element | null {
  const s = useDevChat();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [s.messages, s.permission, s.error]);
  useEffect(() => {
    if (s.open) inputRef.current?.focus();
  }, [s.open]);

  if (!s.open) return null;
  const available = s.status?.available;
  const submit = () => {
    const text = draft.trim();
    if (!text || s.running) return;
    setDraft("");
    void s.send(text);
  };

  return (
    <aside
      aria-label="Dev chat"
      className="fixed bottom-0 right-0 top-0 z-[90] flex w-[440px] max-w-full flex-col border-l border-border bg-bg-1 shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Bug size={15} className="shrink-0 text-accent" />
        <span className="text-[13px] font-medium text-fg">Dev chat</span>
        {(s.bug?.branch ?? s.status?.branch) && (
          <span title={s.status?.repo} className="flex min-w-0 items-center gap-1 truncate rounded bg-bg-2 px-1.5 py-0.5 text-[10px] text-fg-muted">
            <GitBranch size={10} className="shrink-0" />
            <span className="truncate">{s.bug?.branch ?? s.status?.branch}</span>
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={s.newReport} disabled={s.running || s.messages.length === 0} aria-label="New bug report" title="New bug report"
            className="grid h-7 w-7 place-items-center rounded-md text-fg-2 hover:bg-hover hover:text-fg disabled:opacity-40"><Plus size={14} /></button>
          <button type="button" onClick={s.close} aria-label="Close Dev chat" title="Close (⌘⇧D)"
            className="grid h-7 w-7 place-items-center rounded-md text-fg-2 hover:bg-hover hover:text-fg"><X size={14} /></button>
        </div>
      </header>

      <div ref={scrollRef} role="log" aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {s.status && !available && (
          <p className="rounded-md border border-border bg-bg-2 p-3 text-[12px] text-fg-2">Dev chat isn't available: {s.status.reason}</p>
        )}
        {available && s.messages.length === 0 && (
          <div className="space-y-2 px-1 pt-4 text-[12px] leading-relaxed text-fg-muted">
            <p className="text-fg-2">Describe the bug. Claude Code works on Cafe Content's source on a <code>fix/</code> branch and asks here before every edit or command.</p>
            <p>The report includes the screen and selection, the last log lines, recent tool calls, a screenshot taken when this panel opened, and the app version. It is saved in <code>docs/bugs/</code>; logs and the screenshot stay on this Mac.</p>
            <p>It never pushes, never touches the installed app in /Applications, and leaves projects and media alone unless you say so.</p>
            {s.status?.dirty && !s.status.branch?.startsWith("fix/") && (
              <p className="text-status-warning">The repo has uncommitted changes on {s.status.branch}. Commit or stash them first, so the fix can start on a clean branch.</p>
            )}
          </div>
        )}
        {s.quote && s.messages.length === 0 && (
          <blockquote className="whitespace-pre-wrap rounded-md border-l-2 border-accent bg-bg-2 px-3 py-2 text-[11px] text-fg-2">{s.quote.slice(0, 1200)}</blockquote>
        )}
        {s.bug && (
          <p className="text-[10px] text-fg-muted">Report <code>{s.bug.file}</code> · context in <code>{s.bug.contextDir}/</code></p>
        )}
        {s.messages.map((m, i) => (
          <ChatMessage key={m.id} message={m} showMenu={false} pending={s.running && i === s.messages.length - 1 && m.role === "assistant"} />
        ))}
        {s.running && s.messages[s.messages.length - 1]?.role === "user" && (
          <ChatMessage message={{ id: "pending", role: "assistant", text: "", toolCalls: [] }} pending showMenu={false} />
        )}
        <PermissionCard />
        {s.notice && !s.running && <p className="text-[10px] text-fg-muted">{s.notice}</p>}
        {s.error && <p role="alert" className="rounded-md border border-status-error/40 bg-status-error/10 p-2 text-[12px] text-status-error">{s.error}</p>}
      </div>

      <div className="border-t border-border p-2">
        <div className="flex items-end gap-2 rounded-lg border border-border bg-bg-2 p-2">
          <textarea
            ref={inputRef}
            aria-label="Describe the bug"
            value={draft}
            disabled={!available}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            placeholder={s.messages.length ? "Reply to Claude Code…" : "What went wrong? What did you expect?"}
            className="min-h-[56px] flex-1 resize-none bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-muted disabled:opacity-50"
          />
          {s.running ? (
            <button type="button" onClick={s.stop} aria-label="Stop" className="grid h-8 w-8 place-items-center rounded-md bg-bg-3 text-fg hover:bg-hover"><Square size={13} /></button>
          ) : (
            <button type="button" onClick={submit} disabled={!draft.trim() || !available} aria-label="Send"
              className="grid h-8 w-8 place-items-center rounded-md bg-accent text-accent-fg disabled:opacity-40"><ArrowUp size={15} /></button>
          )}
        </div>
        <p className="mt-1 px-1 text-[10px] text-fg-muted">Enter to send · Shift+Enter for a new line · ⌘⇧D to open or close</p>
      </div>
    </aside>
  );
}

/** Mount once at the app root: checks availability, adds Cmd+Shift+D and the open event. */
export function DevChatHost(): React.JSX.Element | null {
  const available = useDevChat((s) => s.status?.available);
  useEffect(() => {
    void useDevChat.getState().checkStatus();
  }, []);
  useEffect(() => {
    if (!available) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        e.stopPropagation();
        void useDevChat.getState().toggle();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [available]);
  return available || useDevChat.getState().open ? <DevChat /> : null;
}
