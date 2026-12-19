import { describe, expect, it } from "vitest";
import {
  applyHtmlPart,
  applyPlanPart,
  captionText,
  contrastRatio,
  contrastWarning,
  copyId,
  exportNames,
  htmlParts,
  injectCss,
  insertSlideAfter,
  liveThemeFromBrand,
  loopTrim,
  moveSlide,
  normalizeCarousel,
  planParts,
  recolourCss,
  removeSlide,
  reorderSlides,
  templateTokens,
  type CarouselDoc,
} from "./index";

const doc = (): CarouselDoc =>
  normalizeCarousel({
    format: "openreel-carousel",
    version: 1,
    name: "Test",
    engine: "live",
    runDir: "/tmp/run",
    slides: [
      { id: "01-hook", kind: "loop", source: "renders/slide-01-hook.mp4", duration: 6 },
      { id: "02-easing", kind: "loop", duration: 8 },
      { id: "03-cta", kind: "html", html: "src/03-cta.html" },
    ],
    caption: "Hook line",
    hashtags: ["motion", "#design"],
  });

describe("carousel document", () => {
  it("normalizes and rejects bad input", () => {
    expect(doc().aspect).toBe("4:5");
    expect(() => normalizeCarousel({ format: "x" })).toThrow();
    expect(() =>
      normalizeCarousel({ format: "openreel-carousel", version: 1, engine: "live", runDir: "/r", slides: [{ id: "a", kind: "loop" }, { id: "a", kind: "loop" }] }),
    ).toThrow(/Duplicate/);
  });

  it("moves, reorders, removes and inserts slides", () => {
    expect(moveSlide(doc(), "03-cta", 0).slides.map((s) => s.id)).toEqual(["03-cta", "01-hook", "02-easing"]);
    expect(reorderSlides(doc(), ["02-easing", "03-cta", "01-hook"]).slides[0]!.id).toBe("02-easing");
    expect(() => reorderSlides(doc(), ["01-hook"])).toThrow();
    expect(removeSlide(doc(), "02-easing").slides).toHaveLength(2);
    const d = insertSlideAfter(doc(), "01-hook", { id: copyId(doc(), "01-hook"), kind: "loop" });
    expect(d.slides[1]!.id).toBe("01-hook-copy");
  });

  it("names exports in order and writes the caption", () => {
    expect(exportNames(doc()).map((e) => e.name)).toEqual(["01.mp4", "02.mp4", "03.mp4"]);
    expect(captionText(doc())).toBe("Hook line\n\n#motion #design\n");
  });

  it("trims videos to whole bars", () => {
    expect(loopTrim(6, 10)).toEqual({ inPoint: 0, outPoint: 6, duration: 6 });
    expect(loopTrim(undefined, 7.3)).toEqual({ inPoint: 0, outPoint: 6, duration: 6 });
  });
});

const SLIDE = `<!doctype html><html><head><style>.x{}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="6" data-width="1080">
  <div class="small" data-edit="kicker" data-edit-label="Small line">this post is</div>
  <div id="w" class="big" data-word="STATIC." data-edit="headline" data-edit-attr="data-word" data-layout-allow-overlap></div>
  <div class="mix" data-edit="mixed">a <b>b</b></div>
  <img data-edit="photo" src="assets/a.png" />
  <audio data-duration="6"></audio>
</div>
<script type="application/json" data-edit-params>{"hitAt":1.5,"ballSize":44,"_note":"x"}</script>
<script>const DUR = 6;</script></body></html>`;

