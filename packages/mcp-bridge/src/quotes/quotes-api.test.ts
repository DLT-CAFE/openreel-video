// DLT Cafe: the Quotes API against a throwaway ventures root: the first-run batch of 12, reopening
// keeps edits, locks and batch actions, approvals, and export of approved revisions only.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { handleQuotesApi } from "./api";

type Reply = { status: number; json: any };
const call = async (method: string, rel: string, body?: unknown, bytes?: Buffer): Promise<Reply> => {
  const [p, q] = rel.split("?");
  const r = await handleQuotesApi(method, p!, new URLSearchParams(q ?? ""), async () => (body === undefined ? "" : JSON.stringify(body)), async () => bytes ?? Buffer.alloc(0));
  return r as Reply;
};

const SCRIPTS = Array.from({ length: 12 }, (_, i) => `Script number ${i + 1} opens here. ${"word ".repeat(36)}and it ends on line ${i + 1}.`).join("\n\n");

describe("quotes api", () => {
  let tmp: string;
  beforeAll(() => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "quotes-"));
    process.env.OPENREEL_VENTURES_ROOT = path.join(tmp, "ventures");
    process.env.OPENREEL_MEDIA_ROOTS = tmp;
    process.env.OPENREEL_QUOTES_EXPORT_ROOT = path.join(tmp, "exports");
    const chars = path.join(tmp, "ventures", "goalgen", "03-design-creative", "reference", "brand", "characters");
    for (const id of ["priya", "tom", "kemi"]) {
      mkdirSync(path.join(chars, id), { recursive: true });
      writeFileSync(path.join(chars, id, "character.json"), JSON.stringify({ name: id[0]!.toUpperCase() + id.slice(1), version: 1 }));
    }
  });

  const brief = { name: "First run", brand: "goalgen", characters: ["priya", "tom", "kemi"], themes: ["financial wellbeing", "self-belief"], backgrounds: ["cream", "photo"], presenter: "still", allocation: "all", total: 12 };

  it("plans without writing, refusing unknown fields by name", async () => {
    const p = await call("POST", "plan", { brief });
    expect(p.status).toBe(200);
    expect(p.json.rows).toHaveLength(12);
    expect(p.json.unknown).toEqual([]);
    const bad = await call("POST", "batches", { brief: { ...brief, colour: "red" } });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain("colour");
    expect((await call("GET", "batches?brand=goalgen")).json.batches).toHaveLength(0);
  });

  let key = "";
  it("makes exactly 12 rows, scripts pasted in order, and lists it", async () => {
    const r = await call("POST", "batches", { brief, scripts: SCRIPTS });
    expect(r.status).toBe(200);
    key = r.json.key;
    expect(r.json.batch.items).toHaveLength(12);
    expect(r.json.batch.items[0].script).toMatch(/^Script number 1 /);
    expect(r.json.batch.items[11].characterVersion).toBe(1);
    expect(existsSync(path.join(r.json.dir, "quotes.openreel.json"))).toBe(true);
    const list = (await call("GET", "batches")).json.batches;
    expect(list).toHaveLength(1);
    expect(list[0].counts.items).toBe(12);
  });

  it("reopening keeps edits, selection and filters", async () => {
    await call("PATCH", `b/${key}/items/q03`, { patch: { caption: "Edited caption", locks: ["script"] } });
    await call("PATCH", `b/${key}`, { ui: { tab: "review", selected: ["q03", "q04"], filters: { status: "draft" } } });
    const again = await call("GET", `b/${key}`);
    const q03 = again.json.batch.items.find((i: any) => i.id === "q03");
    expect(q03.caption).toBe("Edited caption");
    expect(q03.revision).toBe(2);
    expect(again.json.batch.ui).toMatchObject({ tab: "review", selected: ["q03", "q04"], filters: { status: "draft" } });
    expect(again.json.history.undo).toHaveLength(1); // the ui change is not an undo step
  });

  it("closing the open row is saved, so a refresh doesn't reopen it", async () => {
    await call("PATCH", `b/${key}`, { ui: { tab: "review", open: "q03" } });
    expect((await call("GET", `b/${key}`)).json.batch.ui.open).toBe("q03");
    await call("PATCH", `b/${key}`, { ui: { tab: "review", open: null } });
    const after = await call("GET", `b/${key}`);
    expect(after.json.batch.ui.open).toBeUndefined();
    expect(after.json.batch.ui.tab).toBe("review");
  });

  it("batch actions skip locked fields and report them; undo puts content back but keeps the place", async () => {
    const r = await call("POST", `b/${key}/bulk`, { ids: ["q03", "q04"], action: "patch", patch: { script: "Replaced." } });
    expect(r.json.report.changed).toEqual(["q04"]);
    expect(r.json.report.skipped).toEqual([{ id: "q03", reason: "locked: script" }]);
    const u = await call("POST", `b/${key}/undo`);
    expect(u.json.batch.items.find((i: any) => i.id === "q04").script).toMatch(/^Script number 4/);
    expect(u.json.batch.ui.selected).toEqual(["q03", "q04"]);
  });

  it("approves in two stages, exports only the current approved revision", async () => {
    const early = await call("PUT", `b/${key}/export/q01/1.png`, undefined, Buffer.from("png"));
    expect(early.status).toBe(400);
    expect(early.json.error).toContain("approved");
    const final1 = await call("POST", `b/${key}/bulk`, { ids: ["q01", "q02"], action: "approve-final" });
    expect(final1.json.report.skipped.map((s: any) => s.reason)).toEqual(["script not approved", "script not approved"]);
    await call("POST", `b/${key}/bulk`, { ids: ["q01"], action: "approve-script" });
    await call("POST", `b/${key}/bulk`, { ids: ["q01"], action: "approve-final" });
    const mp4 = await call("PUT", `b/${key}/export/q01/1.mp4`, undefined, Buffer.from("fake mp4"));
    expect(mp4.status).toBe(200);
    expect(path.basename(mp4.json.file)).toMatch(/_q01_r1\.mp4$/);
    const fin = await call("POST", `b/${key}/export/q01/finish`, { revision: 1, files: [mp4.json.file], srt: "1\n00:00:00,000 --> 00:00:01,000\nHi\n" });
    expect(fin.status).toBe(200);
    expect(fin.json.files.map((f: string) => path.extname(f))).toEqual([".mp4", ".txt", ".srt"]);
    const manifest = JSON.parse(readFileSync(fin.json.manifest, "utf8"));
    expect(manifest.entries[0]).toMatchObject({ item: "q01", revision: 1 });
    expect(fin.json.batch.items.find((i: any) => i.id === "q01").exports).toHaveLength(1);
    // A later edit reopens approval: the old render no longer exports.
    await call("PATCH", `b/${key}/items/q01`, { patch: { caption: "New" } });
    const stale = await call("PUT", `b/${key}/export/q01/1.mp4`, undefined, Buffer.from("x"));
    expect(stale.status).toBe(400);
  });

  it("keeps files inside the batch", async () => {
    expect((await call("GET", `b/${key}/file/../../etc/passwd`)).status).toBe(404);
    expect((await call("GET", `b/${key}/file/.openreel/history.json`)).status).toBe(404);
    expect((await call("GET", "b/bm90LWEtYmF0Y2g")).status).toBe(400);
  });

  it("serves batch, character and library files by their own relative path", async () => {
    const batch = (await call("GET", `b/${key}`)).json;
    writeFileSync(path.join(batch.dir, "note.txt"), "hi");
    const f = await call("GET", `b/${key}/file/note.txt`);
    expect((f as unknown as { file: string }).file).toBe(path.join(batch.dir, "note.txt"));
    const chars = path.join(tmp, "ventures", "goalgen", "03-design-creative", "reference", "brand", "characters");
    writeFileSync(path.join(chars, "priya", "portrait.png"), "png");
    const c = await call("GET", "characters/goalgen/priya/file/portrait.png");
    expect((c as unknown as { file: string }).file).toBe(path.join(chars, "priya", "portrait.png"));
    const lib = path.join(tmp, "ventures", "goalgen", "03-design-creative", "reference", "brand", "quotes", "photos");
    mkdirSync(lib, { recursive: true });
    writeFileSync(path.join(lib, "a.jpg"), "jpg");
    const l = await call("GET", "library/goalgen/file/photos/a.jpg");
    expect((l as unknown as { file: string }).file).toBe(path.join(lib, "a.jpg"));
    expect((await call("GET", "characters/goalgen/priya/file/../tom/character.json")).status).toBe(404);
  });
});
