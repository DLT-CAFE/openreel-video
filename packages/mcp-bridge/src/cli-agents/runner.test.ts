import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { respond, startRun, stopRun, subscribe, type AgentEvent } from "./runner";

// Fake CLIs that speak the same streams as `claude -p --output-format stream-json` and `codex exec --json`.
const FAKE_CLAUDE = `#!/usr/bin/env node
const rl = require("readline").createInterface({ input: process.stdin });
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const args = process.argv.slice(2);
if (args.includes("--sleep")) setInterval(() => {}, 1000);
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "user") {
    out({ type: "system", subtype: "init", session_id: "sess-1", model: "fake-opus" });
    out({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "touch x" } }] } });
    out({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "touch x" } } });
  } else if (m.type === "control_response") {
    const allowed = m.response.response.behavior === "allow";
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: allowed ? "ok" : "denied", is_error: !allowed }] } });
    out({ type: "assistant", message: { content: [{ type: "text", text: allowed ? "Done." : "Skipped." }] } });
    out({ type: "result", subtype: "success", is_error: false, session_id: "sess-1", total_cost_usd: 0.01, resume: args.includes("--resume") });
  }
});
rl.on("close", () => process.exit(0));
`;
const FAKE_CODEX = `#!/usr/bin/env node
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "thread.started", thread_id: "th-1" });
out({ type: "item.started", item: { id: "i1", type: "command_execution", command: "ls" } });
out({ type: "item.completed", item: { id: "i1", type: "command_execution", aggregated_output: "a\\nb", exit_code: 0 } });
out({ type: "item.completed", item: { id: "i2", type: "agent_message", text: "hi " + (process.argv.includes('sandbox_mode="read-only"') ? "ro" : "rw") } });
out({ type: "turn.completed" });
`;

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "cli-"));
  for (const [n, body] of [["claude", FAKE_CLAUDE], ["codex", FAKE_CODEX]] as const) {
    writeFileSync(path.join(dir, n), body);
    chmodSync(path.join(dir, n), 0o755);
  }
  process.env.OPENREEL_CLI_AGENT_PATH = dir;
});
afterAll(() => {
  delete process.env.OPENREEL_CLI_AGENT_PATH;
});

function collect(runId: string, onEvent?: (e: AgentEvent) => void): Promise<AgentEvent[]> {
  return new Promise((resolve) => {
    const seen: AgentEvent[] = [];
    subscribe(runId, (e) => {
      seen.push(e);
      onEvent?.(e);
      if (e.type === "done") resolve(seen);
    });
  });
}

describe("cli agent runner", () => {
  it("relays Claude Code's stream and waits for a permission answer", async () => {
    const runId = startRun({ agent: "claude-code", prompt: "make x", cwd: dir });
    const events = await collect(runId, (e) => {
      if (e.type === "permission") respond(runId, e.requestId, true);
    });
    const types = events.map((e) => e.type);
    expect(types).toEqual(["start", "session", "tool", "permission", "permission_answered", "tool_result", "text", "done"]);
    const done = events.at(-1) as Extract<AgentEvent, { type: "done" }>;
    expect(done).toMatchObject({ ok: true, exitCode: 0, sessionId: "sess-1", model: "fake-opus", costUsd: 0.01 });
    expect(events.find((e) => e.type === "text")).toMatchObject({ text: "Done." });
  });

  it("denies when the person says no", async () => {
    const runId = startRun({ agent: "claude-code", prompt: "make x", cwd: dir, sessionId: "sess-1" });
    const events = await collect(runId, (e) => {
      if (e.type === "permission") respond(runId, e.requestId, false);
    });
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({ ok: false });
    expect(events.find((e) => e.type === "text")).toMatchObject({ text: "Skipped." });
  });

  it("stop kills the process and nothing is approved", async () => {
    const runId = startRun({ agent: "claude-code", prompt: "make x", cwd: dir });
    const events = await collect(runId, (e) => {
      if (e.type === "permission") stopRun(runId);
    });
    const done = events.at(-1) as Extract<AgentEvent, { type: "done" }>;
    expect(done.ok).toBe(false);
    expect(done.error).toBe("Stopped");
    expect(events.find((e) => e.type === "permission_answered")).toMatchObject({ allow: false });
  });

  it("relays Codex exec --json, read-only by default", async () => {
    const events = await collect(startRun({ agent: "codex", prompt: "hi", cwd: dir }));
    expect(events.find((e) => e.type === "session")).toMatchObject({ sessionId: "th-1" });
    expect(events.find((e) => e.type === "tool")).toMatchObject({ name: "shell", input: { command: "ls" } });
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({ ok: true, summary: "a\nb" });
    expect(events.find((e) => e.type === "text")).toMatchObject({ text: "hi ro\n\n" });
    expect(events.at(-1)).toMatchObject({ type: "done", ok: true });
  });
});