describe("live slide parts", () => {
  it("reads text, attributes, params and the loop length", () => {
    const parts = htmlParts(SLIDE);
    const by = Object.fromEntries(parts.map((p) => [p.key, p]));
    expect(by.kicker!.value).toBe("this post is");
    expect(by.kicker!.label).toBe("Small line");
    expect(by.headline!.value).toBe("STATIC.");
    expect(by.mixed!.readOnly).toBe(true);
    expect(by.photo!.type).toBe("image");
    expect(by.hitAt!.type).toBe("time");
    expect(by.ballSize!.type).toBe("number");
    expect(by._note).toBeUndefined();
    expect(by.duration!.value).toBe(6);
  });

  it("writes parts back", () => {
    let h = applyHtmlPart(SLIDE, "kicker", "now <it> moves");
    expect(htmlParts(h).find((p) => p.key === "kicker")!.value).toBe("now <it> moves");
    h = applyHtmlPart(h, "headline", 'ALIVE "now"');
    expect(htmlParts(h).find((p) => p.key === "headline")!.value).toBe('ALIVE "now"');
    h = applyHtmlPart(h, "photo", "assets/b.png");
    expect(h).toContain('src="assets/b.png"');
    h = applyHtmlPart(h, "hitAt", 2);
    expect(h).toContain('"hitAt":2');
    h = applyHtmlPart(h, "duration", 8);
    expect(h).toContain('data-duration="8"');
    expect(h).toContain("const DUR = 8;");
    expect(() => applyHtmlPart(h, "duration", 5)).toThrow();
    expect(() => applyHtmlPart(h, "mixed", "x")).toThrow(/markup/);
    expect(() => applyHtmlPart(h, "nope", "x")).toThrow();
  });
});

describe("static slide parts", () => {
  const tpl = "<h1>__HEADLINE__</h1><b>__HERO_WORD__</b>__CONTENT__<i>__HANDLE__</i><img src='__BG__'>";
  const plan = { handle: "@a", slides: [{ index: 1, headline: "Hi", hero_word: "you", content: { type: "chips", items: ["a"] } }] };

  it("shows only fields the template uses", () => {
    const parts = planParts(plan.slides[0]!, plan, templateTokens(tpl));
    expect(parts.map((p) => p.key)).toEqual(["headline", "hero_word", "bg_file", "content", "handle"]);
    expect(parts.find((p) => p.key === "handle")!.scope).toBe("carousel");
  });

  it("writes fields back", () => {
    let p = applyPlanPart(plan, 1, "headline", "Hello");
    expect((p.slides as Array<Record<string, unknown>>)[0]!.headline).toBe("Hello");
    p = applyPlanPart(p, 1, "handle", "@b");
    expect(p.handle).toBe("@b");
    p = applyPlanPart(p, 1, "content", '{"type":"chips","items":["x"]}');
    expect((p.slides as Array<Record<string, unknown>>)[0]!.content).toEqual({ type: "chips", items: ["x"] });
    expect(() => applyPlanPart(p, 1, "content", "{bad")).toThrow(/JSON/);
    expect(() => applyPlanPart(p, 9, "headline", "x")).toThrow();
  });
});

describe("brand colours", () => {
  it("computes contrast", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastWarning("#777777", "#888888")).toMatch(/under 4.5/);
    expect(contrastWarning("#000000", "#ffffff")).toBeNull();
  });

  it("recolours a style through its role map", () => {
    const css = recolourCss({ accent: ["--teal"], text: ["--moon", ".h{color:$}"] }, { accent: "#ff0000", text: "#eeeeee" });
    expect(css).toBe(":root{--teal:#ff0000;--moon:#eeeeee}.h{color:#eeeeee}");
    expect(injectCss("<head></head>", css)).toContain('<style id="dltcafe-brand">');
    expect(injectCss(injectCss("<head></head>", css), "a{}")).not.toContain("--teal");
  });

  it("builds a live theme only from real brand colours", () => {
    expect(liveThemeFromBrand("x", { colors: { primary: "#123456" } })).toBeNull();
    const t = liveThemeFromBrand("x", { colors: { primary: "#2041f2", accent: "#ff6a1f", background: "#0c1236", text: "#fff3e0" } })!;
    expect(t.colors.paper).toBe("#fff3e0");
    expect(t.colors.ink).toBe("#0c1236");
  });
});
