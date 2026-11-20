// DLT Cafe: Settings > MCP in the browser. A tab can't host an MCP server, so
// Claude talks to the local openreel-mcp bridge and the bridge hands tool calls
// to this tab once it is paired with the code from `openreel-mcp pair`.
import React, { useEffect, useState } from "react";
import { Copy, Link2, Unlink } from "@/icons/lucide-compat";
import { ToolcraftButton as Button, ToolcraftIconButton as IconButton, ToolcraftSwitchControl, ToolcraftText as Text } from "@openreel/ui";
import { useSettingsStore } from "../../../stores/settings-store";
import { toast } from "../../../stores/notification-store";
import { checkWebMcpHub, pairWebMcp, unpairWebMcp, useWebMcpBridge, type WebBridgeStatus } from "../../../services/dltcafe/mcp-web-bridge";

/** The connector inside the installed desktop app (also works when the app is closed). */
export const DEFAULT_BRIDGE_PATH = "/Applications/Cafe Content.app/Contents/Resources/app.asar.unpacked/dist/mcp-shim/index.js";
export const pairCommand = (cliPath: string | null) => `node "${cliPath ?? DEFAULT_BRIDGE_PATH}" pair`;

const STATUS_TEXT: Record<WebBridgeStatus, string> = {
  unpaired: "Not paired",
  connecting: "Connecting…",
  paired: "Paired: Claude can use this tab",
  waiting: "Waiting for the bridge (retrying)",
  "bad-code": "The bridge refused this code",
};

export function webConfigSnippet(cliPath: string | null): string {
  return JSON.stringify(
    { mcpServers: { openreel: { command: "node", args: [cliPath || "<path to openreel-mcp>"] } } },
    null,
    2,
  );
}

async function copy(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  } catch {
    toast.error("Copy failed", "Clipboard is unavailable.");
  }
}

