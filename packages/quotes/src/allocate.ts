// DLT Cafe: turning a brief's choices into the exact rows of a batch, before anything is made.
//
//   balanced  fills the requested total, rotating actors, themes and backgrounds so each is used
//             as evenly as possible; past the number of distinct combinations rows repeat (flagged).
//   all       every combination of the selected actors x themes x backgrounds (the total is ignored).
//   paired    one script per actor x theme, reused across every selected background (a pair group).
//
// The order is repeatable: the same brief and seed always give the same rows.
import type { Background, Brief, PresenterMode } from "./model";

export interface PlannedRow {
  readonly index: number;
  readonly characterId?: string;
  readonly theme: string;
  readonly background: Background;
  readonly presenter: PresenterMode;
  /** Rows sharing a pairId share one script (paired variants). */
  readonly pairId?: string;
  /** This combination already appears earlier in the plan. */
  readonly duplicate: boolean;
  readonly estimate: CostEstimate;
}

export interface CostEstimate {
  /** Provider credits, low and high; null when the price is unknown. */
  readonly low: number | null;
  readonly high: number | null;
  readonly note: string;
}

export interface Plan {
  readonly rows: readonly PlannedRow[];
  readonly combinations: number;
  readonly duplicates: number;
  /** Choices that can't make a post as asked, in words. */
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  readonly estimate: { readonly low: number | null; readonly high: number | null; readonly unknown: number };
}

/** Yapper (Acrylic) credits seen building Mind 01 (19-21 Dec 2026); not a live quote. */
export const COST_TABLE = {
  voiceRead: 3,
  actorTakeLow: 300,
  actorTakeHigh: 400,
  stillCutoutYapper: 20,
} as const;

export function estimateFor(presenter: PresenterMode, opts: { hasCutout?: boolean } = {}): CostEstimate {
  if (presenter === "none") return { low: 0, high: 0, note: "Typography only" };
  if (presenter === "still") {
    const cut = opts.hasCutout === false ? COST_TABLE.stillCutoutYapper : 0;
    return { low: cut, high: cut + COST_TABLE.voiceRead, note: opts.hasCutout === false ? "Cutout to make (free locally, 20 in Yapper) + optional voice read" : "Stored cutout + optional voice read" };
  }
  return { low: COST_TABLE.voiceRead + COST_TABLE.actorTakeLow, high: COST_TABLE.voiceRead + COST_TABLE.actorTakeHigh, note: "Voice read + Seedance 2.5 480p take (15-20 s)" };
}

/** Small seeded PRNG (mulberry32), so plans repeat. */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

interface Combo {
  readonly c: number;
  readonly t: number;
  readonly b: number;
}

export function planBatch(brief: Brief, opts: { cutouts?: ReadonlySet<string> } = {}): Plan {
  const problems: string[] = [];
  const warnings: string[] = [];
  const needsActor = brief.presenter !== "none";
  const chars: (string | undefined)[] = needsActor ? [...brief.characters] : [undefined];
  if (needsActor && !brief.characters.length) problems.push(`"${brief.presenter === "actor" ? "Speaking actor" : "Still cutout"}" needs at least one character. Pick some, or choose "No actor".`);
  if (!needsActor && brief.characters.length) warnings.push("Characters are ignored with \"No actor\".");
  const themes = brief.themes.length ? brief.themes : [];
  if (!themes.length) problems.push("Pick at least one theme.");
  const backgrounds = brief.backgrounds.length ? brief.backgrounds : [];
  if (!backgrounds.length) problems.push("Pick at least one background.");
  if (problems.length) return { rows: [], combinations: 0, duplicates: 0, problems, warnings, estimate: { low: 0, high: 0, unknown: 0 } };

  const rand = rng(brief.seed);
  const C = chars.length;
  const T = themes.length;
  const B = backgrounds.length;
  const combinations = C * T * B;
  const combos: Combo[] = [];
  for (let c = 0; c < C; c++) for (let t = 0; t < T; t++) for (let b = 0; b < B; b++) combos.push({ c, t, b });

  let picked: Array<Combo & { pairId?: string }> = [];
  if (brief.allocation === "all") {
    // Interleave so neighbouring rows differ: walk the combinations in a seeded order.
    picked = balancedOrder(combos, combos.length, C, T, B, rand).order;
  } else if (brief.allocation === "paired") {
    const pairs = shuffled(
      combos.filter((x) => x.b === 0),
      rand,
    );
    for (const p of pairs) {
      const pairId = `p-${p.c}-${p.t}`;
      for (let b = 0; b < B; b++) picked.push({ c: p.c, t: p.t, b, pairId });
    }
  } else {
    picked = balancedOrder(combos, brief.total, C, T, B, rand).order;
  }

  const seen = new Set<string>();
  let duplicates = 0;
  let low: number | null = 0;
  let high: number | null = 0;
  let unknown = 0;
  const rows = picked.map((p, index): PlannedRow => {
    const key = `${p.c}|${p.t}|${p.b}`;
    const duplicate = seen.has(key) && brief.allocation !== "paired";
    if (duplicate) duplicates++;
    seen.add(key);
    const characterId = chars[p.c];
    const estimate = estimateFor(brief.presenter, { hasCutout: characterId && opts.cutouts ? opts.cutouts.has(characterId) : undefined });
    if (estimate.low === null || estimate.high === null) unknown++;
    else {
      low = (low ?? 0) + estimate.low;
      high = (high ?? 0) + estimate.high;
    }
    return { index, ...(characterId ? { characterId } : {}), theme: themes[p.t]!, background: backgrounds[p.b]!, presenter: brief.presenter, ...(p.pairId ? { pairId: p.pairId } : {}), duplicate, estimate };
  });
  if (duplicates) warnings.push(`${duplicates} row${duplicates > 1 ? "s repeat" : " repeats"} a combination: ${combinations} distinct combination${combinations > 1 ? "s" : ""} for ${rows.length} rows.`);
  if (brief.allocation === "balanced" && brief.total < combinations) warnings.push(`${combinations - brief.total} of the ${combinations} combinations are left out.`);
  if (brief.budget !== undefined && high !== null && high > brief.budget) warnings.push(`The estimate (up to ${high} credits) is over the spend ceiling of ${brief.budget}.`);
  return { rows, combinations, duplicates, problems, warnings, estimate: { low, high, unknown } };
}

/** Greedy: each next row is the least-used combination, scored by how often its actor, theme and background were used. */
function balancedOrder(combos: readonly Combo[], total: number, C: number, T: number, B: number, rand: () => number): { order: Combo[] } {
  const order: Combo[] = [];
  const useC = new Array(C).fill(0);
  const useT = new Array(T).fill(0);
  const useB = new Array(B).fill(0);
  const tie = new Map(combos.map((x) => [x, rand()]));
  let pool = [...combos];
  let last: Combo | undefined;
  while (order.length < total) {
    if (!pool.length) pool = [...combos];
    let best = pool[0]!;
    let bestScore = Infinity;
    for (const x of pool) {
      // Prefer rows that differ from the previous one in every dimension, then the least-used.
      const repeat = last ? Number(last.c === x.c) + Number(last.t === x.t) + Number(last.b === x.b) : 0;
      const score = (useC[x.c] + useT[x.t] + useB[x.b]) * 10 + repeat * 3 + tie.get(x)!;
      if (score < bestScore) {
        bestScore = score;
        best = x;
      }
    }
    order.push(best);
    useC[best.c]++;
    useT[best.t]++;
    useB[best.b]++;
    pool = pool.filter((x) => x !== best);
    last = best;
  }
  return { order };
}
