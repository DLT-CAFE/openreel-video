import type { JSX } from "react";
import { User } from "@/icons/lucide-compat";
import type { ChatMessage as ChatMessageData } from "../../../stores/chat-store";
import { MarkdownMessage } from "./MarkdownMessage";
import { ToolCallCard } from "./ToolCallCard";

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

export function ChatMessage({
  message,
  pending = false,
}: {
  message: ChatMessageData;
  pending?: boolean;
}): JSX.Element {
  const isUser = message.role === "user";

  return (
    <div className="flex gap-2">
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
