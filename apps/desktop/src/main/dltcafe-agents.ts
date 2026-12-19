// DLT Cafe: Claude Code / Codex as chat agents in the desktop app. The renderer calls the shared
// agents API (packages/mcp-bridge/src/cli-agents) over IPC; the CLI runs in this main process with
// the login shell's PATH, and its events go back to the window that started the run.
import { app, ipcMain, type WebContents } from "electron";
import path from "node:path";
import { z } from "zod";
import { handleAgentApi } from "../../../../packages/mcp-bridge/src/cli-agents/api";
import { subscribe } from "../../../../packages/mcp-bridge/src/cli-agents/runner";
import { handle } from "./ipc";

function shim() {
  const script = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "dist", "mcp-shim", "index.js")
    : path.join(__dirname, "../mcp-shim/index.js");
  return { command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" } };
}

export function installAgentIpc(): void {
  handle("dltcafe:agents:api", z.object({ method: z.enum(["GET", "POST"]), rel: z.string().max(500), body: z.unknown().optional() }), async ({ method, rel, body }) => {
    const reply = await handleAgentApi(method, rel, async () => (body === undefined ? "" : JSON.stringify(body)), shim());
    if (reply.status >= 400) throw new Error((reply.json as { error?: string }).error ?? `Agent API error ${reply.status}`);
    return reply.json;
  });
  ipcMain.handle("dltcafe:agents:subscribe", (event, raw) => {
    const runId = z.string().uuid().parse(raw);
    const wc: WebContents = event.sender;
    const off = subscribe(runId, (e) => {
      if (!wc.isDestroyed()) wc.send("dltcafe:agents:event", runId, e);
    });
    wc.once("destroyed", off);
    return true;
  });
}
