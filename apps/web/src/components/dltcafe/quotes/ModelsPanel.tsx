// DLT Cafe: which model makes each part of a Quotes post, and the shot shapes. The brief picks
// them; the post editor shows them with the shape of the media actually attached.
import React from "react";
import { choiceFor, MODEL_CHOICES, resolveModels, STAGE_INFO, STAGES, type ShotShape, type Stage, type StageModels } from "@openreel/quotes";

const field = "h-8 min-w-0 rounded-md border border-border bg-bg px-2 text-[12px] focus:border-accent focus:outline-none disabled:bg-bg-2 disabled:text-fg-muted";
const WHERE = { yapper: "Yapper", elevenlabs: "ElevenLabs", local: "This Mac" } as const;
const SHAPE_HINT: Record<ShotShape, string> = { "16:9": "wide", "4:3": "classic", "9:16": "tall" };

export const ModelsPanel: React.FC<{ models: StageModels | undefined; onChange: (m: StageModels) => void }> = ({ models, onChange }) => {
  const m = resolveModels(models);
  const set = (stage: Stage, patch: Partial<{ model: string; shape: ShotShape }>) => onChange(resolveModels({ ...m, [stage]: { ...m[stage], ...patch } }));
  return (
    <section className="flex flex-col gap-2" data-guide="brief-models" data-testid="quotes-models">
      <h3 className="text-[13px] font-semibold">Models and shot shapes</h3>
      <p className="text-[11px] text-fg-muted">
        Takes are shot wide (16:9 or 4:3) so shoulders and hands aren’t cut off when the actor is scaled into the corner; portraits and covers stay 9:16.
        Nothing is generated from here yet: these are the choices generation will use. Prices are Acrylic’s list prices on 21 Dec 2026.
      </p>
      <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {STAGES.map((stage) => {
          const choices = MODEL_CHOICES[stage];
          const c = choiceFor(stage, m[stage].model);
          const shapes = c?.shapes ?? [];
          const lockedShape = stage === "still" || stage === "portrait";
          return (
            <div key={stage} className="grid grid-cols-[110px_minmax(0,1fr)_110px] items-start gap-2 px-3 py-2 text-[12px]" data-testid={`quotes-model-${stage}`}>
              <div className="pt-1.5 font-medium" title={STAGE_INFO[stage].what}>{STAGE_INFO[stage].title}</div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <select className={field} value={m[stage].model} disabled={choices.length < 2} onChange={(e) => set(stage, { model: e.target.value })} aria-label={`${STAGE_INFO[stage].title} model`}>
                  {choices.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                <span className="text-[11px] text-fg-muted">
                  {c ? WHERE[c.provider] : ""}
                  {c?.price15s ? ` · 15 s: ${c.price15s.credits} credits at ${c.price15s.at}p` : ""}
                  {c?.note ? ` · ${c.note}` : ""}
                </span>
              </div>
              {shapes.length ? (
                <select className={field} value={m[stage].shape} disabled={lockedShape || shapes.length < 2} onChange={(e) => set(stage, { shape: e.target.value as ShotShape })} aria-label={`${STAGE_INFO[stage].title} shape`}
                  title={stage === "still" ? "The green-screen still starts the take, so it follows the take's shape" : undefined}>
                  {shapes.map((s) => <option key={s} value={s}>{s} {SHAPE_HINT[s]}</option>)}
                </select>
              ) : <span />}
            </div>
          );
        })}
      </div>
    </section>
  );
};

/** One line for the post editor: what made (or will make) this post's media, and the shapes. */
export function modelsSummary(models: StageModels | undefined, presenter: "actor" | "still" | "none", clip?: { width: number; height: number; shape: ShotShape }): string {
  const m = resolveModels(models);
  const label = (s: Stage) => choiceFor(s, m[s].model)?.label ?? m[s].model;
  if (presenter === "none") return "No actor: typography only.";
  const voice = `voice ${label("voice")}`;
  if (presenter === "still") return `Still: ${label("portrait")} ${m.portrait.shape}, cutout ${label("cutout")}; ${voice}.`;
  const attached = clip ? ` Attached clip ${clip.width}×${clip.height} (${clip.shape}).` : "";
  return `Take: ${label("take")} ${m.take.shape}, lip sync ${label("lipsync")}, word check ${label("check")}; ${voice}.${attached}`;
}
