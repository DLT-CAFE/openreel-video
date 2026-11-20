import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildStylesIndex, resolveStyleFile } from "./styles";

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "styles-"));
  const cat = path.join(root, "editing-styles/studio-catalog/catalog");
  const media = path.join(root, "editing-styles/studio-catalog/app/public/styles");
  mkdirSync(cat, { recursive: true });
  mkdirSync(media, { recursive: true });
  writeFileSync(path.join(cat, "catalog.json"), JSON.stringify({ version: 1, styles: [{ id: "b-style", name: "B", kind: "reel" }, { id: "a-style", name: "A", kind: "long" }] }));
  for (const f of ["a-style.jpg", "a-style.mp4", "b-style.jpg", "ss-one.jpg", "ss-one.mp4"]) writeFileSync(path.join(media, f), "x");
  mkdirSync(path.join(root, "a-style"));
  writeFileSync(path.join(root, "a-style/SKILL.md"), "# a");
  mkdirSync(path.join(root, "shorts-studio/styles/ss-one"), { recursive: true });
  writeFileSync(path.join(root, "shorts-studio/styles/ss-one/SKILL.md"), "# ss");
  writeFileSync(path.join(root, "shorts-studio/catalog.json"), JSON.stringify({
    collection: "shorts-studio", label: "Shorts Studio", count: 1,
    styles: [{ id: "ss-one", name: "One", kind: "reel", collection: "shorts-studio", archetype: "paradox-confession", measured: { wpm: 170 } }],
  }));
  return root;
}

describe("creator styles index", () => {
  it("keeps the main styles in order and merges Shorts Studio after them", () => {
    const root = fixture();
    const idx = buildStylesIndex(root);
    expect(idx.styles.map((s) => s.id)).toEqual(["b-style", "a-style", "ss-one"]);
    expect(idx.collections).toEqual([{ id: "shorts-studio", label: "Shorts Studio", count: 1 }]);
    const ss = idx.styles[2];
    expect(ss.collection).toBe("shorts-studio");
    expect(ss.skillPath).toBe(path.join(root, "shorts-studio/styles/ss-one/SKILL.md"));
    expect(ss.media).toMatchObject({ poster: "ss-one.jpg", loop: "ss-one.mp4" });
    expect(idx.missing).toEqual([{ id: "b-style", what: ["loop", "SKILL.md"] }]);
    expect(resolveStyleFile("media/ss-one.mp4", root)).toBe(path.join(root, "editing-styles/studio-catalog/app/public/styles/ss-one.mp4"));
  });

  it("works without the collection installed", () => {
    const root = fixture();
    const idx = buildStylesIndex(path.join(root));
    expect(idx.ok).toBe(true);
    expect(buildStylesIndex(path.join(root, "nope")).ok).toBe(false);
  });
});
