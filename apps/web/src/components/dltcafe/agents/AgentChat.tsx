// DLT Cafe: the chat as a side panel outside the video editor (carousel studio). Same chat store,
// messages, tool cards and confirm card as the editor's AI panel, without its video-only parts.
// Defaults to Claude Code: carousel work runs through the openreel MCP tools.
import React, { useEffect, useRef } from "react";
import { Bot, Plus, X } from "lucide-react";
import { useChatStore } from "../../../stores/chat-store";
import { useSettingsStore } from "../../../stores/settings-store";
import { ChatMessage } from "../../editor/chat/ChatMessage";
import { ChatComposer } from "../../editor/chat/ChatComposer";
import { InlineConfirmCard } from "../../editor/chat/InlineConfirmCard";
import { ChatErrorCard } from "../../editor/chat/ChatErrorCard";
import { useAgentPicker } from "../../../services/dltcafe/cli-agents";

export const AgentChat: React.FC<{ onClose: () => void; hint?: string }> = ({ onClose, hint }) => {
  const { messages, status, error, pendingConfirm, newChat, clearError } = useChatStore();
  const openSettings = useSettingsStore((s) => s.openSettings);
  const agent = useAgentPicker((s) => s.agent);
  const busy = status === "running" || status === "awaiting_confirm";
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (useAgentPicker.getState().agent === "api") useAgentPicker.getState().setAgent("claude-code");
  }, []);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [messages, pendingConfirm, error]);
  return (
    <aside className="flex h-full w-[360px] shrink-0 flex-col border-l border-border bg-bg-1">
      <header className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Bot size={15} className="text-accent" />
        <span className="flex-1 text-[13px] font-medium">Chat</span>
        <button type="button" onClick={newChat} disabled={busy || !messages.length} aria-label="New chat" className="grid h-7 w-7 place-items-center rounded-md hover:bg-bg-2 disabled:opacity-40"><Plus size={14} /></button>
        <button type="button" onClick={onClose} aria-label="Close chat" className="grid h-7 w-7 place-items-center rounded-md hover:bg-bg-2"><X size={14} /></button>
      </header>
      <div ref={ref} role="log" aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {!messages.length && (
          <p className="px-2 pt-8 text-center text-[11px] text-fg-muted">
            {hint ?? "Ask for changes to this carousel: “answer my notes”, “make slide 3's headline shorter”, “render the changed slides”."}
            {agent === "api" && " The API model can't reach carousels; pick Claude Code or Codex below."}
          </p>
        )}
        {messages.map((m, i) => <ChatMessage key={m.id} message={m} pending={busy && i === messages.length - 1 && m.role === "assistant"} />)}
        {pendingConfirm && <InlineConfirmCard call={pendingConfirm.call} />}
        {error && <ChatErrorCard error={error} onDismiss={clearError} onOpenSettings={openSettings} onNewChat={newChat} />}
      </div>
      <ChatComposer />
    </aside>
  );
};