export const McpWebSection: React.FC = () => {
  const { status, code, hubCliPath, hubRunning, callsServed } = useWebMcpBridge();
  // Keep the connector status fresh while the panel is open.
  useEffect(() => {
    void checkWebMcpHub();
    const t = setInterval(() => void checkWebMcpHub(), 3000);
    return () => clearInterval(t);
  }, []);
  const cmd = pairCommand(hubCliPath);
  const [draft, setDraft] = useState("");
  const mcpAutoAllow = useSettingsStore((s) => s.mcpAutoAllowTrustedLocal);
  const setMcpAutoAllow = useSettingsStore((s) => s.setMcpAutoAllowTrustedLocal);
  const ok = status === "paired";
  const snippet = webConfigSnippet(hubCliPath);

  return (
    <div className="min-w-0 max-w-full space-y-6" data-testid="mcp-web-section">
      <div className="space-y-4">
        <div>
          <Text type="body" color="primary" className="block text-sm font-medium">MCP in the browser</Text>
          <Text type="supporting" color="secondary" className="mt-0.5 block text-xs">
            Claude connects to the local <code>openreel-mcp</code> bridge on this computer. The bridge uses the
            desktop app when it is open, otherwise this tab. It listens on 127.0.0.1 only, and a tab must be
            paired before it can take tool calls.
          </Text>
        </div>

        <div className="flex items-center gap-2">
          <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Connector</Text>
          <Text type="supporting" className={`inline-flex items-center gap-1.5 text-xs font-medium ${hubRunning ? "text-status-success" : "text-text-muted"}`}>
            <i aria-hidden className={`h-1.5 w-1.5 rounded-full ${hubRunning ? "bg-status-success" : "bg-text-muted"}`} />
            <span data-testid="mcp-hub-status">{hubRunning === null ? "Checking…" : hubRunning ? "Running on this computer" : "Not running"}</span>
          </Text>
        </div>
        <div className="flex items-center gap-2">
          <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Status</Text>
          <Text type="supporting" className={`inline-flex items-center gap-1.5 text-xs font-medium ${ok ? "text-status-success" : status === "bad-code" ? "text-status-error" : "text-text-muted"}`}>
            <i aria-hidden className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-status-success" : status === "bad-code" ? "bg-status-error" : "bg-text-muted"}`} />
            <span data-testid="mcp-web-status">{STATUS_TEXT[status]}</span>
          </Text>
        </div>
        {ok && (
          <div className="flex items-center gap-2">
            <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Tool calls</Text>
            <Text type="supporting" color="secondary" className="text-xs">{callsServed} served by this tab</Text>
          </div>
        )}

        {code ? (
          <div className="flex items-center gap-2">
            <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Code</Text>
            <code className="flex-1 truncate rounded bg-background px-3 py-2 font-mono text-xs text-text-secondary">{code.replace(/[0-9a-f]/gi, "•")}</code>
            <Button label="Unpair" size="sm" variant="secondary" icon={<Unlink size={14} aria-hidden />} onClick={unpairWebMcp} />
          </div>
        ) : null}

        {(!code || status === "bad-code") && (
          <form
            className="flex min-w-0 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              pairWebMcp(draft);
              setDraft("");
            }}
          >
            <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Pairing code</Text>
            <input
              aria-label="Pairing code"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="xxxx-xxxx-xxxx-xxxx"
              className="min-w-0 flex-1 rounded border border-border bg-background px-3 py-1.5 font-mono text-xs text-text-primary"
              autoComplete="off"
              spellCheck={false}
            />
            <Button label="Pair this tab" size="sm" variant="primary" type="submit" icon={<Link2 size={14} aria-hidden />} isDisabled={!draft.trim()} />
          </form>
        )}
        {status !== "paired" && (
          <div className="min-w-0 max-w-full overflow-hidden rounded-md border border-border bg-background px-3 py-2.5" data-testid="mcp-how-to-pair">
            <Text type="supporting" color="primary" className="block text-xs font-medium">How to pair (once per browser)</Text>
            <ol className="mt-1.5 min-w-0 list-decimal space-y-1.5 pl-4 text-xs text-text-secondary">
              <li>
                Get your code: in the <strong>Cafe Content desktop app</strong>, open Settings &gt; MCP &gt; “Pair a browser tab”
                (Copy code, or Copy pairing link and open it here). Or ask Claude <em>“pair my Cafe Content browser tab”</em>.
              </li>
              <li>
                No desktop app? Run this in Terminal (it starts the connector and prints the code and a pairing link).
                After “Install command” in the desktop app it's just <code>openreel-mcp pair</code>:
                <span className="mt-1 flex min-w-0 max-w-full items-center gap-1">
                  <code className="min-w-0 flex-1 truncate rounded bg-background-secondary px-2 py-1 font-mono text-[11px]" title={cmd}>{cmd}</code>
                  <IconButton label="Copy command" onClick={() => copy(cmd, "Command")} variant="ghost" size="sm" icon={<Copy size={13} aria-hidden />} className="text-text-muted hover:text-text-primary" />
                </span>
              </li>
              <li>Open the link, or paste the code above and press <strong>Pair this tab</strong>. The status turns green when it worked.</li>
            </ol>
          </div>
        )}
      </div>

      <div className="h-px bg-border" />

      <div className="space-y-3">
        <div>
          <Text type="body" color="primary" className="block text-sm font-medium">Client setup</Text>
          <Text type="supporting" color="secondary" className="mt-0.5 block text-xs">
            Add this to Claude Desktop (or <code>claude mcp add openreel -s user -- node &lt;path&gt;</code> for Claude Code).
            The same entry works for the desktop app and the browser.
          </Text>
        </div>
        <div className="relative">
          <pre className="whitespace-pre-wrap break-all rounded pr-10 bg-background px-3 py-2 font-mono text-[11px] text-text-secondary">{snippet}</pre>
          <IconButton label="Copy config" onClick={() => copy(snippet, "Config")} variant="ghost" size="sm" icon={<Copy size={14} aria-hidden />} className="absolute right-2 top-2 text-text-muted hover:bg-background-tertiary hover:text-text-primary" />
        </div>
      </div>

      <div className="h-px bg-border" />

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <Text type="supporting" color="secondary" className="block text-sm">Auto-allow destructive actions</Text>
          <Text type="supporting" color="secondary" className="mt-0.5 block max-w-md text-xs">
            When off, destructive or expensive tool calls over MCP are refused with a confirmation-required notice.
          </Text>
        </div>
        <ToolcraftSwitchControl ariaLabel="Auto-allow destructive actions" checked={mcpAutoAllow} onCheckedChange={setMcpAutoAllow} showLabel={false} />
      </div>
    </div>
  );
};
