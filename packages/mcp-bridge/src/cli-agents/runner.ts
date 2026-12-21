// DLT Cafe: Claude Code and Codex as chat agents, on the person's own subscriptions.
//
// Cafe Content starts the CLI the person already uses (`claude`, `codex`) in non-interactive
// streaming-JSON mode, in the project folder, and relays what it does to the chat panel. The
// CLI signs in and talks to its provider itself: this module never reads, copies or stores
// either CLI's credentials and never calls the Anthropic or OpenAI APIs. It only runs the
// CLIs' own commands (`auth status`, `login status`, `mcp add`, `-p` / `exec`).
//
// Permission prompts: Claude Code asks its host (--permission-prompts host) over the
// stream-json control protocol; each request becomes a "permission" event the chat shows with
// Approve / Deny, and nothing is approved without an answer. Codex `exec` cannot ask, so it runs
// in a read-only sandbox by default (commands that would write fail instead of running).
// OpenReel's own MCP tools keep their confirmation in Cafe Content either way.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { shellPath } from "../carousel/config";
import { DEV_DISALLOWED_TOOLS, DEV_SYSTEM_NOTE } from "./dev";

export type AgentId = "claude-code" | "codex";
export const AGENTS: Record<AgentId, { name: string; bin: string }> = {
  "claude-code": { name: "Claude Code", bin: "claude" },
  codex: { name: "Codex", bin: "codex" },
};

/** How the openreel MCP server is started (registered with each CLI by Connect). */
export interface ShimCommand {
  readonly command: string;
  readonly args: string[];
  readonly env?: Record<string, string>;
}

export interface AgentStatus {
  readonly id: AgentId;
  readonly name: string;
  readonly installed: boolean;
  readonly path?: string;
  readonly version?: string;
  /** null when the CLI can't tell. */
  readonly signedIn: boolean | null;
  /** The openreel MCP server is registered with this CLI. */
  readonly connected: boolean;
  /** What to do next, in plain words, when it can't be used yet. */
  readonly help?: string;
}

export type AgentEvent =
  | { type: "start"; agent: AgentId; runId: string }
  | { type: "session"; sessionId: string; model?: string }
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; ok: boolean; summary: string }
  | { type: "permission"; requestId: string; tool: string; input: unknown; reason?: string }
  | { type: "permission_answered"; requestId: string; allow: boolean }
  | { type: "notice"; text: string }
  | { type: "done"; exitCode: number | null; ok: boolean; sessionId?: string; model?: string; error?: string; signInNeeded?: boolean; costUsd?: number };

export interface RunOptions {
  readonly agent: AgentId;
  readonly prompt: string;
  readonly cwd: string;
  /** Resume this CLI session (Claude session id / Codex thread id). */
  readonly sessionId?: string;
  readonly model?: string;
  /** Codex only: read-only (default) or workspace-write. */
  readonly codexSandbox?: "read-only" | "workspace-write";
  /** Dev chat: Claude Code on Cafe Content's own source (dev.ts), with its rules and hard blocks. */
  readonly dev?: boolean;
}

const SYSTEM_NOTE =
  "You are answering inside Cafe Content (DLT Cafe's fork of OpenReel). Use the openreel MCP tools to read and change the open project, carousels and brands " +
  "(get_editor_state, get_carousel, list_carousel_notes, update_carousel_slide, render_carousel_slide, reply_carousel_note…). Keep replies short.";

// ---------- running the CLIs' own commands ----------

function env(): NodeJS.ProcessEnv {
  const extra = process.env.OPENREEL_CLI_AGENT_PATH;
  return { ...process.env, PATH: extra ? `${extra}:${shellPath()}` : shellPath() };
}

function runCmd(bin: string, args: string[], timeoutMs = 15000, cwd?: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, { env: env(), cwd: cwd ?? os.homedir(), stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      resolve({ code: -1, out: "", err: String(e) });
      return;
    }
    const t = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout?.on("data", (d) => (out += d));
    child.stderr?.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: -1, out, err: err || String(e) });
    });
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code, out, err });
    });
  });
}

function which(bin: string): string | undefined {
  // OPENREEL_CLI_AGENT_PATH (tests, unusual installs) is searched before the login shell's PATH.
  for (const dir of [...(process.env.OPENREEL_CLI_AGENT_PATH ?? "").split(":"), ...shellPath().split(":")]) {
    const p = path.join(dir, bin);
    if (dir && existsSync(p)) return p;
  }
  return undefined;
}

