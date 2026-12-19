// DLT Cafe: which agent answers in the chat: the API model from Settings, Claude Code or Codex
// (the person's own CLI and subscription). Shows whether the CLI is installed, signed in and
// connected to Cafe Content's tools, with Connect and sign-in help.
import React, { useState } from "react";
import { Loader2, Plug, RefreshCw } from "lucide-react";
import { AGENT_NAMES, useAgentPicker, type ChatAgent, type CliAgentId } from "../../../services/dltcafe/cli-agents";

const dot = (ok: boolean | null | undefined) => (ok ? "bg-status-success" : ok === false ? "bg-status-error" : "bg-fg-muted");

export const AgentPicker: React.FC<{ disabled?: boolean }> = ({ disabled }) => {
  const { agent, setAgent, status, checking, refresh, connect, codexWrite, setCodexWrite, models, setModel } = useAgentPicker();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cli = agent === "api" ? null : status[agent as CliAgentId];
  const ready = cli ? cli.installed && cli.signedIn !== false && cli.connected : true;

  return (
    <div className="mt-1 flex flex-col gap-1 px-1 text-[10px] text-fg-muted">
      <div className="flex items-center gap-1.5">
        <label className="flex items-center gap-1">
          <span>Agent</span>
          <select value={agent} disabled={disabled} onChange={(e) => { setErr(null); setAgent(e.target.value as ChatAgent); }}
            className="h-5 rounded border border-border bg-bg-2 px-1 text-[10px] text-fg">
            {(Object.keys(AGENT_NAMES) as ChatAgent[]).map((a) => <option key={a} value={a}>{AGENT_NAMES[a]}</option>)}
          </select>
        </label>
        {agent !== "api" && (
          <>
            <span className={`h-1.5 w-1.5 rounded-full ${dot(cli ? ready : null)}`} title={cli ? (ready ? "Ready" : cli.help) : "Checking…"} />
            <span className="truncate">{checking ? "checking…" : cli ? (ready ? `${cli.version ?? "ready"}` : !cli.installed ? "not installed" : cli.signedIn === false ? "signed out" : "not connected") : ""}</span>
            <button type="button" onClick={() => void refresh().catch((e: Error) => setErr(e.message))} aria-label="Check again" className="text-fg-muted hover:text-fg">
              {checking ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />}
            </button>
            <input value={models[agent as CliAgentId] ?? ""} onChange={(e) => setModel(agent as CliAgentId, e.target.value)} placeholder="model (default)" title="Model for this agent (blank: the CLI's default)"
              className="ml-auto h-5 w-24 rounded border border-border bg-bg-2 px-1 text-[10px] text-fg" />
          </>
        )}
        {agent === "api" && <span className="ml-auto">Enter to send · Shift+Enter for a new line</span>}
      </div>
      {cli && cli.installed && !cli.connected && cli.signedIn !== false && (
        <div className="flex items-center gap-1.5">
          <span className="flex-1">{cli.help}</span>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await connect(agent as CliAgentId); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }}
            className="inline-flex h-5 items-center gap-1 rounded bg-accent px-1.5 text-[10px] text-accent-fg disabled:opacity-50"><Plug size={10} /> Connect</button>
        </div>
      )}
      {cli && (!cli.installed || cli.signedIn === false) && <p className="text-status-warning">{cli.help}</p>}
      {agent === "codex" && (
        <label className="flex items-center gap-1" title="Codex can't ask before running commands, so it runs read-only unless you allow writing in the project folder.">
          <input type="checkbox" checked={codexWrite} onChange={(e) => setCodexWrite(e.target.checked)} /> Let Codex write files in the project folder
        </label>
      )}
      {agent === "claude-code" && <span>Claude Code asks here before it runs commands or edits files.</span>}
      {err && <p className="text-status-error">{err}</p>}
    </div>
  );
};
