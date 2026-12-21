// DLT Cafe: the chat agents' API, shared by the desktop app (IPC) and the hub (paired browser tab).
//   GET  status                  -> { agents: AgentStatus[] }
//   POST connect   {agent}       -> AgentStatus   (registers the openreel MCP server with the CLI)
//   POST runs      {agent, prompt, cwd?, sessionId?, model?, codexSandbox?} -> { runId }
//   POST runs/<id>/respond {requestId, allow, message?}
//   POST runs/<id>/stop
//   GET  dev/status              -> DevStatus     (Dev chat: is the app's source repo here?)
//   POST dev/report {title, …}   -> BugReport     (fix/ branch + docs/bugs file + local context)
//   POST runs {agent: "claude-code", dev: true, prompt, sessionId?} runs in the source repo
//   (events: subscribe() from runner.ts; the hub streams them as server-sent events)
import { approvedPath } from "../carousel/config";
import { devRepo, devStatus, openBugReport, type BugReportInput } from "./dev";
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
    if (parts[0] === "dev" && parts[1] === "status" && method === "GET") return { status: 200, json: await devStatus() };
    if (parts[0] === "dev" && parts[1] === "report" && method === "POST") {
      const b = await body();
      const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : undefined);
      const input: BugReportInput = {
        title: s("title") ?? "Bug",
        description: s("description"),
        quoted: s("quoted"),
        route: s("route"),
        selection: b.selection,
        rendererLog: s("rendererLog"),
        mainLog: s("mainLog"),
        mcpCalls: b.mcpCalls,
        screenshot: s("screenshot"),
        appVersion: s("appVersion"),
        appCommit: s("appCommit"),
      };
      return { status: 200, json: await openBugReport(input) };
    }
    if (parts[0] === "runs" && parts.length === 1 && method === "POST") {
      const b = await body();
      if (!isAgent(b.agent)) return { status: 400, json: { error: "agent: claude-code or codex" } };
      if (b.dev === true) {
        // Dev chat: always the source repo (never a folder the page names), always Claude Code.
        const st = await devStatus();
        if (!st.available) return { status: 400, json: { error: st.reason ?? "Dev chat isn't available" } };
        if (!st.branch?.startsWith("fix/")) return { status: 400, json: { error: `Dev chat only runs on a fix/ branch; the repo is on ${st.branch}. Start a new report.` } };
        const runId = startRun({
          agent: "claude-code",
          dev: true,
          prompt: String(b.prompt ?? ""),
          cwd: devRepo(),
          ...(typeof b.sessionId === "string" && b.sessionId ? { sessionId: b.sessionId } : {}),
          ...(typeof b.model === "string" && b.model ? { model: b.model } : {}),
        });
        return { status: 200, json: { runId, cwd: devRepo() } };
      }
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
