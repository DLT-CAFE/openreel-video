// DLT Cafe: writes return state; get_clip / list_tracks / list_text_clips see overlays;
// open_project takes plain ids; duplicate_project swaps template text.
import { describe, it, expect } from "vitest";
import { HeadlessHost } from "./headless-host";
import { executeTool } from "./executor";
import { makeEmptyProject } from "./test-fixtures";
import type { EditingHost, ProjectRef } from "./host";

type Rec = Record<string, unknown>;

function host() {
  const h = new HeadlessHost(makeEmptyProject());
  return h as unknown as EditingHost;
}

describe("writes return the new state", () => {
  it("add_track returns the new track", async () => {
    const h = host();
    const res = await executeTool("add_track", { trackType: "video" }, h);
    expect(res.ok, res.summary).toBe(true);
    const data = res.data as Rec;
    expect(data.actionId).toBeTruthy();
    expect((data.track as Rec).type).toBe("video");
    expect(typeof (data.track as Rec).id).toBe("string");
  });

  it("a write naming a track returns that track", async () => {
    const h = host();
    const add = await executeTool("add_track", { trackType: "video" }, h);
    const trackId = ((add.data as Rec).track as Rec).id as string;
    const res = await executeTool("rename_track", { trackId, name: "Host" }, h);
    expect(res.ok, res.summary).toBe(true);
    expect(((res.data as Rec).track as Rec).name).toBe("Host");
  });

  it("leaves results that already carry state alone", async () => {
    const h = host();
    const res = await executeTool("create_project", { name: "X" }, h);
    expect(Object.keys((res.data ?? {}) as Rec)).not.toContain("track");
  });
});

/** A project with one video track holding a media clip, and a text overlay on a text track. */
function overlayHost() {
  const base = makeEmptyProject() as unknown as Rec;
  const project = {
    ...base,
    settings: { ...(base.settings as Rec), width: 1080, height: 1920 },
    timeline: {
      ...(base.timeline as Rec),
      tracks: [
        { id: "tt", type: "text", name: "Text 1", clips: [] },
        { id: "tv", type: "video", name: "Video 1", clips: [{ id: "c1", mediaId: "m1", startTime: 0, duration: 5 }] },
      ],
    },
    textClips: [
      { id: "t1", trackId: "tt", text: "Hello", startTime: 1, duration: 2, style: {}, transform: { position: { x: 0.5, y: 0.25 } } },
    ],
  };
  const h = new HeadlessHost(project as never) as unknown as EditingHost & Rec;
  Object.assign(h, { getProject: () => project });
  return { host: h as EditingHost, project, raw: h };
}

describe("reads see overlays", () => {
  it("get_clip returns a text clip with its pixel position", async () => {
    const { host: h } = overlayHost();
    const res = await executeTool("get_clip", { clipId: "t1" }, h);
    expect(res.ok, res.summary).toBe(true);
    const d = res.data as Rec;
    expect(d.kind).toBe("text");
    expect(d.text).toBe("Hello");
    expect(d.positionPx).toEqual({ x: 540, y: 480 });
    expect(d.trackIndex).toBe(0);
  });

  it("get_clip on a missing id is an error, not an empty success", async () => {
    const { host: h } = overlayHost();
    const res = await executeTool("get_clip", { clipId: "nope" }, h);
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("NOT_FOUND");
  });

  it("list_tracks counts text on a track", async () => {
    const { host: h } = overlayHost();
    const res = await executeTool("list_tracks", {}, h);
    const [text, video] = res.data as Rec[];
    expect(text.clipCount).toBe(1);
    expect(text.overlayCounts).toEqual({ text: 1 });
    expect(video.clipCount).toBe(1);
    expect(video.mediaClipCount).toBe(1);
  });

  it("list_text_clips lists every text overlay", async () => {
    const { host: h } = overlayHost();
    const res = await executeTool("list_text_clips", {}, h);
    expect((res.data as Rec[]).map((c) => c.text)).toEqual(["Hello"]);
  });
});

describe("projects", () => {
  it("open_project takes the project id and opens its newest save", async () => {
    const { host: h, raw } = overlayHost();
    const opened: string[] = [];
    Object.assign(raw, {
      listProjects: async (): Promise<ProjectRef[]> => [
        { id: "p1-slot-2", name: "P1" },
        { id: "p2-slot-0", name: "P2" },
      ],
      openProject: async (id: string) => {
        opened.push(id);
        return { id: id.replace(/-slot-\d+$/, ""), name: "P1" };
      },
    });
    const res = await executeTool("open_project", { id: "p1" }, h);
    expect(res.ok, res.summary).toBe(true);
    expect(opened).toEqual(["p1-slot-2"]);
  });

  it("duplicate_project copies a template and swaps its text by id", async () => {
    const { host: h, raw, project } = overlayHost();
    const calls: Rec[] = [];
    Object.assign(raw, {
      duplicateProject: async (name: string) => ({ id: "copy", name }),
      updateTextOverlay: async (id: string, opts: Rec) => {
        calls.push({ id, ...opts });
        const c = project.textClips.find((t) => t.id === id)!;
        c.text = opts.text as string;
        return { id, trackId: "tt" };
      },
      saveProject: async () => ({ id: "copy", name: "Mind 02" }),
    });
    const res = await executeTool("duplicate_project", { name: "Mind 02", textUpdates: [{ clipId: "t1", text: "New quote" }] }, h);
    expect(res.ok, res.summary).toBe(true);
    const d = res.data as Rec;
    expect((d.project as Rec).name).toBe("Mind 02");
    expect((d.textClips as Rec[])[0].text).toBe("New quote");
    expect(calls).toEqual([{ id: "t1", text: "New quote" }]);
  });

  it("duplicate_project names text ids that aren't in the copy", async () => {
    const { host: h, raw } = overlayHost();
    Object.assign(raw, { duplicateProject: async (name: string) => ({ id: "copy", name }) });
    const res = await executeTool("duplicate_project", { name: "X", textUpdates: [{ clipId: "zz", text: "a" }] }, h);
    expect(res.ok).toBe(false);
    expect(res.summary).toContain("zz");
  });

  it("duplicate_project rejects unknown fields", async () => {
    const { host: h } = overlayHost();
    const res = await executeTool("duplicate_project", { name: "X", textUpdates: [{ clipId: "t1", txt: "a" }] }, h);
    expect(res.ok).toBe(false);
    expect(res.summary).toContain("txt");
  });
});
