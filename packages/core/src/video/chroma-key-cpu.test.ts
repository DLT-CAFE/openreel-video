import { describe, expect, it } from "vitest";
import { chromaKeyPixels, normalizeChromaKey, parseKeyColor } from "./chroma-key-cpu";

const GG = { enabled: true, keyColor: { r: 0.18, g: 0.643, b: 0.31 }, tolerance: 0.55, edgeSoftness: 0.1, spillSuppression: 0.5 };
const alphaOf = (rgb: [number, number, number], s = GG) => {
  const d = new Uint8ClampedArray([...rgb, 255]);
  chromaKeyPixels(d, s);
  return { a: d[3], g: d[1] };
};

describe("chroma key", () => {
  it("keys the GoalGen green screen, its shadows and highlights", () => {
    expect(alphaOf([46, 164, 79]).a).toBe(0);
    expect(alphaOf([20, 90, 40]).a).toBe(0); // shadowed screen
    expect(alphaOf([90, 210, 120]).a).toBe(0); // bright screen
  });
  it("keeps skin, hair, white, cream and dark clothes", () => {
    for (const c of [[217, 153, 128], [120, 80, 60], [255, 255, 255], [247, 241, 230], [30, 30, 35], [200, 40, 40]] as [number, number, number][]) {
      expect(alphaOf(c).a, c.join(",")).toBe(255);
    }
  });
  it("pulls green spill out of kept pixels", () => {
    const { a, g } = alphaOf([150, 190, 140]);
    expect(a).toBeGreaterThan(0);
    expect(g).toBeLessThan(190);
  });
  it("accepts hex and rejects unknown fields by name", () => {
    expect(parseKeyColor("#2EA44F")).toEqual({ r: 46 / 255, g: 164 / 255, b: 79 / 255 });
    const bad = normalizeChromaKey({ keyColor: "#00ff00", similarity: 0.4 });
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.error).toContain("similarity");
    expect(!bad.ok && bad.error).toContain("tolerance");
    const good = normalizeChromaKey({ keyColor: "#2ea44f", tolerance: 0.5 });
    expect(good.ok && good.value.keyColor.g).toBeCloseTo(0.643, 2);
    expect(normalizeChromaKey({ tolerance: 3 }).ok).toBe(false);
  });
});

describe("chroma key edges and shadows (DLT Cafe)", () => {
  const ACCEPT = { ...GG, tolerance: 0.4 }; // the acceptance test's settings
  it("keys dark, shadowed screen green at the clip's corners", () => {
    expect(alphaOf([8, 65, 36], ACCEPT).a).toBe(0);
    expect(alphaOf([13, 63, 40], ACCEPT).a).toBe(0);
  });
  it("still keeps near-black hair and dark clothes", () => {
    for (const c of [[20, 20, 20], [30, 30, 35], [40, 32, 28], [60, 45, 38]] as [number, number, number][]) {
      expect(alphaOf(c, ACCEPT).a, c.join(",")).toBe(255);
    }
  });
  it("un-mixes the key from soft-edge pixels so hair edges don't go teal", () => {
    // 50% dark-brown hair over the screen.
    const hair = [50, 35, 30], key = [46, 164, 79];
    const mix = hair.map((v, i) => Math.round((v + key[i]) / 2)) as [number, number, number];
    const d = new Uint8ClampedArray([...mix, 255]);
    chromaKeyPixels(d, ACCEPT);
    expect(d[3]).toBeGreaterThan(0);
    expect(d[3]).toBeLessThan(255);
    expect(d[1]).toBeLessThanOrEqual(Math.max(d[0], d[2]) + 1); // no green cast left
    expect(d[2]).toBeLessThan(80); // and no blue-teal cast
  });
  it("never leaves the frame's outer rows more opaque than the pixels inside", () => {
    const w = 8, h = 8;
    const d = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) d.set([46, 164, 79, 255], i * 4);
    for (let x = 0; x < w; x++) d.set([150, 140, 130, 255], x * 4); // an off-colour first row
    chromaKeyPixels(d, ACCEPT, w);
    for (let i = 0; i < w * h; i++) expect(d[i * 4 + 3]).toBe(0);
  });
});
