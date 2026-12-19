// DLT Cafe: the chat agents' API, shared by the desktop app (IPC) and the hub (paired browser tab).
//   GET  status                  -> { agents: AgentStatus[] }
//   POST connect   {agent}       -> AgentStatus   (registers the openreel MCP server with the CLI)
//   POST runs      {agent, prompt, cwd?, sessionId?, model?, codexSandbox?} -> { runId }
//   POST runs/<id>/respond {requestId, allow, message?}
//   POST runs/<id>/stop
//   (events: subscribe() from runner.ts; the hub streams them as server-sent events)
import { approvedPath } from "../carousel/config";
import { AGENTS, connectAgent, defaultAgentCwd, detectAgents, respond, startRun, stopRun, type AgentId, type ShimCommand } from "./runner";

export type AgentApiReply = { status: number; json: unknown };

const isAgent = (v: unknown): v is AgentId => typeof v === "string" && v in AGENTS;

export async function handleAgentApi(method: string, rel: string, readBody: () => Promise<string>, shim: ShimCommand): Promise<AgentApiReply> {
  const parts = rel.split("/").filter(Boolean);
  const body = async (): Promise<Record<string, unknown>> => {
    const raw = await readBody();
    if (!raw) return {};
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  };
  try {
    if (parts[0] === "status" && method === "GET") return { status: 200, json: { agents: await detectAgents() } };
    if (parts[0] === "connect" && method === "POST") {
      const b = await body();
      if (!isAgent(b.agent)) return { status: 400, json: { error: "agent: claude-code or codex" } };
      return { status: 200, json: await connectAgent(b.agent, shim) };
    }
    if (parts[0] === "runs" && parts.length === 1 && method === "POST") {
      const b = await body();
      if (!isAgent(b.agent)) return { status: 400, json: { error: "agent: claude-code or codex" } };
      // The CLI runs in the project folder, which must be inside an approved folder (OPENREEL_MEDIA_ROOTS, default ~/DLT-Cafe).
      const cwd = typeof b.cwd === "string" && b.cwd.trim() ? approvedPath(b.cwd) : defaultAgentCwd();
      if (!cwd) return { status: 400, json: { error: "The project folder must be inside an approved folder (~/DLT-Cafe by default)" } };
      const runId = startRun({
        agent: b.agent,
        prompt: String(b.prompt ?? ""),
        cwd,
        ...(typeof b.sessionId === "string" && b.sessionId ? { sessionId: b.sessionId } : {}),
        ...(typeof b.model === "string" && b.model ? { model: b.model } : {}),
        ...(b.codexSandbox === "workspace-write" ? { codexSandbox: "workspace-write" as const } : {}),
      });
      return { status: 200, json: { runId, cwd } };
    }
    if (parts[0] === "runs" && parts[2] === "respond" && method === "POST") {
      const b = await body();
      respond(parts[1], String(b.requestId ?? ""), b.allow === true, typeof b.message === "string" ? b.message : undefined);
      return { status: 200, json: { ok: true } };
    }
    if (parts[0] === "runs" && parts[2] === "stop" && method === "POST") {
      stopRun(parts[1]);
      return { status: 200, json: { ok: true } };
    }
    return { status: 404, json: { error: "Not found" } };
  } catch (e) {
    return { status: 400, json: { error: e instanceof Error ? e.message : String(e) } };
  }
}
