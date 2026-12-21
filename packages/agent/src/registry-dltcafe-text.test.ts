import { describe, it, expect } from "vitest";
import { HeadlessHost } from "./headless-host";
import { executeTool, unknownTopLevelFields } from "./executor";
import { makeEmptyProject } from "./test-fixtures";
import type { EditingHost } from "./host";

type Rec = Record<string, unknown>;

/** A host that keeps text clips in project.textClips, like the live editor. */
function textHost(width = 1080, height = 1350) {
  const base = makeEmptyProject() as unknown as Rec;
  const project = { ...base, settings: { ...(base.settings as Rec), width, height }, textClips: [] as Rec[] };
  const host = new HeadlessHost(project as never);
  const calls: Array<{ id: string; opts: Rec }> = [];
  Object.assign(host, {
    getProject: () => project,
    async createTextOverlay(opts: Rec) {
      const clip = {
        id: `t${project.textClips.length + 1}`,
        trackId: "tt",
        text: opts.text,
        startTime: opts.startSec,
        duration: opts.durationSec,
        style: opts.style ?? {},
        transform: { position: { x: 0.5, y: 0.5 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 }, opacity: 1 },
      };
      project.textClips.push(clip);
      return { id: clip.id, trackId: "tt" };
    },
    async updateTextOverlay(id: string, opts: Rec) {
      calls.push({ id, opts });
      const clip = project.textClips.find((c) => c.id === id);
      if (!clip) throw new Error("not found");
      if (opts.text !== undefined) clip.text = opts.text;
      // The title engine shallow-merges transform; the tool must send a complete one.
      if (opts.transform) clip.transform = { ...(clip.transform as Rec), ...(opts.transform as Rec) };
      return { id, trackId: "tt" };
    },
  });
  return { host: host as EditingHost, project, calls };
}

describe("strict text tools", () => {
  it("places new text by frame fraction and returns its state in pixels", async () => {
    const { host } = textHost();
    const res = await executeTool("create_text_clip", { clip: { text: "Hello", position: { x: 0.25, y: 0.9 } } }, host);
    expect(res.ok).toBe(true);
    const data = res.data as Rec;
    expect((data.transform as Rec).position).toEqual({ x: 0.25, y: 0.9 });
    expect(data.positionPx).toEqual({ x: 270, y: 1215 });
  });

  it("moves text by pixels and keeps the axis that was not given", async () => {
    const { host, project } = textHost();
    await executeTool("create_text_clip", { clip: { text: "Hi", position: { x: 0.2, y: 0.3 } } }, host);
    const res = await executeTool("update_text_clip", { clipId: "t1", updates: { positionPx: { y: 1260 } } }, host);
    expect(res.ok).toBe(true);
    const pos = ((project.textClips[0] as Rec).transform as Rec).position as Rec;
    expect(pos.x).toBeCloseTo(0.2);
    expect(pos.y).toBeCloseTo(1260 / 1350);
    expect((res.data as Rec).positionPx).toEqual({ x: 216, y: 1260 });
  });

  it("merges a partial transform instead of dropping scale and anchor", async () => {
    const { host, project } = textHost();
    await executeTool("create_text_clip", { clip: { text: "Hi" } }, host);
    await executeTool("update_text_clip", { clipId: "t1", updates: { transform: { position: { x: 0.1 } } } }, host);
    const t = (project.textClips[0] as Rec).transform as Rec;
    expect(t.position).toEqual({ x: 0.1, y: 0.5 });
    expect(t.scale).toEqual({ x: 1, y: 1 });
    expect(t.anchor).toEqual({ x: 0.5, y: 0.5 });
  });

  it("rejects fields it does not know instead of reporting success", async () => {
    const { host, calls } = textHost();
    await executeTool("create_text_clip", { clip: { text: "Hi" } }, host);
    const top = await executeTool("update_text_clip", { clipId: "t1", updates: { x: 100, y: 200 } }, host);
    expect(top.ok).toBe(false);
    expect(top.summary).toMatch(/Unknown field "updates.x"/);
    const style = await executeTool("update_text_clip", { clipId: "t1", updates: { style: { size: 40 } } }, host);
    expect(style.ok).toBe(false);
    expect(style.summary).toMatch(/updates.style.size/);
    expect(calls).toHaveLength(0);
  });

  it("catches pixels passed as a fraction", async () => {
    const { host } = textHost();
    await executeTool("create_text_clip", { clip: { text: "Hi" } }, host);
    const res = await executeTool("update_text_clip", { clipId: "t1", updates: { position: { x: 540, y: 1260 } } }, host);
    expect(res.ok).toBe(false);
    expect(res.summary).toMatch(/positionPx/);
  });

  it("refuses two positions at once and unknown animations", async () => {
    const { host } = textHost();
    await executeTool("create_text_clip", { clip: { text: "Hi" } }, host);
    expect((await executeTool("update_text_clip", { clipId: "t1", updates: { position: { x: 0.1 }, positionPx: { x: 10 } } }, host)).ok).toBe(false);
    expect((await executeTool("update_text_clip", { clipId: "t1", updates: { animation: "explode" } }, host)).ok).toBe(false);
  });
});

describe("unknown top-level fields", () => {
  it("are rejected with a suggestion before the tool runs", async () => {
    const host = new HeadlessHost(makeEmptyProject());
    const res = await executeTool("rename_project", { name: "A", nmae: "B" }, host);
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("INVALID_PARAMS");
    expect(res.summary).toMatch(/nmae → name\?/);
  });

  it("still allow clip references and fields handlers are known to read", () => {
    const clipSchema = { type: "object", properties: { clipId: { type: "string" } } };
    expect(unknownTopLevelFields(clipSchema, { clipIndex: 0 })).toBeNull();
    const trackSchema = { type: "object", properties: { type: { type: "string" } } };
    expect(unknownTopLevelFields(trackSchema, { type: "video", name: "Image 2" }, "add_track")).toBeNull();
    expect(unknownTopLevelFields(trackSchema, { type: "video", colour: "red" }, "add_track")).not.toBeNull();
  });

  it("leave tools with no listed properties alone", () => {
    expect(unknownTopLevelFields({ type: "object" }, { anything: 1 })).toBeNull();
  });
});