const INSTALL_HELP: Record<AgentId, string> = {
  "claude-code": "Claude Code isn't installed. Install it from claude.com/code (or `npm install -g @anthropic-ai/claude-code`), run `claude` once in Terminal and sign in with your Claude subscription.",
  codex: "Codex isn't installed. Install it (`npm install -g @openai/codex`), run `codex` once in Terminal and sign in with ChatGPT.",
};
const SIGNIN_HELP: Record<AgentId, string> = {
  "claude-code": "Claude Code is signed out. Open Terminal, run `claude`, type /login and sign in with your Claude subscription, then try again.",
  codex: "Codex is signed out. Open Terminal, run `codex login` and sign in with ChatGPT, then try again.",
};

export async function agentStatus(id: AgentId): Promise<AgentStatus> {
  const { name, bin } = AGENTS[id];
  const p = which(bin);
  if (!p) return { id, name, installed: false, signedIn: null, connected: false, help: INSTALL_HELP[id] };
  const [ver, auth, mcp] = await Promise.all([
    runCmd(p, ["--version"], 8000),
    id === "claude-code" ? runCmd(p, ["auth", "status"], 15000) : runCmd(p, ["login", "status"], 15000),
    id === "claude-code" ? runCmd(p, ["mcp", "get", "openreel"], 20000) : runCmd(p, ["mcp", "get", "openreel"], 15000),
  ]);
  let signedIn: boolean | null = null;
  if (id === "claude-code") {
    try {
      signedIn = Boolean((JSON.parse(auth.out) as { loggedIn?: boolean }).loggedIn);
    } catch {
      signedIn = null;
    }
  } else {
    signedIn = auth.code === 0 && /logged in/i.test(auth.out + auth.err) && !/not logged in/i.test(auth.out + auth.err);
  }
  const connected = mcp.code === 0 && /openreel/.test(mcp.out);
  const help = signedIn === false ? SIGNIN_HELP[id] : !connected ? `Click Connect so ${name} can use Cafe Content's tools (it registers the openreel MCP server with ${name}).` : undefined;
  return { id, name, installed: true, path: p, version: ver.out.trim().split("\n")[0], signedIn, connected, ...(help ? { help } : {}) };
}

export async function detectAgents(): Promise<AgentStatus[]> {
  return Promise.all((Object.keys(AGENTS) as AgentId[]).map(agentStatus));
}

/** Registers the openreel MCP server with the CLI (user scope), using the CLI's own `mcp add`. */
export async function connectAgent(id: AgentId, shim: ShimCommand): Promise<AgentStatus> {
  const p = which(AGENTS[id].bin);
  if (!p) throw new Error(INSTALL_HELP[id]);
  const envArgs = Object.entries(shim.env ?? {}).flatMap(([k, v]) => (id === "claude-code" ? ["-e", `${k}=${v}`] : ["--env", `${k}=${v}`]));
  const args = id === "claude-code" ? ["mcp", "add", "--scope", "user", ...envArgs, "openreel", "--", shim.command, ...shim.args] : ["mcp", "add", ...envArgs, "openreel", "--", shim.command, ...shim.args];
  const r = await runCmd(p, args, 30000);
  if (r.code !== 0 && !/already exists/i.test(r.out + r.err)) throw new Error((r.err || r.out).trim() || `${AGENTS[id].name} couldn't add the server`);
  return agentStatus(id);
}

// ---------- runs ----------

interface RunState {
  readonly id: string;
  readonly agent: AgentId;
  readonly child: ChildProcessWithoutNullStreams;
  readonly events: AgentEvent[];
  readonly listeners: Set<(e: AgentEvent) => void>;
  readonly pending: Map<string, unknown>;
  done: boolean;
  stopped: boolean;
  sessionId?: string;
  model?: string;
}

const runs = new Map<string, RunState>();

export function getRun(id: string): { events: AgentEvent[]; done: boolean } | null {
  const r = runs.get(id);
  return r ? { events: r.events, done: r.done } : null;
}

/** Follow a run: replays what happened so far, then calls back live. Returns an unsubscribe. */
export function subscribe(id: string, fn: (e: AgentEvent) => void): () => void {
  const r = runs.get(id);
  if (!r) throw new Error(`No agent run ${id}`);
  for (const e of r.events) fn(e);
  if (r.done) return () => undefined;
  r.listeners.add(fn);
  return () => r.listeners.delete(fn);
}

function emit(r: RunState, e: AgentEvent): void {
  r.events.push(e);
  for (const fn of r.listeners) {
    try {
      fn(e);
    } catch {
      // a listener's problem is not the run's
    }
  }
  if (e.type === "done") {
    r.done = true;
    r.listeners.clear();
    // keep finished runs a little while for late subscribers
    setTimeout(() => runs.delete(r.id), 10 * 60_000).unref?.();
  }
}

const short = (v: unknown, n = 400): string => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s && s.length > n ? `${s.slice(0, n)}…` : s ?? "";
};

