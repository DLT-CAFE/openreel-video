// DLT Cafe: Settings > MCP in the desktop app: the code that pairs OpenReel in a
// browser (no Terminal needed), a new-code button, and the `openreel-mcp`
// command installer.
import React, { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, RefreshCw, Terminal } from "@/icons/lucide-compat";
import { ToolcraftButton as Button, ToolcraftIconButton as IconButton, ToolcraftText as Text } from "@openreel/ui";
import { toast } from "../../../stores/notification-store";
import type { OpenReelWebPairing } from "../../../types/global";

async function copy(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  } catch {
    toast.error("Copy failed", "Clipboard is unavailable.");
  }
}

export const McpDesktopPairing: React.FC = () => {
  const api = window.openreel?.dltcafe;
  const [info, setInfo] = useState<OpenReelWebPairing | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!api?.getWebPairing) return;
    try {
      setInfo(await api.getWebPairing());
    } catch {
      setInfo(null);
    }
  }, [api]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  if (!api?.getWebPairing) return null;

  return (
    <div className="min-w-0 max-w-full space-y-3" data-testid="mcp-desktop-pairing">
      <div>
        <Text type="body" color="primary" className="block text-sm font-medium">Pair a browser tab</Text>
        <Text type="supporting" color="secondary" className="mt-0.5 block break-words text-xs">
          Use Cafe Content in Chrome too: open {info?.webUrl ?? "Cafe Content in the browser"}, go to Settings &gt; MCP and paste this code (or open the pairing link). You only do this once per browser.
        </Text>
      </div>
      <div className="flex items-center gap-2">
        <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Connector</Text>
        <Text type="supporting" className={`text-xs font-medium ${info?.running ? "text-status-success" : "text-text-muted"}`}>
          {info === null ? "Checking…" : info.running ? "Running on this computer" : "Not running"}
        </Text>
      </div>
      <div className="flex items-center gap-2">
        <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Code</Text>
        <code className="min-w-0 flex-1 rounded bg-background px-3 py-2 font-mono text-sm tracking-wide text-text-primary" data-testid="mcp-pair-code">{info?.code ?? "—"}</code>
        <IconButton label="Copy code" onClick={() => info && copy(info.code, "Code")} variant="ghost" size="sm" icon={<Copy size={14} aria-hidden />} />
        <IconButton label="Copy pairing link" onClick={() => info && copy(info.pairLink, "Pairing link")} variant="ghost" size="sm" icon={<ExternalLink size={14} aria-hidden />} />
        <IconButton
          label="New code"
          onClick={() => {
            void api.rotateWebPairing?.().then((next) => {
              if (next) {
                setInfo(next);
                toast.success("New pairing code", "Paired browser tabs need the new code.");
              }
            });
          }}
          variant="ghost"
          size="sm"
          icon={<RefreshCw size={14} aria-hidden />}
        />
      </div>
      <div className="flex items-center gap-2">
        <Text type="supporting" color="secondary" className="w-20 shrink-0 text-xs">Terminal</Text>
        <Text type="supporting" color="secondary" className="min-w-0 flex-1 text-xs">
          {info?.cli.installed
            ? info.cli.onPath
              ? "openreel-mcp is installed: run “openreel-mcp pair”."
              : `Installed at ${info.cli.path} (not on your PATH: use the full path).`
            : "Optional: install the openreel-mcp command for Terminal."}
        </Text>
        <Button
          label={info?.cli.installed ? "Reinstall" : "Install command"}
          size="sm"
          variant="secondary"
          isDisabled={busy}
          icon={<Terminal size={14} aria-hidden />}
          onClick={() => {
            setBusy(true);
            void api.installCommandLineTool?.()
              .then((r) => {
                if (r.ok) toast.success("Command line tool", r.message);
                return refresh();
              })
              .finally(() => setBusy(false));
          }}
        />
      </div>
    </div>
  );
};
