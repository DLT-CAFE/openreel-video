import { describe, expect, it } from "vitest";
import { planBatch } from "./allocate";
import { approveItem, DEFAULT_BRIEF, isFinalApproved, newItem, normalizeBatch, normalizeBrief, patchItem, QUOTES_FORMAT, tag } from "./model";
import { checkScripts, readingTiming, scenesFor, scenesMatchScript, sentencesOf, speakability, splitHook, splitPastedScripts, spokenFormOf, spokenScript, srtFor } from "./script";
import { actorCore, actorRect, layoutCover, layoutV3, photoState, sceneAt, V3, wordStarts, type Measure } from "./v3";
import { resolveModels, shapeOf } from "./models";

const EXAMPLE = "I just want to sleep again. I’m tired of doing sums in the dark at 3am. Rent. Food. How many days until payday? My idea of wealth is turning over and going back to sleep.";

describe("allocation", () => {
  const brief = normalizeBrief({ ...DEFAULT_BRIEF, characters: ["priya", "tom", "kemi"], themes: ["financial wellbeing", "self-belief"], backgrounds: ["cream", "photo"], presenter: "still" });

  it("3 actors x 2 themes x 2 backgrounds, all combinations: exactly 12 distinct rows", () => {
    const plan = planBatch({ ...brief, allocation: "all" });
    expect(plan.rows).toHaveLength(12);
    expect(plan.duplicates).toBe(0);
    expect(new Set(plan.rows.map((r) => `${r.characterId}|${r.theme}|${r.background}`)).size).toBe(12);
    expect(plan.problems).toEqual([]);
  });

  it("balanced fills the total evenly and repeats only past the combinations", () => {
    const six = planBatch({ ...brief, allocation: "balanced", total: 6 });
    expect(six.rows).toHaveLength(6);
    const per = (k: "characterId" | "theme" | "background") => Object.values(six.rows.reduce<Record<string, number>>((m, r) => ({ ...m, [String(r[k])]: (m[String(r[k])] ?? 0) + 1 }), {}));
    expect(per("characterId")).toEqual([2, 2, 2]);
    expect(per("theme")).toEqual([3, 3]);
    expect(per("background")).toEqual([3, 3]);
    const fifteen = planBatch({ ...brief, allocation: "balanced", total: 15 });
    expect(fifteen.rows).toHaveLength(15);
    expect(fifteen.duplicates).toBe(3);
  });

  it("is repeatable for a seed", () => {
    expect(planBatch({ ...brief, allocation: "balanced", total: 7 }).rows).toEqual(planBatch({ ...brief, allocation: "balanced", total: 7 }).rows);
  });

  it("paired variants share one script per actor and theme across backgrounds", () => {
    const plan = planBatch({ ...brief, allocation: "paired" });
    expect(plan.rows).toHaveLength(12);
    expect(new Set(plan.rows.map((r) => r.pairId)).size).toBe(6);
  });

  it("says what's missing instead of planning nothing quietly", () => {
    const plan = planBatch({ ...brief, characters: [] });
    expect(plan.rows).toHaveLength(0);
    expect(plan.problems[0]).toMatch(/character/);
    expect(planBatch({ ...brief, characters: [], presenter: "none", allocation: "all" }).rows).toHaveLength(4);
  });

  it("estimates by presenter mode", () => {
    expect(planBatch({ ...brief, presenter: "none", allocation: "all" }).estimate.high).toBe(0);
    const actor = planBatch({ ...brief, presenter: "actor", allocation: "all" });
    expect(actor.estimate.low).toBe(12 * 303);
  });
});

