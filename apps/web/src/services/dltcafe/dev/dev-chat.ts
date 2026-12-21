// DLT Cafe: Dev chat. Report a bug from inside Cafe Content and have Claude Code fix it in the app's
// own source, on a fix/ branch. The first message opens a bug report (docs/bugs/<id>.md plus local
// context: renderer and main logs, recent tool calls, a screenshot, the screen and selection, app
// version and commit), then each message is a Claude Code turn in the repo. Every edit and command
// Claude Code wants to make comes here for Approve / Deny; pushing and /Applications are blocked
// outright by the server (packages/mcp-bridge/src/cli-agents/dev.ts).
import { create } from "zustand";
import type { ChatMessage, ToolCallView } from "../../../stores/chat-store";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";
import { useCarouselStore } from "../carousel";
import { agentApi, followRun, type CliEvent } from "../cli-agents";
import { recentRendererLog } from "./log-buffer";
import { recentToolCalls } from "./recent-calls";

export interface DevStatus {
  readonly available: boolean;
  readonly reason?: string;
  readonly repo?: string;
  readonly branch?: string;
  readonly commit?: string;
  readonly dirty?: boolean;
}

export interface BugReport {
  readonly bugId: string;
  readonly branch: string;
  readonly repo: string;
  readonly file: string;
  readonly contextDir: string;
}

export interface DevPermission {
  readonly runId: string;
  readonly requestId: string;
  readonly tool: string;
  readonly input: unknown;
  readonly reason?: string;
}

interface DevChatState {
  open: boolean;
  status: DevStatus | null;
  messages: ChatMessage[];
  running: boolean;
  runId: string | null;
  sessionId: string | null;
  bug: BugReport | null;
  /** Quoted chat message or tool result the report starts from. */
  quote: string | null;
  /** Screenshot taken when Dev chat was opened, before the panel covered the screen. */
  screenshot: string | null;
  permission: DevPermission | null;
  approveRest: boolean;
  error: string | null;
  notice: string | null;
  checkStatus(): Promise<void>;
  openWith(quote?: string): Promise<void>;
  close(): void;
  toggle(): Promise<void>;
  newReport(): void;
  send(text: string): Promise<void>;
  stop(): void;
  answer(allow: boolean, rest?: boolean): void;
}