const SIGNIN_RE = /(failed to authenticate|not logged in|please (run )?\/?login|oauth session expired|invalid api key|authentication_error|401)/i;

export function startRun(opts: RunOptions): string {
  const { name, bin } = AGENTS[opts.agent];
  const p = which(bin);
  if (!p) throw new Error(INSTALL_HELP[opts.agent]);
  if (!existsSync(opts.cwd)) throw new Error(`The project folder doesn't exist: ${opts.cwd}`);
  if (opts.dev && opts.agent !== "claude-code") throw new Error("Dev chat runs Claude Code");
  const prompt = opts.prompt.trim();
  if (!prompt) throw new Error("Empty message");

  let args: string[];
  if (opts.agent === "claude-code") {
    args = ["-p", "--output-format", "stream-json", "--input-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-prompts", "host", "--append-system-prompt", opts.dev ? DEV_SYSTEM_NOTE : SYSTEM_NOTE];
    if (opts.dev) args.push(`--disallowedTools=${DEV_DISALLOWED_TOOLS.join(",")}`);
    if (opts.sessionId) args.push("--resume", opts.sessionId);
    if (opts.model) args.push("--model", opts.model);
  } else {
    const sandbox = opts.codexSandbox === "workspace-write" ? "workspace-write" : "read-only";
    const common = ["--json", "--skip-git-repo-check", "-c", `sandbox_mode="${sandbox}"`, ...(opts.model ? ["-m", opts.model] : [])];
    const text = opts.sessionId ? prompt : `${SYSTEM_NOTE}\n\n${prompt}`;
    args = opts.sessionId ? ["exec", "resume", ...common, opts.sessionId, text] : ["exec", ...common, text];
  }

  const child = spawn(p, args, { cwd: opts.cwd, env: env(), stdio: ["pipe", "pipe", "pipe"] });
  const r: RunState = { id: randomUUID(), agent: opts.agent, child, events: [], listeners: new Set(), pending: new Map(), done: false, stopped: false, ...(opts.sessionId ? { sessionId: opts.sessionId } : {}), ...(opts.model ? { model: opts.model } : {}) };
  runs.set(r.id, r);
  emit(r, { type: "start", agent: opts.agent, runId: r.id });

  const write = (obj: unknown) => {
    if (!child.stdin.destroyed) child.stdin.write(`${JSON.stringify(obj)}\n`);
  };
  if (opts.agent === "claude-code") write({ type: "user", message: { role: "user", content: prompt } });
  else child.stdin.end();

  let stderr = "";
  let lastError: string | undefined;
  let signIn = false;
  let streamed = false;
  let costUsd: number | undefined;
  let buf = "";

  const onClaude = (m: Record<string, any>) => {
    switch (m.type) {
      case "system":
        if (m.subtype === "init") {
          r.sessionId = m.session_id;
          r.model = m.model ?? r.model;
          emit(r, { type: "session", sessionId: m.session_id, ...(m.model ? { model: m.model } : {}) });
        }
        break;
      case "stream_event": {
        const ev = m.event ?? {};
        if (ev.type === "message_start") streamed = false;
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
          streamed = true;
          emit(r, { type: "text", text: ev.delta.text });
        }
        break;
      }
      case "assistant":
        for (const b of m.message?.content ?? []) {
          if (b.type === "text" && !streamed && b.text) emit(r, { type: "text", text: b.text });
          if (b.type === "tool_use") emit(r, { type: "tool", id: b.id, name: b.name, input: b.input });
        }
        streamed = false;
        if (m.message?.model && m.message.model !== "<synthetic>") r.model = m.message.model;
        break;
      case "user":
        for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
          if (b.type === "tool_result") {
            const text = Array.isArray(b.content) ? b.content.map((c: any) => c.text ?? "").join("\n") : b.content;
            emit(r, { type: "tool_result", id: b.tool_use_id, ok: !b.is_error, summary: short(text) });
          }
        }
        break;
      case "control_request": {
        const req = m.request ?? {};
        if (req.subtype === "can_use_tool") {
          r.pending.set(m.request_id, req.input);
          emit(r, { type: "permission", requestId: m.request_id, tool: req.tool_name, input: req.input, ...(req.decision_reason ? { reason: String(req.decision_reason) } : {}) });
        } else {
          write({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: `Cafe Content doesn't handle ${req.subtype}` } });
        }
        break;
      }
      case "result":
        costUsd = typeof m.total_cost_usd === "number" ? m.total_cost_usd : undefined;
        if (m.session_id) r.sessionId = m.session_id;
        if (m.is_error) {
          lastError = String(m.result ?? m.subtype ?? "The agent stopped with an error");
          if (SIGNIN_RE.test(lastError)) signIn = true;
        }
        child.stdin.end(); // one message per run; the CLI exits after its result
        break;
    }
  };

  const onCodex = (m: Record<string, any>) => {
    const it = m.item ?? {};
    switch (m.type) {
      case "thread.started":
        r.sessionId = m.thread_id;
        emit(r, { type: "session", sessionId: m.thread_id, ...(r.model ? { model: r.model } : {}) });
        break;
      case "item.started":
        if (it.type === "command_execution") emit(r, { type: "tool", id: it.id, name: "shell", input: { command: it.command } });
        if (it.type === "mcp_tool_call") emit(r, { type: "tool", id: it.id, name: `${it.server ?? "mcp"}.${it.tool ?? "tool"}`, input: it.arguments ?? {} });
        break;
      case "item.completed":
        if (it.type === "agent_message" && it.text) emit(r, { type: "text", text: `${it.text}\n\n` });
        else if (it.type === "command_execution") emit(r, { type: "tool_result", id: it.id, ok: it.exit_code === 0, summary: short(it.aggregated_output) });
        else if (it.type === "mcp_tool_call") emit(r, { type: "tool_result", id: it.id, ok: it.status !== "failed" && !it.error, summary: short(it.error?.message ?? it.result?.content?.map?.((c: any) => c.text ?? "").join("\n") ?? it.result) });
        else if (it.type === "file_change") emit(r, { type: "notice", text: `Changed ${(it.changes ?? []).map((c: any) => c.path).join(", ")}` });
        else if (it.type === "error") emit(r, { type: "notice", text: String(it.message ?? "error") });
        break;
      case "turn.failed":
      case "error":
        lastError = String(m.error?.message ?? m.message ?? "Codex stopped with an error");
        if (SIGNIN_RE.test(lastError)) signIn = true;
        break;
    }
  };

  child.stdout.on("data", (d: Buffer) => {
    buf += d.toString();
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("{")) continue;
      try {
        const m = JSON.parse(line) as Record<string, any>;
        (opts.agent === "claude-code" ? onClaude : onCodex)(m);
      } catch {
        // not a JSON line
      }
    }
  });
  child.stderr.on("data", (d: Buffer) => {
    stderr = (stderr + d.toString()).slice(-4000);
  });
  child.on("error", (e) => {
    lastError = String(e);
  });
  child.on("close", (code) => {
    for (const id of r.pending.keys()) emit(r, { type: "permission_answered", requestId: id, allow: false });
    r.pending.clear();
    if (!lastError && code !== 0 && !r.stopped) lastError = stderr.trim().split("\n").slice(-3).join("\n") || `${name} exited with code ${code}`;
    if (lastError && SIGNIN_RE.test(lastError + stderr)) signIn = true;
    emit(r, {
      type: "done",
      exitCode: code,
      ok: !r.stopped && code === 0 && !lastError,
      ...(r.sessionId ? { sessionId: r.sessionId } : {}),
      ...(r.model ? { model: r.model } : {}),
      ...(r.stopped ? { error: "Stopped" } : lastError ? { error: signIn ? `${lastError}\n\n${SIGNIN_HELP[opts.agent]}` : lastError } : {}),
      ...(signIn ? { signInNeeded: true } : {}),
      ...(costUsd !== undefined ? { costUsd } : {}),
    });
  });
  return r.id;
}

/** Answer a permission prompt (Claude Code). Nothing is approved without this. */
export function respond(runId: string, requestId: string, allow: boolean, message?: string): void {
  const r = runs.get(runId);
  if (!r || r.done) throw new Error("That agent run has finished");
  if (!r.pending.has(requestId)) throw new Error("No such permission request (already answered?)");
  const input = r.pending.get(requestId);
  r.pending.delete(requestId);
  const response = allow ? { behavior: "allow", updatedInput: input ?? {} } : { behavior: "deny", message: message || "The person denied this in Cafe Content." };
  if (!r.child.stdin.destroyed) r.child.stdin.write(`${JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: requestId, response } })}\n`);
  emit(r, { type: "permission_answered", requestId, allow });
}

/** Stop button: kills the CLI process. */
export function stopRun(runId: string): void {
  const r = runs.get(runId);
  if (!r || r.done) return;
  r.stopped = true;
  r.child.kill("SIGTERM");
  setTimeout(() => {
    if (!r.done) r.child.kill("SIGKILL");
  }, 3000).unref?.();
}

/** Projects without a folder of their own run here. */
export function defaultAgentCwd(): string {
  const d = path.join(os.homedir(), "DLT-Cafe");
  return existsSync(d) ? d : os.homedir();
}
