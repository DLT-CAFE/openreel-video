// DLT Cafe: the carousel API against a throwaway live run and static run.
// Needs the carousel-studio skill on disk (skipped otherwise).
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { handleCarouselApi } from "./api";
import { skillRoot } from "./config";

const live = path.join(skillRoot(), "engines/live-carousel/templates/motion");
const hasSkill = existsSync(live);
const call = async (method: string, rel: string, body?: unknown) => {
  const r = await handleCarouselApi(method, rel.split("?")[0]!, new URLSearchParams(rel.split("?")[1] ?? ""), async () => (body === undefined ? "" : JSON.stringify(body)));
  return r as { status: number; json: any };
};

describe.skipIf(!hasSkill)("carousel api", () => {
  let tmp: string;
  let liveDir: string;
  let staticDir: string;
  beforeAll(() => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "car-"));
    process.env.OPENREEL_MEDIA_ROOTS = tmp;
    liveDir = path.join(tmp, "live");
    mkdirSync(liveDir);
    mkdirSync(path.join(liveDir, "src"));
    for (const n of ["01-hook", "02-easing"]) cpSync(path.join(live, "src", `${n}.html`), path.join(liveDir, "src", `${n}.html`));
    writeFileSync(path.join(liveDir, "carousel.json"), JSON.stringify({ title: "T", slides: ["01-hook", "02-easing"] }));
    writeFileSync(path.join(liveDir, "src/02-easing.html"), readFileSync(path.join(liveDir, "src/02-easing.html"), "utf8").replace('<div id="w-linear" class="big"', '<div id="w-linear" class="big" data-edit="word1" data-edit-attr="data-word"'));
    staticDir = path.join(tmp, "runs", "r1");
    mkdirSync(staticDir, { recursive: true });
    writeFileSync(path.join(staticDir, "plan.json"), JSON.stringify({ slug: "r1", template: "template-chalk.html", handle: "@x", slides: [{ index: 1, headline: "Hi", lines: ["A", "B"] }, { index: 2, headline: "Two" }] }));
  });

  it("opens a live run, edits a part, undoes it", async () => {
    const o = await call("POST", "runs/open", { dir: liveDir });
    expect(o.status).toBe(200);
    expect(o.json.doc.slides.map((s: any) => s.id)).toEqual(["01-hook", "02-easing"]);
    const key = o.json.key;
    const p = await call("GET", `runs/${key}/slides/02-easing/parts`);
    expect(p.json.parts.find((x: any) => x.key === "word1").value).toBe("LINEAR.");
    expect(p.json.parts.find((x: any) => x.key === "duration").value).toBe(8);
    const e = await call("POST", `runs/${key}/slides/02-easing/part`, { key: "word1", value: "SMOOTH." });
    expect(e.status).toBe(200);
    expect(readFileSync(path.join(liveDir, "src/02-easing.html"), "utf8")).toContain('data-word="SMOOTH."');
    const bad = await call("POST", `runs/${key}/slides/02-easing/part`, { key: "duration", value: 5 });
    expect(bad.status).toBe(400);
    await call("POST", `runs/${key}/undo`);
    expect(readFileSync(path.join(liveDir, "src/02-easing.html"), "utf8")).toContain('data-word="LINEAR."');
    const d = await call("POST", `runs/${key}/slides/01-hook/duplicate`);
    expect(d.json.newId).toBe("01-hook-copy");
    const r = await call("POST", `runs/${key}/reorder`, { ids: ["02-easing", "01-hook-copy", "01-hook"] });
    expect(JSON.parse(readFileSync(path.join(liveDir, "carousel.json"), "utf8")).slides).toEqual(["02-easing", "01-hook-copy", "01-hook"]);
    expect(r.json.doc.slides[0].id).toBe("02-easing");
    const x = await call("DELETE", `runs/${key}/slides/01-hook-copy`);
    expect(x.json.doc.slides).toHaveLength(2);
    const c = await call("PUT", `runs/${key}/slides/01-hook/code`, { text: "<html></html>" });
    expect(c.status).toBe(200);
    expect(c.json.history.undo.at(-1)).toBe("code of 01-hook");
  });

  it("opens a static run and edits plan fields", async () => {
    const o = await call("POST", "runs/open", { dir: staticDir });
    expect(o.json.doc.engine).toBe("static");
    expect(o.json.doc.style).toBe("chalk");
    const key = o.json.key;
    const p = await call("GET", `runs/${key}/slides/s1/parts`);
    expect(p.json.parts.find((x: any) => x.key === "lines").value).toBe("A\nB");
    await call("POST", `runs/${key}/slides/s2/part`, { key: "headline", value: "New", everywhere: false });
    const plan = JSON.parse(readFileSync(path.join(staticDir, "plan.json"), "utf8"));
    expect(plan.slides[1].headline).toBe("New");
    const col = await call("POST", `runs/${key}/slides/s1/part`, { key: "color:accent", value: "#ff0000" });
    expect(col.status).toBe(400); // no brand: no colours to pick from
    const n = await call("PATCH", `runs/${key}`, { caption: "Cap", hashtags: ["a"], slideNotes: { s1: "note" } });
    expect(n.json.doc.caption).toBe("Cap");
    expect(n.json.doc.slides[0].notes).toBe("note");
  });

  it("lists brands and styles", async () => {
    const b = await call("GET", "brands");
    expect(b.json.brands.map((x: any) => x.id)).toContain("dltcafe");
    const s = await call("GET", "styles?brand=goalgen");
    expect(s.json.styles.filter((x: any) => x.kind === "builtin")).toHaveLength(7);
  });
});
