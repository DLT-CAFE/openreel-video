// DLT Cafe: a pairing link (#/welcome?pair=<code>, printed by `openreel-mcp pair`)
// asks before pairing this tab: never paired without a click. The code is
// removed from the address straight away.
import React, { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { pairWebMcp } from "../../services/dltcafe/mcp-web-bridge";
import { toast } from "../../stores/notification-store";

let taken: string | null | undefined; // read once per page load (StrictMode runs effects twice)

function takePairCode(): string | null {
  if (taken !== undefined) return taken;
  taken = readPairCode();
  return taken;
}

function readPairCode(): string | null {
  const hash = window.location.hash;
  const q = hash.indexOf("?");
  if (q < 0) return null;
  const params = new URLSearchParams(hash.slice(q + 1));
  const code = params.get("pair");
  if (!code) return null;
  params.delete("pair");
  const rest = params.toString();
  history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash.slice(0, q)}${rest ? `?${rest}` : ""}`);
  return /^[0-9a-f-]{8,64}$/i.test(code) ? code : null;
}

export const PairFromLink: React.FC = () => {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (window.openreel?.platform === "desktop") return;
    setCode(takePairCode());
  }, []);
  if (!code) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4">
      <section role="dialog" aria-modal="true" aria-label="Pair this tab" className="w-full max-w-sm rounded-xl border border-border bg-bg p-5 text-fg shadow-2xl">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Link2 size={16} className="text-accent" aria-hidden /> Pair this tab with Claude?</h2>
        <p className="mt-2 text-[13px] text-fg-2">
          Claude (through Cafe Content's connector on this computer) will be able to edit projects in this browser tab. You can unpair any time in Settings &gt; MCP.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setCode(null)} className="h-8 rounded-md border border-border px-3 text-[12px] hover:bg-bg-2">Not now</button>
          <button type="button" autoFocus onClick={() => { pairWebMcp(code); setCode(null); toast.success("Pairing", "Connecting to Claude…"); }}
            className="h-8 rounded-md bg-accent px-3 text-[12px] font-semibold text-white">Pair this tab</button>
        </div>
      </section>
    </div>
  );
};