const uid = () => `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const dev = () => (typeof window !== "undefined" ? window.openreel?.dltcafe?.dev : undefined);

function buildCommit(): string | undefined {
  try {
    return typeof __DLTCAFE_BUILD_COMMIT__ === "string" ? __DLTCAFE_BUILD_COMMIT__ : undefined;
  } catch {
    return undefined;
  }
}

/** Where the person is and what is selected, for the report. */
function screenContext() {
  const project = useProjectStore.getState().project;
  const carousel = useCarouselStore.getState().view;
  const ui = useUIStore.getState() as unknown as { selectedItems?: unknown[] };
  const route = typeof window !== "undefined" ? `${window.location.hash || "#/"}${carousel ? " (carousel studio open)" : ""}` : "?";
  return {
    route,
    selection: {
      project: project ? { id: project.id, name: project.name, width: project.settings?.width, height: project.settings?.height } : null,
      selectedItems: (ui.selectedItems ?? []).slice(0, 50),
      carousel: carousel ? { id: (carousel.doc as unknown as { id?: string }).id, runDir: carousel.doc.runDir } : null,
    },
  };
}

function firstLine(text: string): string {
  const line = text.split("\n").find((l) => l.trim()) ?? "Bug";
  return line.length > 80 ? `${line.slice(0, 77)}…` : line;
}

export const useDevChat = create<DevChatState>((set, get) => {
  const patchAssistant = (fn: (m: ChatMessage) => ChatMessage) =>
    set((s) => {
      const msgs = [...s.messages];
      const i = msgs.length - 1;
      if (i < 0 || msgs[i].role !== "assistant") msgs.push(fn({ id: uid(), role: "assistant", text: "", toolCalls: [] }));
      else msgs[i] = fn(msgs[i]);
      return { messages: msgs };
    });

  const upsertTool = (id: string, patch: Partial<ToolCallView>) =>
    patchAssistant((m) => {
      const idx = m.toolCalls.findIndex((t) => t.id === id);
      const toolCalls = [...m.toolCalls];
      if (idx < 0) toolCalls.push({ id, name: patch.name ?? "tool", args: patch.args ?? {}, status: patch.status ?? "running", ...(patch.result ? { result: patch.result } : {}) });
      else toolCalls[idx] = { ...toolCalls[idx], ...patch };
      return { ...m, toolCalls };
    });

  const onEvent = (runId: string, e: CliEvent, done: () => void) => {
    switch (e.type) {
      case "session":
        set({ sessionId: e.sessionId });
        break;
      case "text":
        patchAssistant((m) => ({ ...m, text: m.text + e.text }));
        break;
      case "tool":
        upsertTool(e.id, { name: e.name, args: (e.input && typeof e.input === "object" ? e.input : { value: e.input }) as Record<string, unknown>, status: "running" });
        break;
      case "tool_result":
        upsertTool(e.id, { status: e.ok ? "done" : "error", result: { ok: e.ok, summary: e.summary } });
        break;
      case "notice":
        patchAssistant((m) => ({ ...m, text: `${m.text}\n_${e.text}_\n` }));
        break;
      case "permission":
        if (get().approveRest) {
          void agentApi("POST", `runs/${runId}/respond`, { requestId: e.requestId, allow: true }).catch(() => undefined);
        } else {
          set({ permission: { runId, requestId: e.requestId, tool: e.tool, input: e.input, reason: e.reason } });
        }
        break;
      case "permission_answered":
        if (get().permission?.requestId === e.requestId) set({ permission: null });
        break;
      case "done": {
        const bits = ["Claude Code", e.model, e.costUsd ? `$${e.costUsd.toFixed(3)} of plan usage` : undefined, `exit ${e.exitCode ?? "?"}`].filter(Boolean);
        set({
          running: false,
          runId: null,
          permission: null,
          approveRest: false,
          notice: bits.join(" · "),
          ...(e.sessionId ? { sessionId: e.sessionId } : {}),
          ...(e.ok ? {} : { error: e.error ?? "Claude Code stopped" }),
        });
        done();
        break;
      }
    }
  };

  return {
    open: false,
    status: null,
    messages: [],
    running: false,
    runId: null,
    sessionId: null,
    bug: null,
    quote: null,
    screenshot: null,
    permission: null,
    approveRest: false,
    error: null,
    notice: null,

    async checkStatus() {
      try {
        set({ status: await agentApi<DevStatus>("GET", "dev/status") });
      } catch (e) {
        set({ status: { available: false, reason: e instanceof Error ? e.message : String(e) } });
      }
    },

    async openWith(quote) {
      // Capture first, so the screenshot shows the app rather than this panel.
      let screenshot: string | null = null;
      if (!get().open) screenshot = (await dev()?.capture().catch(() => null)) ?? null;
      set((s) => ({ open: true, ...(quote ? { quote } : {}), ...(screenshot ? { screenshot } : {}), error: null, ...(s.bug ? {} : {}) }));
      void get().checkStatus();
    },

    close() {
      set({ open: false });
    },

    async toggle() {
      if (get().open) get().close();
      else await get().openWith();
    },

    newReport() {
      if (get().running) return;
      set({ messages: [], bug: null, sessionId: null, quote: null, error: null, notice: null, permission: null, approveRest: false });
      void get().checkStatus();
    },

    async send(text) {
      const body = text.trim();
      if (!body || get().running) return;
      set((s) => ({ running: true, error: null, notice: null, messages: [...s.messages, { id: uid(), role: "user", text: body, toolCalls: [] }] }));
      try {
        let bug = get().bug;
        if (!bug) {
          const ctx = screenContext();
          const [mainLog, info] = await Promise.all([dev()?.mainLog(200).catch(() => undefined), dev()?.appInfo().catch(() => undefined)]);
          bug = await agentApi<BugReport>("POST", "dev/report", {
            title: firstLine(body),
            description: body,
            ...(get().quote ? { quoted: get().quote } : {}),
            route: ctx.route,
            selection: ctx.selection,
            rendererLog: recentRendererLog(200),
            ...(mainLog ? { mainLog } : {}),
            mcpCalls: recentToolCalls(20),
            ...(get().screenshot ? { screenshot: get().screenshot } : {}),
            appVersion: info ? `${info.version}${info.packaged ? "" : " (dev)"}` : undefined,
            appCommit: buildCommit(),
          });
          set({ bug, screenshot: null });
          void get().checkStatus();
        }
        const prompt = get().sessionId
          ? body
          : [
              `Bug report: ${bug.file} (branch ${bug.branch}).`,
              `Context folder: ${bug.contextDir}/ — renderer.log, main.log, mcp-calls.json, context.json and screenshot.png if present.`,
              get().quote ? `Reported from this chat message:\n"""\n${get().quote}\n"""` : "",
              `Det says:\n${body}`,
            ]
              .filter(Boolean)
              .join("\n\n");
        const r = await agentApi<{ runId: string }>("POST", "runs", { agent: "claude-code", dev: true, prompt, ...(get().sessionId ? { sessionId: get().sessionId } : {}) });
        set({ runId: r.runId });
        await new Promise<void>((resolve) => {
          const off = followRun(r.runId, (e) =>
            onEvent(r.runId, e, () => {
              off();
              resolve();
            }),
          );
        });
      } catch (e) {
        set({ running: false, runId: null, error: e instanceof Error ? e.message : String(e) });
      }
    },

    stop() {
      const id = get().runId;
      if (id) void agentApi("POST", `runs/${id}/stop`).catch(() => undefined);
    },

    answer(allow, rest) {
      const p = get().permission;
      if (!p) return;
      set({ permission: null, ...(allow && rest ? { approveRest: true } : {}) });
      void agentApi("POST", `runs/${p.runId}/respond`, { requestId: p.requestId, allow }).catch((e: Error) => set({ error: e.message }));
    },
  };
});

/** Open Dev chat from anywhere, optionally quoting a message. */
export function openDevChat(quote?: string): void {
  void useDevChat.getState().openWith(quote);
}

/** A chat message as text, for "Report as bug". */
export function quoteMessage(m: ChatMessage): string {
  const tools = m.toolCalls
    .map((t) => `- ${t.name} ${JSON.stringify(t.args).slice(0, 300)} → ${t.status}${t.result ? `: ${t.result.summary}` : ""}`)
    .join("\n");
  return [`${m.role === "user" ? "User" : "AI"}: ${m.text.trim()}`, tools ? `Tool calls:\n${tools}` : ""].filter(Boolean).join("\n").slice(0, 4000);
}
