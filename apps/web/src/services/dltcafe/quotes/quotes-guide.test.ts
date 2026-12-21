import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_STEPS, placeCard } from "./quotes-guide";

const VIEW = { width: 1280, height: 800 };
const CARD = { width: 320, height: 160 };

describe("quotes guide card placement", () => {
  it("centres the card when a step has no target", () => {
    expect(placeCard(null, CARD, VIEW)).toEqual({ left: 480, top: 320 });
  });
  it("puts the card below a target when there's room", () => {
    expect(placeCard({ left: 100, top: 100, width: 200, height: 40 }, CARD, VIEW)).toEqual({ left: 100, top: 152 });
  });
  it("puts it above a target near the bottom", () => {
    expect(placeCard({ left: 100, top: 600, width: 200, height: 100 }, CARD, VIEW)).toEqual({ left: 100, top: 428 });
  });
  it("puts it beside a tall target", () => {
    expect(placeCard({ left: 20, top: 50, width: 400, height: 700 }, CARD, VIEW)).toEqual({ left: 432, top: 50 });
  });
  it("keeps the card inside the window for a target that fills it", () => {
    const p = placeCard({ left: 0, top: 0, width: 1280, height: 800 }, CARD, VIEW);
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + CARD.width).toBeLessThanOrEqual(VIEW.width - 12);
    expect(p.top + CARD.height).toBeLessThanOrEqual(VIEW.height - 12);
  });
  it("never runs off the right edge", () => {
    expect(placeCard({ left: 1200, top: 100, width: 60, height: 30 }, CARD, VIEW).left).toBe(1280 - 320 - 12);
  });
});

describe("quotes guide steps", () => {
  const dir = join(__dirname, "../../../components/dltcafe/quotes");
  const source = ["BatchStudio.tsx", "BriefPanel.tsx", "ReviewPanel.tsx", "ModelsPanel.tsx"].map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  it("points every step at a control that is marked in the studio", () => {
    for (const [screen, steps] of Object.entries(GUIDE_STEPS)) {
      expect(steps.length, screen).toBeGreaterThan(2);
      for (const s of steps) if (s.target) expect(source, `${screen}: ${s.target}`).toMatch(new RegExp(`guide="${s.target}"`));
    }
  });
});
