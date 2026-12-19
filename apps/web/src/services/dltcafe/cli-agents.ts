// DLT Cafe: Claude Code and Codex as chat agents (on the person's subscriptions, no API keys).
// The desktop app runs the CLI in its main process (IPC); a paired browser tab asks the local
// openreel-mcp hub to run it (/agents/k/<code>/…, pairing code + Origin check). Either way the CLI
// signs in by itself; Cafe Content never sees its credentials. The chat store hands a turn here
// when the picker says so; the stream lands in the same chat messages, tool cards and confirm card.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ConfirmDecision, ToolCall } from "@openreel/agent";
import { DEFAULT_HUB_PORT, useWebMcpBridge } from "./mcp-web-bridge";
import { useCarouselStore } from "./carousel";

export type ChatAgent = "api" | "claude-code" | "codex";
export type CliAgentId = Exclude<ChatAgent, "api">;

export interface CliAgentStatus {
  readonly id: CliAgentId;
  readonly name: string;
  readonly installed: boolean;
  readonly version?: string;
  readonly signedIn: boolean | null;
  readonly connected: boolean;
  readonly help?: string;
}

export type CliEvent =
  | { type: "start"; agent: CliAgentId; runId: string }
  | { type: "session"; sessionId: string; model?: string }
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; ok: boolean; summary: string }
  | { type: "permission"; requestId: string; tool: string; input: unknown; reason?: string }
  | { type: "permission_answered"; requestId: string; allow: boolean }
  | { type: "notice"; text: string }
  | { type: "done"; exitCode: number | null; ok: boolean; sessionId?: string; model?: string; error?: string; signInNeeded?: boolean; costUsd?: number };

export const AGENT_NAMES: Record<ChatAgent, string> = { api: "API model (Settings)", "claude-code": "Claude Code", codex: "Codex" };

// ---------- transport ----------

const desktopAgents = () => (typeof window !== "undefined" && window.openreel?.platform === "desktop" ? window.openreel.dltcafe?.agents : undefined);

function hubBase(): string | null {
  const { code, port, status } = useWebMcpBridge.getState();
  if (!code || status === "bad-code") return null;
  return `http://127.0.0.1:${port || DEFAULT_HUB_PORT}/agents/k/${encodeURIComponent(code)}/`;
}

export async function agentApi<T = unknown>(method: "GET" | "POST", rel: string, body?: unknown): Promise<T> {
  const d = desktopAgents();
  if (d) return (await d.api(method, rel, body)) as T;
  const base = hubBase();
  if (!base) throw new Error("Pair this browser with the local bridge (Settings > MCP) to chat with Claude Code or Codex.");
  let res: Response;
  try {
    res = await fetch(base + rel, { method, cache: "no-store", ...(body !== undefined ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}) });
  } catch {
    throw new Error("Couldn't reach the local OpenReel bridge. Is openreel-mcp running?");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

/** Follow a run's events; returns a stop-following function. */
export function followRun(runId: string, onEvent: (e: CliEvent) => void): () => void {
  const d = desktopAgents();
  if (d) return d.subscribe(runId, (e) => onEvent(e as CliEvent));
  const base = hubBase();
  if (!base) {
    onEvent({ type: "done", exitCode: null, ok: false, error: "The browser isn't paired any more." });
    return () => undefined;
  }
  const ctrl = new AbortController();
  void (async () => {
    try {
      const res = await fetch(`${base}runs/${runId}/events`, { signal: ctrl.signal, cache: "no-store" });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (line) onEvent(JSON.parse(line.slice(6)) as CliEvent);
        }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) onEvent({ type: "done", exitCode: null, ok: false, error: `Lost the agent's stream: ${e instanceof Error ? e.message : String(e)}` });
    }
  })();
  return () => ctrl.abort();
}

// ---------- the picker ----------

interface AgentPickerState {
  agent: ChatAgent;
  /** Codex can't ask for permission in exec mode: read-only unless the person turns this on. */
  codexWrite: boolean;
  models: Partial<Record<CliAgentId, string>>;
  /** CLI session per chat conversation + agent, so follow-ups resume. */
  sessions: Record<string, string>;
  status: Partial<Record<CliAgentId, CliAgentStatus>>;
  checking: boolean;
  setAgent: (a: ChatAgent) => void;
  setCodexWrite: (v: boolean) => void;
  setModel: (a: CliAgentId, m: string) => void;
  refresh: () => Promise<void>;
  connect: (a: CliAgentId) => Promise<void>;
}