describe("scripts", () => {
  it("splits the hook from the body", () => {
    expect(splitHook(EXAMPLE).hook).toBe("I just want to sleep again.");
    expect(sentencesOf(EXAMPLE)).toHaveLength(6);
  });

  it("stores spoken forms for words a voice may misread", () => {
    expect(spokenFormOf("3am.")).toBe("three a.m.");
    expect(spokenFormOf("£5")).toBe("five pounds");
    expect(spokenFormOf("£1")).toBe("one pound");
    expect(spokenFormOf("£2.50")).toBe("two pounds fifty");
    expect(spokenFormOf("40%")).toBe("forty percent");
    expect(spokenFormOf("2027,")).toBe("twenty twenty-seven");
    expect(spokenFormOf("1,200")).toBe("one thousand two hundred");
    expect(spokenFormOf("&")).toBe("and");
    expect(spokenFormOf("sleep.")).toBeNull();
    expect(speakability(EXAMPLE).map((f) => f.word)).toEqual(["3am"]);
    expect(spokenScript("Up at 3am.")).toBe("Up at three a.m.");
  });

  it("breaks a script into V3 scenes that hold every word once", () => {
    const scenes = scenesFor(EXAMPLE);
    expect(scenesMatchScript(scenes, EXAMPLE)).toBe(true);
    expect(scenes[0]).toBe("I just want|to sleep");
    expect(scenes).toContain("Rent.");
    expect(scenes).toContain("Food.");
    for (const s of scenes) expect(s.split("|").length).toBeLessThanOrEqual(2);
    for (const s of scenes) expect(s.split(/[|\s]+/).length).toBeLessThanOrEqual(5);
    // "So I hid the|letters and" was six words: too many building at once.
    expect(scenesFor("So I hid the letters and smiled at work.").every((s) => s.split(/[|\s]+/).length <= 5)).toBe(true);
  });

  it("without a voice, gives each word 0.38 s so one settles before the next; or fits them to a clip", () => {
    const t = readingTiming(["I just want|to sleep", "again.", "Rent."]);
    expect(t[0]).toBeCloseTo(2.43, 2); // 5 words x 0.38 + 0.53 settle (word_build_v3.py: 0.35-0.39 s a word)
    expect((t[0]! - 0.53) / 5).toBeGreaterThanOrEqual(0.38 - 1e-9);
    expect(t[1]).toBeCloseTo(1.2, 2); // reference: 1.35
    expect(t[2]).toBeCloseTo(2.0, 2); // "Rent." 1.1 + the 0.8 s hold of the last scene
    const fit = readingTiming(["a b", "c d."], { fitTo: 10 });
    expect(fit.reduce((a, b) => a + b, 0)).toBeCloseTo(10, 1);
  });

  it("flags repeated openings, near-identical endings and length", () => {
    const w = checkScripts(
      [
        { id: "q01", script: EXAMPLE },
        { id: "q02", script: "I just want one quiet morning. My idea of wealth is turning over and going back to sleep." },
        { id: "q03", script: "Short." },
      ],
      { minWords: 35, maxWords: 55, maxHookChars: 60 },
    );
    expect(w.find((x) => x.itemId === "q02" && x.kind === "opening")?.message).toContain("q01");
    expect(w.find((x) => x.itemId === "q02" && x.kind === "ending")).toBeTruthy();
    expect(w.find((x) => x.itemId === "q03" && x.kind === "length")).toBeTruthy();
    expect(w.find((x) => x.itemId === "q01" && x.kind === "speak")?.message).toContain("three a.m.");
  });

  it("splits pasted scripts by paragraph or line", () => {
    expect(splitPastedScripts("1. One.\n2. Two.")).toEqual(["One.", "Two."]);
    expect(splitPastedScripts("First line\nstill first.\n\nSecond.")).toEqual(["First line still first.", "Second."]);
  });

  it("writes an SRT", () => {
    expect(srtFor(["a|b", "c."], [1.5, 2])).toContain("00:00:01,500 --> 00:00:03,500");
  });
});

