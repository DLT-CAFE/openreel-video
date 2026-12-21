// DLT Cafe: the Quotes brief. Brand preset, characters, themes, script and social settings,
// backgrounds, presenter mode and allocation, with the exact rows, duplicates, left-out
// combinations, problems and estimated spend shown before anything is made.
import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Sparkles } from "lucide-react";
import { ALLOCATIONS, BACKGROUNDS, DEFAULT_BRIEF, PRESENTER_MODES, type Brief, type Plan } from "@openreel/quotes";
import { ModelsPanel } from "./ModelsPanel";
import { characterFileUrl, listCharacters, planBrief, type CharacterView } from "../../../services/dltcafe/quotes/quotes-api";

const PRESENTER_LABEL = { actor: "Speaking actor", still: "Still cutout", none: "No actor" } as const;
const ALLOCATION_LABEL = { all: "All combinations", balanced: "Balanced", paired: "Paired variants" } as const;
const ALLOCATION_HINT = {
  all: "Every selected character × theme × background, once each.",
  balanced: "Fills the total, using characters, themes and backgrounds as evenly as possible.",
  paired: "One script per character and theme, made in every selected background.",
} as const;

const field = "h-8 rounded-md border border-border bg-bg px-2 text-[12px] focus:border-accent focus:outline-none";
const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

export const Label: React.FC<{ title: string; hint?: string; children: React.ReactNode; className?: string; guide?: string }> = ({ title, hint, children, className, guide }) => (
  <label className={`flex flex-col gap-1 text-[12px] font-medium ${className ?? ""}`} data-guide={guide}>
    <span>{title}{hint && <span className="ml-1 font-normal text-fg-muted">{hint}</span>}</span>
    {children}
  </label>
);

const Chips = <T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: readonly T[]; onChange: (v: T[]) => void; label: (v: T) => string }) => (
  <div className="flex flex-wrap gap-1.5">
    {options.map((o) => {
      const on = value.includes(o);
      return (
        <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
          className={`h-7 rounded-full border px-3 text-[12px] ${on ? "border-accent bg-accent/10 text-accent" : "border-border text-fg-2 hover:bg-bg-2"}`}>{label(o)}</button>
      );
    })}
  </div>
);