export const useAgentPicker = create<AgentPickerState>()(
  persist(
    (set, get) => ({
      agent: "api",
      codexWrite: false,
      models: {},
      sessions: {},
      status: {},
      checking: false,
      setAgent: (agent) => {
        set({ agent });
        if (agent !== "api" && !get().status[agent]) void get().refresh();
      },
      setCodexWrite: (codexWrite) => set({ codexWrite }),
      setModel: (a, m) => set((s) => ({ models: { ...s.models, [a]: m.trim() || undefined } })),
      refresh: async () => {
        set({ checking: true });
        try {
          const r = await agentApi<{ agents: CliAgentStatus[] }>("GET", "status");
          set({ status: Object.fromEntries(r.agents.map((a) => [a.id, a])) });
        } finally {
          set({ checking: false });
        }
      },
      connect: async (a) => {
        const st = await agentApi<CliAgentStatus>("POST", "connect", { agent: a });
        set((s) => ({ status: { ...s.status, [a]: st } }));
      },
    }),
    { name: "dltcafe-chat-agent", partialize: (s) => ({ agent: s.agent, codexWrite: s.codexWrite, models: s.models, sessions: s.sessions }) },
  ),
);

// ---------- one chat turn ----------

/** The slice of the chat store a CLI turn writes to (kept structural so chat-store stays the owner). */
export interface CliTurnTarget {
  readonly conversationId: string;
  appendText(text: string): void;
  upsertTool(id: string, patch: { name?: string; args?: Record<string, unknown>; status: "running" | "done" | "error" | "rejected"; summary?: string; ok?: boolean }): void;
  setNotice(text: string): void;
  askConfirm(call: ToolCall): Promise<ConfirmDecision>;
  finish(result: { error?: string }): void;
  setAbort(abort: () => void): void;
}

/** Folder the CLI works in: the open carousel's run folder, else the server's default (~/DLT-Cafe). */
function agentCwd(): string | undefined {
  return useCarouselStore.getState().view?.doc.runDir;
}

export async function runCliTurn(agent: CliAgentId, prompt: string, t: CliTurnTarget): Promise<void> {
  const picker = useAgentPicker.getState();
  const sessionKey = `${t.conversationId}:${agent}`;
  const name = AGENT_NAMES[agent];
  let runId: string;
  try {
    const cwd = agentCwd();
    const r = await agentApi<{ runId: string; cwd: string }>("POST", "runs", {
      agent,
      prompt,
      ...(cwd ? { cwd } : {}),
      ...(picker.sessions[sessionKey] ? { sessionId: picker.sessions[sessionKey] } : {}),
      ...(picker.models[agent] ? { model: picker.models[agent] } : {}),
      ...(agent === "codex" && picker.codexWrite ? { codexSandbox: "workspace-write" } : {}),
    });
    runId = r.runId;
  } catch (e) {
    t.finish({ error: e instanceof Error ? e.message : String(e) });
    return;
  }
  let model: string | undefined;
  let approveRest = false;
  let stopped = false;
  t.setAbort(() => {
    stopped = true;
    void agentApi("POST", `runs/${runId}/stop`).catch(() => undefined);
  });
  await new Promise<void>((resolve) => {
    const off = followRun(runId, (e) => {
      switch (e.type) {
        case "session":
          useAgentPicker.setState((s) => ({ sessions: { ...s.sessions, [sessionKey]: e.sessionId } }));
          model = e.model ?? model;
          break;
        case "text":
          t.appendText(e.text);
          break;
        case "tool":
          t.upsertTool(e.id, { name: e.name, args: (e.input && typeof e.input === "object" ? e.input : { value: e.input }) as Record<string, unknown>, status: "running" });
          break;
        case "tool_result":
          t.upsertTool(e.id, { status: e.ok ? "done" : "error", summary: e.summary, ok: e.ok });
          break;
        case "notice":
          t.appendText(`\n_${e.text}_\n`);
          break;
        case "permission": {
          if (approveRest) {
            void agentApi("POST", `runs/${runId}/respond`, { requestId: e.requestId, allow: true });
            break;
          }
          const call: ToolCall = { id: e.requestId, name: `${name}: ${e.tool}`, args: (e.input && typeof e.input === "object" ? e.input : { value: e.input }) as Record<string, unknown> };
          void t.askConfirm(call).then((d) => {
            if (stopped) return;
            if (d === "approve_for_turn") approveRest = true;
            void agentApi("POST", `runs/${runId}/respond`, { requestId: e.requestId, allow: d !== "reject" }).catch(() => undefined);
          });
          break;
        }
        case "done": {
          model = e.model ?? model;
          if (e.sessionId) useAgentPicker.setState((s) => ({ sessions: { ...s.sessions, [sessionKey]: e.sessionId! } }));
          const bits = [`Answered by ${name}`, model, e.costUsd ? `$${e.costUsd.toFixed(3)} of plan usage` : undefined, stopped ? "stopped" : `exit ${e.exitCode ?? "?"}`].filter(Boolean);
          t.setNotice(bits.join(" · "));
          if (e.signInNeeded) void useAgentPicker.getState().refresh().catch(() => undefined);
          t.finish(stopped || e.ok ? {} : { error: e.error ?? `${name} stopped` });
          off();
          resolve();
          break;
        }
      }
    });
  });
}
