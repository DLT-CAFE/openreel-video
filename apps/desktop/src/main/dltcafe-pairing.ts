// DLT Cafe: browser pairing and the `openreel-mcp` command, from the desktop app.
// Settings > MCP shows the pairing code for OpenReel in the browser (no Terminal
// needed) and can issue a new one; "Install command line tool…" puts an
// `openreel-mcp` launcher in ~/.local/bin that runs the bridge with the app's own
// Electron as Node (no separate Node install needed).
import { app, BrowserWindow, dialog } from "electron";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { hubLogFile } from "../../../../packages/mcp-bridge/src/paths";
import { hubHealthy, postJson } from "../../../../packages/mcp-bridge/src/shim";
import { loadOrCreateHubState } from "../../../../packages/mcp-bridge/src/state";

export interface WebPairingStatus {
  readonly running: boolean;
  readonly port: number;
  readonly code: string;
  readonly webUrl: string;
  readonly pairLink: string;
  readonly cli: { readonly installed: boolean; readonly path: string; readonly onPath: boolean };
}

const WEB_URL = (process.env.OPENREEL_WEB_URL ?? "http://localhost:5174").replace(/\/+$/, "");
const LAUNCHER = path.join(os.homedir(), ".local", "bin", "openreel-mcp");
const MARK = "# openreel-mcp launcher (made by the OpenReel desktop app)";

function bridgeScript(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "dist", "mcp-shim", "index.js")
    : path.join(__dirname, "../mcp-shim/index.js");
}

/** Starts the web hub with this app's Electron running as Node. */
async function ensureHub(): Promise<boolean> {
  const state = loadOrCreateHubState();
  if (await hubHealthy(state.port)) return true;
  const out = openSync(hubLogFile(), "a");
  const child = spawn(process.execPath, [bridgeScript(), "hub"], {
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  });
  child.unref();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (await hubHealthy(state.port)) return true;
  }
  return false;
}

function cliStatus() {
  const installed = existsSync(LAUNCHER) && readFileSync(LAUNCHER, "utf8").includes(MARK);
  const dirs = (process.env.PATH ?? "").split(":");
  // GUI apps get a short PATH; ~/.local/bin is on the shell PATH for most setups. Check the login shell's.
  let onPath = dirs.includes(path.dirname(LAUNCHER));
  try {
    const shellPath = require("node:child_process").execFileSync(process.env.SHELL || "/bin/zsh", ["-lc", "echo $PATH"], { timeout: 3000 }).toString();
    onPath = shellPath.split(":").map((s: string) => s.trim()).includes(path.dirname(LAUNCHER));
  } catch {
    // keep the guess
  }
  return { installed, path: LAUNCHER, onPath };
}

export async function getWebPairing(): Promise<WebPairingStatus> {
  const running = await ensureHub();
  const state = loadOrCreateHubState();
  return {
    running,
    port: state.port,
    code: state.pairToken,
    webUrl: WEB_URL,
    pairLink: `${WEB_URL}/#/welcome?pair=${state.pairToken}`,
    cli: cliStatus(),
  };
}

/** New code; every paired browser tab must pair again. Asks first. */
export async function rotateWebPairing(): Promise<WebPairingStatus | null> {
  const win = BrowserWindow.getFocusedWindow() ?? undefined;
  const { response } = await dialog.showMessageBox(win!, {
    type: "warning",
    buttons: ["New code", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message: "Make a new pairing code?",
    detail: "Browser tabs paired with the current code will be disconnected and need the new code.",
  });
  if (response !== 0) return null;
  await ensureHub();
  const state = loadOrCreateHubState();
  await postJson({ host: "127.0.0.1", port: state.port, path: "/pair/rotate", token: state.shimToken }, {});
  return getWebPairing();
}

/** Writes ~/.local/bin/openreel-mcp after asking. Never edits shell config files. */
export async function installCommandLineTool(): Promise<{ ok: boolean; message: string; path: string }> {
  const win = BrowserWindow.getFocusedWindow() ?? undefined;
  const existsForeign = existsSync(LAUNCHER) && !readFileSync(LAUNCHER, "utf8").includes(MARK);
  const { response } = await dialog.showMessageBox(win!, {
    type: "question",
    buttons: ["Install", "Cancel"],
    defaultId: 0,
    cancelId: 1,
    message: "Install the openreel-mcp command?",
    detail:
      `This adds ${LAUNCHER}, so "openreel-mcp pair" works in Terminal. It uses OpenReel's own runtime (no Node needed).` +
      (existsForeign ? "\n\nA different file with that name is already there; it will be replaced." : ""),
  });
  if (response !== 0) return { ok: false, message: "Cancelled", path: LAUNCHER };
  const appBinary = process.execPath;
  const script = [
    "#!/bin/sh",
    MARK,
    `ELECTRON_RUN_AS_NODE=1 exec "${appBinary}" "${bridgeScript()}" "$@"`,
    "",
  ].join("\n");
  mkdirSync(path.dirname(LAUNCHER), { recursive: true });
  writeFileSync(LAUNCHER, script);
  chmodSync(LAUNCHER, 0o755);
  const { onPath } = cliStatus();
  const message = onPath
    ? `Installed. In Terminal: openreel-mcp pair`
    : `Installed at ${LAUNCHER}, but ~/.local/bin isn't on your PATH. Run it with the full path, or add ~/.local/bin to PATH.`;
  return { ok: true, message, path: LAUNCHER };
}