export const BriefPanel: React.FC<{
  initial: Partial<Brief>;
  /** New batch: "Create" makes it. Existing batch: "Save brief" (rows stay as they are). */
  mode: "new" | "existing";
  busy?: boolean;
  onSubmit: (brief: Brief, scripts: string) => void;
}> = ({ initial, mode, busy, onSubmit }) => {
  const [brief, setBrief] = useState<Brief>({ ...DEFAULT_BRIEF, ...initial } as Brief);
  const [scripts, setScripts] = useState("");
  const [characters, setCharacters] = useState<CharacterView[]>([]);
  const [plan, setPlan] = useState<(Plan & { unknown: string[] }) | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const set = <K extends keyof Brief>(k: K, v: Brief[K]) => setBrief((b) => ({ ...b, [k]: v }));

  useEffect(() => {
    void listCharacters(brief.brand).then((r) => setCharacters(r.characters)).catch(() => setCharacters([]));
  }, [brief.brand]);

  // The plan, recomputed as the brief changes (no writes).
  const planKey = JSON.stringify([brief.characters, brief.themes, brief.backgrounds, brief.presenter, brief.allocation, brief.total, brief.seed, brief.budget]);
  useEffect(() => {
    const t = setTimeout(() => {
      planBrief(brief).then((p) => { setPlan(p); setPlanError(null); }).catch((e: Error) => setPlanError(e.message));
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey]);

  const pasted = useMemo(() => (scripts.trim() ? scripts.trim().split(/\n\s*\n/).length : 0), [scripts]);
  const byId = new Map(characters.map((c) => [c.id, c]));
  const canCreate = mode === "existing" || (plan && plan.rows.length > 0 && plan.problems.length === 0);

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-6 lg:grid-cols-[1fr_340px]" data-testid="quotes-brief">
      <div className="flex flex-col gap-5">
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4" data-guide="brief-basics">
          <Label title="Batch name" className="col-span-2"><input className={field} value={brief.name} onChange={(e) => set("name", e.target.value)} /></Label>
          <Label title="Brand"><input className={`${field} bg-bg-2`} value={`${brief.brand} · ${brief.handle}`} readOnly title="GoalGen palette, @goalgen.ai, Word Build V3" /></Label>
          <Label title="Motion"><input className={`${field} bg-bg-2`} value="Word Build V3 · 4:5" readOnly /></Label>
        </section>

        <section className="flex flex-col gap-2" data-guide="brief-presenter">
          <h3 className="text-[13px] font-semibold">Presenter</h3>
          <div className="grid grid-cols-3 gap-2">
            {PRESENTER_MODES.map((m) => (
              <button key={m} type="button" aria-pressed={brief.presenter === m} onClick={() => set("presenter", m)}
                className={`rounded-lg border p-2.5 text-left text-[12px] ${brief.presenter === m ? "border-accent bg-accent/10" : "border-border hover:bg-bg-2"}`}>
                <div className="font-medium">{PRESENTER_LABEL[m]}</div>
                <div className="text-[11px] text-fg-muted">{m === "actor" ? "Keyed take, lip-synced. Highest cost." : m === "still" ? "Stored cutout, slow push-in. Low cost." : "Typography only. Near zero."}</div>
              </button>
            ))}
          </div>
        </section>

        {brief.presenter !== "none" && (
          <section className="flex flex-col gap-2" data-guide="brief-characters">
            <h3 className="text-[13px] font-semibold">Characters <span className="font-normal text-fg-muted">{brief.characters.length} selected</span></h3>
            {characters.length === 0 && <p className="text-[12px] text-fg-muted">No characters in this brand's library yet.</p>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
              {characters.map((c) => {
                const on = brief.characters.includes(c.id);
                const pic = c.cutout ?? c.portrait;
                return (
                  <button key={c.id} type="button" aria-pressed={on} onClick={() => set("characters", on ? brief.characters.filter((x) => x !== c.id) : [...brief.characters, c.id])}
                    className={`relative overflow-hidden rounded-lg border-2 text-left ${on ? "border-accent" : "border-transparent hover:border-border"}`}>
                    {pic && <img src={characterFileUrl(brief.brand, c.id, pic) ?? undefined} alt="" crossOrigin="anonymous" className="aspect-[3/4] w-full bg-[#F2EDE5] object-contain object-bottom" loading="lazy" />}
                    <div className="px-1.5 py-1 text-[11px]"><div className="font-medium">{c.name}</div><div className="truncate text-fg-muted">{c.voice?.name ?? "no voice"} · v{c.version}{c.status === "draft" ? " draft" : ""}</div></div>
                    {on && <Check size={14} className="absolute right-1 top-1 rounded-full bg-accent p-0.5 text-white" />}
                    {!c.cutout && brief.presenter === "still" && <span className="absolute left-1 top-1 rounded bg-amber-500 px-1 text-[9px] text-black">no cutout</span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="grid grid-cols-1 gap-3 md:grid-cols-2" data-guide="brief-themes">
          <Label title="Themes" hint="comma-separated"><input className={field} value={brief.themes.join(", ")} onChange={(e) => set("themes", list(e.target.value))} /></Label>
          <div className="flex flex-col gap-1 text-[12px] font-medium">Backgrounds<Chips options={BACKGROUNDS} value={brief.backgrounds} onChange={(v) => set("backgrounds", v)} label={(b) => b[0]!.toUpperCase() + b.slice(1)} /></div>
          <Label title="Audience" hint="optional"><input className={field} value={brief.audience ?? ""} onChange={(e) => set("audience", e.target.value || undefined)} placeholder="UK adults anxious about money" /></Label>
          <Label title="Speaker" hint="optional"><input className={field} value={brief.speaker ?? ""} onChange={(e) => set("speaker", e.target.value || undefined)} placeholder="Someone who has just got by" /></Label>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold">Script</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-guide="brief-script">
            <Label title="Point of view"><select className={field} value={brief.script.pov} onChange={(e) => set("script", { ...brief.script, pov: e.target.value as Brief["script"]["pov"] })}><option value="first">First person</option><option value="second">Second person</option><option value="third">Third person</option></select></Label>
            <Label title="Language"><select className={field} value={brief.script.language} onChange={(e) => set("script", { ...brief.script, language: e.target.value })}><option value="en-GB">UK English</option><option value="en-US">US English</option></select></Label>
            <Label title="Words, min"><input type="number" className={field} value={brief.script.minWords} onChange={(e) => set("script", { ...brief.script, minWords: Number(e.target.value) })} /></Label>
            <Label title="Words, max"><input type="number" className={field} value={brief.script.maxWords} onChange={(e) => set("script", { ...brief.script, maxWords: Number(e.target.value) })} /></Label>
            <Label title="Tone" className="col-span-2"><input className={field} value={brief.script.tone ?? ""} onChange={(e) => set("script", { ...brief.script, tone: e.target.value || undefined })} placeholder="Honest, tired, quietly hopeful" /></Label>
            <Label title="Hook type"><input className={field} value={brief.script.hookType ?? ""} onChange={(e) => set("script", { ...brief.script, hookType: e.target.value || undefined })} placeholder="Confession" /></Label>
            <Label title="Ending"><input className={field} value={brief.script.ending ?? ""} onChange={(e) => set("script", { ...brief.script, ending: e.target.value || undefined })} placeholder="Small reframe" /></Label>
            <Label title="Required phrases" className="col-span-2"><input className={field} value={brief.requiredPhrases.join(", ")} onChange={(e) => set("requiredPhrases", list(e.target.value))} /></Label>
            <Label title="Exclusions" className="col-span-2"><input className={field} value={brief.exclusions.join(", ")} onChange={(e) => set("exclusions", list(e.target.value))} placeholder="debt, loan" /></Label>
          </div>
          {mode === "new" && (
            <Label guide="brief-scripts" title="Scripts" hint={`optional: one per paragraph, filled into rows in order${pasted ? ` · ${pasted} pasted` : ""}. Generation arrives with providers.`}>
              <textarea rows={5} className="rounded-md border border-border bg-bg px-2 py-1.5 text-[12px] font-normal focus:border-accent focus:outline-none" value={scripts} onChange={(e) => setScripts(e.target.value)} placeholder={"I just want to sleep again. I'm tired of doing sums in the dark at 3am…\n\nSecond script…"} />
            </Label>
          )}
        </section>

        <section className="flex flex-col gap-2" data-guide="brief-social">
          <h3 className="text-[13px] font-semibold">Social copy</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Label title="Caption length"><select className={field} value={brief.social.captionLength} onChange={(e) => set("social", { ...brief.social, captionLength: e.target.value as Brief["social"]["captionLength"] })}><option value="short">Short</option><option value="medium">Medium</option><option value="long">Long</option></select></Label>
            <Label title="Hashtags"><input type="number" min={0} max={30} className={field} value={brief.social.hashtagCount} onChange={(e) => set("social", { ...brief.social, hashtagCount: Number(e.target.value) })} /></Label>
            <Label title="CTA" className="col-span-2"><input className={field} value={brief.social.cta ?? ""} onChange={(e) => set("social", { ...brief.social, cta: e.target.value || undefined })} placeholder="Follow for gentler money talk" /></Label>
            <Label title="Required tags" className="col-span-2"><input className={field} value={brief.social.requiredTags.join(" ")} onChange={(e) => set("social", { ...brief.social, requiredTags: e.target.value.split(/[\s,]+/).filter(Boolean) })} placeholder="#GoalGen" /></Label>
            <Label title="Blocked tags and terms" className="col-span-2"><input className={field} value={brief.social.blockedTerms.join(", ")} onChange={(e) => set("social", { ...brief.social, blockedTerms: list(e.target.value) })} /></Label>
          </div>
        </section>

        <ModelsPanel models={brief.models} onChange={(m) => set("models", m)} />
      </div>

      <aside className="flex flex-col gap-3 lg:sticky lg:top-0 lg:self-start">
        <section className="flex flex-col gap-2 rounded-xl border border-border bg-bg-1 p-3" data-guide="brief-allocation">
          <h3 className="text-[13px] font-semibold">Allocation</h3>
          <div className="flex rounded-md border border-border p-0.5 text-[12px]">
            {ALLOCATIONS.map((a) => (
              <button key={a} type="button" onClick={() => set("allocation", a)} className={`flex-1 rounded px-2 py-1 ${brief.allocation === a ? "bg-bg-3 font-medium" : "text-fg-2"}`}>{ALLOCATION_LABEL[a]}</button>
            ))}
          </div>
          <p className="text-[11px] text-fg-muted">{ALLOCATION_HINT[brief.allocation]}</p>
          {brief.allocation === "balanced" && <Label title="Posts"><input type="number" min={1} max={200} className={field} value={brief.total} onChange={(e) => set("total", Number(e.target.value))} /></Label>}
          <Label title="Budget" hint="credits, optional"><input type="number" min={0} className={field} value={brief.budget ?? ""} onChange={(e) => set("budget", e.target.value === "" ? undefined : Number(e.target.value))} /></Label>
          {planError && <p className="text-[12px] text-red-500">{planError}</p>}
          {plan && (
            <div className="flex flex-col gap-1.5 text-[12px]" data-testid="quotes-plan">
              <div className="flex justify-between"><span>Rows</span><span className="font-semibold">{plan.rows.length}</span></div>
              <div className="flex justify-between text-fg-2"><span>Distinct combinations</span><span>{plan.combinations}</span></div>
              <div className="flex justify-between text-fg-2"><span>Duplicates</span><span className={plan.duplicates ? "text-amber-600" : ""}>{plan.duplicates}</span></div>
              <div className="flex justify-between text-fg-2"><span>Estimated spend</span><span>{plan.estimate.low === plan.estimate.high ? plan.estimate.low : `${plan.estimate.low}–${plan.estimate.high}`} credits{plan.estimate.unknown ? ` + ${plan.estimate.unknown} unknown` : ""}</span></div>
              <p className="text-[11px] text-fg-muted">Nothing is spent here: paid steps arrive with providers and always ask first.</p>
              {plan.problems.map((p) => <p key={p} className="flex gap-1 text-red-500"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{p}</p>)}
              {plan.warnings.map((w) => <p key={w} className="flex gap-1 text-amber-600"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}</p>)}
              {plan.rows.length > 0 && (
                <div className="max-h-64 overflow-y-auto rounded-md border border-border">
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 bg-bg-2 text-left text-fg-muted"><tr><th className="px-1.5 py-1">#</th><th>Character</th><th>Theme</th><th>Background</th></tr></thead>
                    <tbody>{plan.rows.map((r) => (
                      <tr key={r.index} className={`border-t border-border ${r.duplicate ? "bg-amber-500/10" : ""}`}>
                        <td className="px-1.5 py-0.5 text-fg-muted">{r.index + 1}</td>
                        <td>{r.characterId ? byId.get(r.characterId)?.name ?? r.characterId : "—"}</td>
                        <td>{r.theme}</td>
                        <td>{r.background}{r.pairId ? <span className="text-fg-muted"> · pair</span> : null}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <button type="button" disabled={!canCreate || busy} onClick={() => onSubmit(brief, scripts)} data-testid="quotes-brief-submit" data-guide="brief-create"
            className="mt-1 inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-accent text-[13px] font-medium text-white disabled:opacity-50">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {mode === "new" ? `Create ${plan?.rows.length ?? 0} rows` : "Save brief"}
          </button>
          {mode === "existing" && <p className="text-[11px] text-fg-muted">Saving changes the batch's settings and checks; existing rows keep their own choices.</p>}
        </section>
      </aside>
    </div>
  );
};
