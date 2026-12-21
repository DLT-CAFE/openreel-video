// DLT Cafe: text from the agent goes on text tracks. Upstream insertTimelineOverlay puts a new
// overlay on the first unlocked track (often a video track, in a gap between clips) and creates
// "video" tracks when it stacks, so MCP-made titles landed on the host's video track. Here, with
// no trackId given: the first text track that is free for the whole span, else a new text track
// at the top. An explicit trackId keeps the upstream behaviour.
import { v4 as uuidv4 } from "uuid";
import { useProjectStore } from "../../stores/project-store";
import { insertTimelineOverlay } from "../../stores/project/insert-timeline-overlay";

interface Span { trackId?: string; startTime: number; duration: number }

/** Is [start, end) free on this track, counting media clips and every kind of overlay? */
export function trackIsFree(project: Record<string, unknown>, trackId: string, start: number, end: number): boolean {
  const timeline = project.timeline as { tracks: { id: string; clips: Span[] }[] };
  const track = timeline.tracks.find((t) => t.id === trackId);
  if (!track) return false;
  const overlays = ["textClips", "shapeClips", "svgClips", "stickerClips"].flatMap(
    (k) => ((project[k] as Span[] | undefined) ?? []).filter((o) => o.trackId === trackId),
  );
  const eps = 1e-4;
  return [...track.clips, ...overlays].every((s) => s.startTime + s.duration <= start + eps || s.startTime >= end - eps);
}

export async function insertTextOverlay<T>(
  startTime: number,
  duration: number,
  create: (trackId: string) => T | null,
  preferredTrackId?: string,
): Promise<T | null> {
  if (preferredTrackId) return insertTimelineOverlay(startTime, duration, create, preferredTrackId);
  const state = useProjectStore.getState();
  const project = state.project as unknown as Record<string, unknown>;
  const start = Math.max(0, startTime);
  const free = state.project.timeline.tracks.find(
    (t) => t.type === "text" && !t.locked && trackIsFree(project, t.id, start, start + duration),
  );
  if (free) return create(free.id);

  state.beginHistoryGroup("Place text");
  try {
    const trackId = `track-${uuidv4()}`;
    const result = await useProjectStore.getState().addTrack("text", 0, { mode: "standard", trackId });
    if (!result.success) return null;
    return create(trackId);
  } finally {
    useProjectStore.getState().endHistoryGroup();
  }
}
