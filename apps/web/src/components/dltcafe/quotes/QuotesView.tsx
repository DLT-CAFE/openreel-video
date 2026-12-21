// DLT Cafe: saved Quotes batches on the home screen: owner, last change, item counts, failures
// and remaining spend; open one to carry on where you left off, or start a new brief.
import React, { useCallback, useEffect, useState } from "react";
import { Plus, Quote } from "lucide-react";
import { listBatches, useQuotesHost, type BatchEntry } from "../../../services/dltcafe/quotes/quotes-api";

const ago = (iso: string): string => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

export const QuotesView: React.FC<{ limit?: number; brand?: string }> = ({ limit, brand = "goalgen" }) => {
  const [batches, setBatches] = useState<BatchEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = useQuotesHost((s) => s.openKey || s.newBrief);
  const reload = useCallback(() => {
    listBatches().then((r) => { setBatches(r.batches); setError(null); }).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(reload, [reload, open]);

  const shown = limit ? (batches ?? []).slice(0, limit) : batches ?? [];
  return (
    <div className="flex flex-col gap-3" data-testid="quotes-view">
      {error && <p className="text-[12px] text-fg-muted">{error}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <button type="button" onClick={() => useQuotesHost.getState().startNew(brand)} data-testid="quotes-new"
          className="flex items-center gap-3 rounded-xl border border-dashed border-accent/50 bg-accent/5 p-4 text-left hover:border-accent">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-white"><Plus size={18} /></span>
          <span><span className="block text-[14px] font-semibold">New batch</span><span className="block text-[12px] text-fg-2">Brief, characters, themes → 4:5 quote posts</span></span>
        </button>
        {shown.map((b) => {
          const remaining = b.budget !== undefined && b.estimate.high !== null ? b.budget - b.estimate.high : null;
          return (
            <button key={b.key} type="button" onClick={() => useQuotesHost.getState().show(b.key)} className="flex flex-col gap-1.5 rounded-xl border border-border bg-bg-1 p-4 text-left hover:border-accent/50 hover:shadow-md">
              <span className="flex items-center gap-2 text-[14px] font-semibold"><Quote size={15} className="text-accent" /><span className="truncate">{b.name}</span></span>
              <span className="text-[11px] text-fg-muted">{b.brand} · {b.owner || "unknown owner"} · changed {ago(b.updatedAt)}</span>
              <span className="flex flex-wrap gap-x-3 text-[12px]">
                <span>{b.counts.items} posts</span>
                <span className="text-emerald-600">{b.counts.approved} approved</span>
                {b.counts.scriptApproved > 0 && <span className="text-sky-600">{b.counts.scriptApproved} script OK</span>}
                {b.counts.rejected > 0 && <span className="text-red-600">{b.counts.rejected} rejected</span>}
                {b.counts.exported > 0 && <span className="text-fg-2">{b.counts.exported} exported</span>}
              </span>
              <span className="text-[11px] text-fg-muted">{b.presenter} · {remaining === null ? `est. ${b.estimate.low ?? "?"}–${b.estimate.high ?? "?"} credits` : `${remaining} credits left of ${b.budget}`}</span>
            </button>
          );
        })}
      </div>
      {batches && batches.length === 0 && <p className="text-[12px] text-fg-muted">No batches yet.</p>}
    </div>
  );
};
