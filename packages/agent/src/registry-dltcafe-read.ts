// DLT Cafe: read tools that see the whole timeline. Upstream get_clip only knew media clips (it
// answered "ok" with nothing for a text clip), list_tracks counted text on a track as 0 clips,
// and open_project needed the save id ("<id>-slot-N") that list_projects prints rather than the
// project id every other tool returns. These override the upstream tools of the same name.
import type { RegisteredTool } from "./registry";
import type { EditingHost } from "./host";
import type { JSONSchema, ToolResult } from "./types";
import { itemView, trackView } from "./state-after-write";
import { textClipView } from "./registry-dltcafe-text";

const str: JSONSchema = { type: "string" };
const obj = (properties: Record<string, JSONSchema>, required: string[] = []): JSONSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: true,
});
const ok = (summary: string, data?: unknown): ToolResult => ({ ok: true, summary, data });
const fail = (message: string, code = "INVALID_PARAMS"): ToolResult => ({ ok: false, summary: message, error: { code, message } });
type Rec = Record<string, unknown>;

const proj = (host: EditingHost) => host.getProject() as unknown as Rec;
const tracksOf = (p: Rec) => ((p.timeline as Rec).tracks as { id: string }[]) ?? [];

/** A plain project id → its newest save id; a save id passes through. */
export async function resolveProjectId(host: EditingHost, id: string): Promise<string> {
  if (/-slot-\d+$/.test(id) || typeof host.listProjects !== "function") return id;
  const refs = await host.listProjects();
  const match = refs.find((r) => r.id === id) ?? refs.find((r) => r.id.startsWith(`${id}-slot-`));
  return match?.id ?? id;
}

export const READ_TOOLS: RegisteredTool[] = [
  {
    name: "get_clip",
    domain: "clip",
    title: "Get clip",
    description: "Full detail for one item on the timeline by id: a media clip, or a text, shape, SVG or sticker overlay (kind says which; text includes positionPx).",
    inputSchema: obj({ clipId: str }, ["clipId"]),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      host.requireOpenProject();
      const id = String(args.clipId ?? "");
      const v = itemView(host, proj(host), id);
      return v ? ok(`${String(v.kind)} clip ${id}`, v) : fail(`No clip or overlay with id ${id}. Use list_clips or list_text_clips.`, "NOT_FOUND");
    },
  },
  {
    name: "list_tracks",
    domain: "track",
    title: "List tracks",
    description: "All timeline tracks, top first. clipCount counts everything on the track (media clips and overlays); mediaClipCount and overlayCounts break it down.",
    inputSchema: obj({}),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (_args, host) => {
      host.requireOpenProject();
      const p = proj(host);
      return ok("list_tracks ok", tracksOf(p).map((_t, i) => trackView(p, i)));
    },
  },
  {
    name: "list_text_clips",
    domain: "text",
    title: "List text",
    description: "Every text overlay: id, text, timing, track and position (fraction and pixels), in timeline order. Use the ids with update_text_clip.",
    inputSchema: obj({}),
    readOnly: true,
    destructive: false,
    expensive: false,
    handler: async (_args, host) => {
      host.requireOpenProject();
      const p = proj(host);
      const ts = tracksOf(p);
      const items = ((p.textClips as { id: string; startTime: number }[] | undefined) ?? [])
        .slice()
        .sort((a, b) => a.startTime - b.startTime)
        .map((c) => {
          const v = textClipView(host, c.id) as Rec;
          return { ...v, trackIndex: ts.findIndex((t) => t.id === v.trackId) };
        });
      return ok(`${items.length} text clip(s)`, items);
    },
  },
  {
    name: "open_project",
    domain: "project",
    title: "Open project",
    description: "Open a saved project and make it active. id is the project id (as create_project and other tools return it) or a save id from list_projects.",
    inputSchema: obj({ id: str }, ["id"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      if (typeof host.openProject !== "function") return fail("open_project is not available in this host", "UNSUPPORTED");
      const ref = await host.openProject(await resolveProjectId(host, String(args.id)));
      return ok(`Opened project "${ref.name}"`, ref);
    },
  },
];
