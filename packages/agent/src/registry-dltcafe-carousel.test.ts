import { describe, expect, it } from "vitest";
import { CAROUSEL_TOOLS } from "./registry-dltcafe-carousel";
import { DLTCAFE_TOOLS } from "./registry-dltcafe";
import type { EditingHost } from "./host";

const tool = (name: string) => CAROUSEL_TOOLS.find((t) => t.name === name)!;

/** A fake carousel API holding one carousel with a review. */
function fakeHost() {
  const doc: Record<string, any> = {
    name: "Test", runDir: "/x/run", engine: "live",
    slides: [{ id: "01-hook", source: "renders/slide-01-hook.mp4" }, { id: "02-body", stale: true }],
    review: { notes: [{ id: "n1", clipId: "02-body", t: 0, text: "Bigger headline", status: "open", author: "det", createdAt: "2026-12-19T00:00:00Z", replies: [] }] },
  };
  const calls: Array<[string, string, unknown]> = [];
  const host = {
    async carouselApi(method: string, path: string, body?: any) {
      calls.push([method, path, body]);
      if (path === "runs/open") return { key: "K" };
      if (path === "runs/K" && method === "GET") return { doc, history: { undo: 0, redo: 0 } };
      if (path === "runs/K" && method === "PATCH") { Object.assign(doc, body); return { doc }; }
      if (path.endsWith("/part")) return { stale: ["02-body"], warnings: [] };
      throw new Error(`unexpected ${method} ${path}`);
    },
  } as unknown as EditingHost;
  return { host, doc, calls };
}

describe("carousel tools", () => {
  it("are registered with the DLT Cafe tools", () => {
    for (const t of CAROUSEL_TOOLS) expect(DLTCAFE_TOOLS).toContain(t);
    expect(tool("delete_carousel_slide").destructive).toBe(true);
  });

  it("refuse cleanly without the carousel API", async () => {
    const r = await tool("list_brands").handler({}, {} as EditingHost);
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("UNSUPPORTED");
  });

  it("open a run by path, edit a slide and answer a note", async () => {
    const { host, doc, calls } = fakeHost();
    const edit = await tool("update_carousel_slide").handler({ carousel: "~/run", slide: "02-body", key: "headline", value: "Hi" }, host);
    expect(edit.ok).toBe(true);
    expect(calls[0]).toEqual(["POST", "runs/open", { dir: "~/run" }]);
    const notes = await tool("list_carousel_notes").handler({ carousel: "K" }, host);
    expect((notes.data as any).notes[0].slideNumber).toBe(2);
    const reply = await tool("reply_carousel_note").handler({ carousel: "K", noteId: "n1", text: "Done", resolve: true }, host);
    expect(reply.ok).toBe(true);
    const n = doc.review.notes[0];
    expect(n.status).toBe("done");
    expect(n.replies.at(-1).author).toBe("claude");
  });
});
