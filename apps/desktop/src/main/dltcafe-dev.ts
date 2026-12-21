// DLT Cafe: Dev chat support in the main process. Keeps the last lines of main-process output for bug
// reports, captures the window that asked, and reports the app version. The chat itself runs through
// the agents API (packages/mcp-bridge/src/cli-agents/dev.ts).
import { app, BrowserWindow, ipcMain } from "electron";
import { z } from "zod";
import { handle } from "./ipc";

const MAX_LINES = 400;
const lines: string[] = [];
let installed = false;

function capture(level: string, args: unknown[]): void {
  const text = args
    .map((a) => (typeof a === "string" ? a : a instanceof Error ? `${a.message}\n${a.stack ?? ""}` : (() => { try { return JSON.stringify(a); } catch { return String(a); } })()))
    .join(" ");
  lines.push(`${new Date().toISOString()} [${level}] ${text}`);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
}

/** Start keeping main-process console output (call once, early). */
export function captureMainLog(): void {
  if (installed) return;
  installed = true;
  for (const level of ["log", "info", "warn", "error"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      capture(level, args);
      orig(...args);
    };
  }
  process.on("uncaughtExceptionMonitor", (e) => capture("uncaught", [e]));
}

export function installDevIpc(): void {
  captureMainLog();
  handle("dltcafe:dev:mainLog", z.object({ lines: z.number().int().min(1).max(MAX_LINES).optional() }).optional(), (args) => lines.slice(-(args?.lines ?? 200)).join("\n"));
  handle("dltcafe:dev:appInfo", z.undefined(), () => ({ version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron }));
  // Screenshot of the window that sent the request, as base64 PNG.
  ipcMain.handle("dltcafe:dev:capture", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return null;
    const img = await win.webContents.capturePage();
    return img.toPNG().toString("base64");
  });
}