describe("items: locks, revisions, approvals", () => {
  const item = newItem("q01", { script: EXAMPLE, caption: "What would a little breathing room look like?", hashtags: ["#MoneyWorries"] }, "2026-12-21T10:00:00Z");

  it("rejects unknown fields by name", () => {
    expect(() => patchItem(item, { scirpt: "x" })).toThrow(/"scirpt"/);
  });

  it("a change bumps the revision, keeps a snapshot and reopens approvals", () => {
    const a = approveItem(approveItem(item, "script"), "final");
    expect(isFinalApproved(a)).toBe(true);
    const social = patchItem(a, { hashtags: ["money worries", "#Sleep"] }).item;
    expect(social.revision).toBe(2);
    expect(social.hashtags).toEqual(["#MoneyWorries", "#Sleep"]);
    expect(social.approvals.script).toBe(1);
    expect(social.approvals.final).toBeUndefined();
    expect(social.status).toBe("script-approved");
    expect(social.history[0]!.revision).toBe(1);
    const script = patchItem(a, { script: "New words." }).item;
    expect(script.approvals).toEqual({});
    expect(script.status).toBe("draft");
  });

  it("batch edits skip locked fields and say so; a direct edit can force them", () => {
    const locked = patchItem(item, { locks: ["script"] }).item;
    const r = patchItem(locked, { script: "Other.", background: "photo" });
    expect(r.skipped).toEqual(["script"]);
    expect(r.item.script).toBe(EXAMPLE);
    expect(r.item.background).toBe("photo");
    expect(patchItem(locked, { script: "Other." }, { force: true }).item.script).toBe("Other.");
  });

  it("a final approval needs the current script approved", () => {
    expect(() => approveItem(item, "final")).toThrow(/script first/);
  });

  it("round-trips through normalizeBatch", () => {
    const b = normalizeBatch({ format: QUOTES_FORMAT, id: "b1", brief: { ...DEFAULT_BRIEF, name: "Sleep" }, items: [item, item] });
    expect(b.items).toHaveLength(1);
    expect(b.name).toBe("Sleep");
    expect(normalizeBatch(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });

  it("makes hashtags", () => {
    expect(tag("financial wellbeing")).toBe("#FinancialWellbeing");
    expect(tag("#MoneyWorries")).toBe("#MoneyWorries");
  });
});

/** A rough Helvetica: 0.55 em per character, caps 0.72 em tall. */
const fake: Measure = (text, f) => {
  const w = text.length * f.size * 0.55 + text.length * (f.tracking ?? 0);
  return { width: w, left: 0, right: w, ascent: f.size * 0.72, descent: /[gjpqy]/.test(text) ? f.size * 0.2 : 0 };
};

describe("Word Build V3 layout", () => {
  const scenes = scenesFor(EXAMPLE);
  const layout = layoutV3(scenes, fake);

  it("fits a one-word scene to the headline box and centres every scene on y 360", () => {
    const food = layout.scenes[scenes.indexOf("Food.")]!;
    const ink = food[0]!.ink;
    expect(Math.max(ink.right - ink.left - V3.fit.width, ink.bottom - ink.top - V3.fit.height)).toBeCloseTo(0, 3);
    expect(ink.left).toBeCloseTo(V3.fit.x, 3);
    for (const sc of layout.scenes) {
      const top = Math.min(...sc.map((w) => w.ink.top));
      const bottom = Math.max(...sc.map((w) => w.ink.bottom));
      expect((top + bottom) / 2).toBeCloseTo(V3.fit.centreY, 3);
    }
  });

  it("right-aligns the transcript at x 972 inside 445 px, from y 640", () => {
    expect(layout.transcript).toHaveLength(EXAMPLE.split(" ").length);
    expect(layout.transcript[0]!.y).toBe(V3.transcript.top);
    expect(Math.min(...layout.transcript.map((w) => w.x))).toBeGreaterThanOrEqual(V3.transcript.right - V3.transcript.width - 1);
    expect(layout.transcript.every((w) => w.text === w.text.toUpperCase())).toBe(true);
  });

  it("knows which scene plays when, and when each word starts", () => {
    const timing = readingTiming(scenes);
    expect(sceneAt(timing, 0).scene).toBe(0);
    expect(sceneAt(timing, timing[0]! + 0.01).scene).toBe(1);
    expect(sceneAt(timing, 999).scene).toBe(scenes.length - 1);
    const starts = wordStarts(layout, timing);
    expect(starts).toHaveLength(layout.transcript.length);
    expect(starts.every((s, i) => i === 0 || s >= starts[i - 1]!)).toBe(true);
  });

  it("lays out a cover that fits, with the body below the hook", () => {
    const { hook, body } = splitHook(EXAMPLE);
    const c = layoutCover(hook, body, fake);
    expect(c.fits).toBe(true);
    expect(c.body[0]!.y).toBeGreaterThan(c.hookBottom);
    const long = layoutCover("This is a very long opening sentence that goes on and on and will never fit on the cover however small it gets, honestly.", body, fake);
    expect(long.fits).toBe(false);
  });

  it("closes the cover's line spacing up when the hook is shrunk to fit more lines", () => {
    const full = layoutCover("Rent due. Pay now.", "", fake);
    expect(full.hook[1]!.y - full.hook[0]!.y).toBe(V3.cover.step); // posts.py: 166 px at its own size
    const shrunk = layoutCover("I used to think being good with money meant never needing help.", "", fake);
    const gap = shrunk.hook[1]!.y - shrunk.hook[0]!.y;
    expect(shrunk.hook[0]!.scale).toBeLessThan(full.hook[0]!.scale);
    expect(gap).toBeLessThan(V3.cover.step);
    expect(gap).toBeCloseTo(V3.head.stepDescender * shrunk.hook[0]!.scale, 3); // "being good" has descenders
  });

  it("fades in from cream, crossfades through the photos and ends on cream, as posts.py does", () => {
    expect(photoState(["a", "b"], 0, 20)).toEqual({ from: null, to: "a", u: 0 });
    expect(photoState(["a", "b"], 3, 20)).toEqual({ from: "a", to: "a", u: 1 });
    expect(photoState(["a", "b"], 9, 20)).toEqual({ from: "b", to: "b", u: 1 });
    expect(photoState(["a", "b", "c"], 20, 20).from).toBeNull();
  });
});

describe("spoken forms keyed without punctuation", () => {
  it("flags 3am, as 3am and applies its override with the comma kept", async () => {
    const { speakability, spokenScript } = await import("./script");
    const f = speakability("Up at 3am, again.");
    expect(f.map((x) => x.word)).toContain("3am");
    expect(spokenScript("Up at 3am, again.", { "3am": "three in the morning" })).toBe("Up at three in the morning, again.");
  });
});

describe("models and shot shapes", () => {
  it("fills a brief's models with defaults: wide takes, 9:16 portraits, green still in the take's shape", () => {
    const m = resolveModels(undefined);
    expect(m.take).toEqual({ model: "seedance-2.5", shape: "16:9" });
    expect(m.portrait.shape).toBe("9:16");
    expect(m.still.shape).toBe("16:9");
    const n = resolveModels({ take: { model: "wan-3.0", shape: "4:3" }, voice: { model: "nope" } });
    expect(n.take).toEqual({ model: "wan-3.0", shape: "4:3" });
    expect(n.still.shape).toBe("4:3");
    expect(n.voice.model).toBe("elevenlabs-v4-yapper");
    expect(normalizeBrief({}).models?.take.shape).toBe("16:9");
  });
  it("names a frame's shape", () => {
    expect(shapeOf(1280, 720)).toBe("16:9");
    expect(shapeOf(640, 480)).toBe("4:3");
    expect(shapeOf(480, 854)).toBe("9:16");
  });
  it("sizes a wide take by its 9:16 middle, so the person matches a 9:16 take and keeps their sides", () => {
    const tall = actorRect({ width: 720, height: 1280 });
    const wide = actorRect({ width: 2276, height: 1280 });
    expect(wide.h).toBeCloseTo(tall.h, 3);
    expect(wide.w).toBeGreaterThan(tall.w * 3);
    const core = actorCore({ width: 2276, height: 1280 });
    expect(core.x).toBeCloseTo(tall.x, 1);
    expect(core.w).toBeCloseTo(tall.w, 1);
  });
});
