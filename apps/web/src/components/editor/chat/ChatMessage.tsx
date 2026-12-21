import type { JSX } from "react";
import { useState } from "react";
import { Bug, MoreHorizontal } from "lucide-react";
import { User } from "@/icons/lucide-compat";
import type { ChatMessage as ChatMessageData } from "../../../stores/chat-store";
import { MarkdownMessage } from "./MarkdownMessage";
import { ToolCallCard } from "./ToolCallCard";
import { openDevChat, quoteMessage, useDevChat } from "../../../services/dltcafe/dev/dev-chat"; // DLT Cafe

/** DLT Cafe: the AI's mark in chat. An orbit that turns while the reply is being made, still when done. */
function AiMark({ active }: { active: boolean }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      aria-label={active ? "AI is working" : "AI"}
      role="img"
      className={active ? "animate-spin [animation-duration:1.1s]" : undefined}
    >
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" className={active ? "animate-pulse" : undefined} />
    </svg>
  );
}

/** DLT Cafe: the ⋯ on a message: "Report as bug" opens Dev chat with the message quoted. */
function MessageMenu({ message }: { message: ChatMessageData }): JSX.Element | null {
  const available = useDevChat((s) => s.status?.available);
  const [open, setOpen] = useState(false);
  if (!available) return null;
  return (
    <div className="absolute right-0 top-0">
      <button
        type="button"
        aria-label="Message actions"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className={`grid h-6 w-6 place-items-center rounded-md text-fg-muted hover:bg-hover hover:text-fg ${open ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-7 z-20 min-w-[170px] rounded-md border border-border bg-bg-elev p-1 shadow-lg">
          <button
            type="button"
            role="menuitem"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpen(false);
              openDevChat(quoteMessage(message));
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-fg-2 hover:bg-hover hover:text-fg"
          >
            <Bug size={13} /> Report as bug (Dev chat)
          </button>
        </div>
      )}
    </div>
  );
}

export function ChatMessage({
  message,
  pending = false,
  showMenu = true,
}: {
  message: ChatMessageData;
  pending?: boolean;
  /** DLT Cafe: the ⋯ menu (off inside Dev chat itself). */
  showMenu?: boolean;
}): JSX.Element {
  const isUser = message.role === "user";

  return (
    <div className="group relative flex gap-2">
      {showMenu && !pending && <MessageMenu message={message} />}
      <div
        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md ${
          isUser ? "bg-bg-2 text-fg-2" : "bg-accent-soft text-accent"
        }`}
      >
        {isUser ? <User size={13} /> : <AiMark active={pending} />}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {message.text && (isUser ? (
          <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-fg">
            {message.text}
          </div>
        ) : (
          <MarkdownMessage text={message.text} />
        ))}
        {!isUser && pending && !message.text && message.toolCalls.length === 0 && (
          <div className="flex items-center gap-1.5 py-1 text-[12px] text-fg-muted" role="status">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
            <span>Thinking…</span>
          </div>
        )}
        {message.toolCalls.length > 0 && (
          <details className="space-y-1">
            <summary className="cursor-pointer select-none rounded py-1 text-[12px] text-fg-muted hover:text-fg">
              AI activity ({message.toolCalls.length})
              {message.toolCalls.some((call) => call.status === "running" || call.status === "retrying") && " · Working…"}
              {message.toolCalls.some((call) => call.status === "error") && (
                <span className="text-status-error"> · Failed step</span>
              )}
            </summary>
            {message.toolCalls.map((call) => (
              <ToolCallCard key={call.id} call={call} />
            ))}
          </details>
        )}
        {!isUser && message.notice && (
          <div className="rounded-md border border-border bg-bg-2/70 px-2.5 py-2 text-[11px] leading-relaxed text-fg-2">
            {message.notice}
          </div>
        )}
      </div>
    </div>
  );
}
