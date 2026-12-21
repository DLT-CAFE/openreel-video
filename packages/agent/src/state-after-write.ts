// DLT Cafe: every write returns the new state. Upstream action tools (add_track, add_clip,
// set_clip_keyframes, move_clip …) answer with only an action id, so an agent has to list the
// whole timeline again to find what it just made. executeTool snapshots the ids before a write
// and, when the result is that bare {actionId}, adds what was created, the clip or track the call
// named, and what was removed. Also: overlay-aware track and clip views shared with the read
// tools in registry-dltcafe-read.ts.
import type { EditingHost } from "./host";
import type { RegisteredTool } from "./registry";
import type { ToolResult } from "./types";
import { getClipDetail } from "./serialize";
import { textClipView } from "./registry-dltcafe-text";

type Rec = Record<string, unknown>;
interface RawItem { id: string; trackId?: string; startTime?: number; duration?: number }
interface RawTrack { id: string; type: string; name: string; locked?: boolean; hidden?: boolean; muted?: boolean; solo?: boolean; clips: RawItem[] }

export const OVERLAY_KINDS = [
  ["textClips", "text"],
  ["shapeClips", "shape"],
  ["svgClips", "svg"],
  ["stickerClips", "sticker"],
] as const;

function project(host: EditingHost): Rec | null {
  try {
    return host.getProject() as unknown as Rec;
  } catch {
    return null;
  }
}

function tracksOf(p: Rec): RawTrack[] {
  return ((p.timeline as Rec | undefined)?.tracks as RawTrack[] | undefined) ?? [];
}

export function overlaysOf(p: Rec): { kind: string; item: RawItem }[] {
  const out: { kind: string; item: RawItem }[] = [];
  for (const [key, kind] of OVERLAY_KINDS) for (const item of (p[key] as RawItem[] | undefined) ?? []) out.push({ kind, item });
  return out;
}

/** A track with media clips and overlays (text, shapes, SVG, stickers) counted separately. */
export function trackView(p: Rec, index: number) {
  const t = tracksOf(p)[index];
  const overlays = overlaysOf(p).filter((o) => o.item.trackId === t.id);
  const byKind: Record<string, number> = {};
  for (const o of overlays) byKind[o.kind] = (byKind[o.kind] ?? 0) + 1;
  return {
    index,
    id: t.id,
    type: t.type,
    name: t.name,
    locked: t.locked ?? false,
    hidden: t.hidden ?? false,
    muted: t.muted ?? false,
    solo: t.solo ?? false,
    clipCount: t.clips.length + overlays.length,
    mediaClipCount: t.clips.length,
    ...(overlays.length ? { overlayCounts: byKind } : {}),
  };
}

/** Any item on the timeline by id: a media clip or an overlay. */
export function itemView(host: EditingHost, p: Rec, id: string): Rec | undefined {
  const clip = getClipDetail(p as never, id);
  if (clip) return { kind: "media", ...clip };
  const ts = tracksOf(p);
  for (const o of overlaysOf(p)) {
    if (o.item.id !== id) continue;
    const trackIndex = ts.findIndex((t) => t.id === o.item.trackId);
    const base = o.kind === "text" ? (textClipView(host, id) as Rec) : (o.item as unknown as Rec);
    return { kind: o.kind, trackIndex, ...base };
  }
  return undefined;
}

export interface IdSnapshot {
  readonly tracks: ReadonlySet<string>;
  readonly items: ReadonlySet<string>;
}

function allItemIds(p: Rec): string[] {
  return [...tracksOf(p).flatMap((t) => t.clips.map((c) => c.id)), ...overlaysOf(p).map((o) => o.item.id)];
}

export function snapshotIds(host: EditingHost): IdSnapshot | null {
  const p = project(host);
  if (!p) return null;
  return { tracks: new Set(tracksOf(p).map((t) => t.id)), items: new Set(allItemIds(p)) };
}

const isBareAction = (data: unknown): boolean =>
  typeof data === "object" && data !== null && Object.keys(data).length === 1 && "actionId" in data;

/** Adds the new state to a successful write that only reported its action id. */
export function withStateAfterWrite(
  tool: RegisteredTool,
  args: Rec,
  result: ToolResult,
  host: EditingHost,
  before: IdSnapshot | null,
): ToolResult {
  if (!result.ok || tool.readOnly || !before || !isBareAction(result.data)) return result;
  const p = project(host);
  if (!p) return result;
  try {
    const ts = tracksOf(p);
    const createdTracks = ts.map((t, i) => (before.tracks.has(t.id) ? null : trackView(p, i))).filter(Boolean);
    const nowItems = allItemIds(p);
    const createdItems = nowItems.filter((id) => !before.items.has(id)).map((id) => itemView(host, p, id)).filter(Boolean);
    const nowSet = new Set(nowItems);
    const removed = [...before.items].filter((id) => !nowSet.has(id));
    const removedTracks = [...before.tracks].filter((id) => !ts.some((t) => t.id === id));

    const state: Rec = { ...(result.data as Rec) };
    if (createdTracks.length === 1) state.track = createdTracks[0];
    else if (createdTracks.length > 1) state.tracks = createdTracks;
    if (createdItems.length === 1) state.clip = createdItems[0];
    else if (createdItems.length > 1) state.clips = createdItems;

    const named = typeof args.clipId === "string" ? args.clipId : undefined;
    if (named && !state.clip && nowSet.has(named)) state.clip = itemView(host, p, named);
    const namedTrack = typeof args.trackId === "string" ? args.trackId : undefined;
    if (namedTrack && !state.track) {
      const i = ts.findIndex((t) => t.id === namedTrack);
      if (i >= 0) state.track = trackView(p, i);
    }
    if (removed.length) state.removedClipIds = removed;
    if (removedTracks.length) state.removedTrackIds = removedTracks;
    return { ...result, data: state };
  } catch {
    return result;
  }
}
