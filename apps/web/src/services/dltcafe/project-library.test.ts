import { describe, expect, it } from "vitest";
import { remapIds } from "./project-library";

describe("duplicate project media", () => {
  it("points every reference to a media item at the copy's own id", () => {
    const json = JSON.stringify({
      mediaLibrary: { items: [{ id: "a1", name: "hook" }] },
      timeline: { tracks: [{ clips: [{ id: "c1", mediaId: "a1" }] }] },
      cache: { a1: { w: 1 } },
      note: "a1 in prose stays",
    });
    const out = JSON.parse(remapIds(json, new Map([["a1", "b2"]])));
    expect(out.mediaLibrary.items[0].id).toBe("b2");
    expect(out.timeline.tracks[0].clips[0]).toEqual({ id: "c1", mediaId: "b2" });
    expect(out.cache).toEqual({ b2: { w: 1 } });
    expect(out.note).toBe("a1 in prose stays");
  });
});
