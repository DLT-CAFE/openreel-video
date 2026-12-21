// DLT Cafe: use a finished project as a template. duplicate_project copies a project (media,
// tracks, keyed clips, keyframes, text, background) into a new one, opens it, and can swap text
// by clip id in the same call: ids are kept in the copy, so read them once from the template with
// list_text_clips. The template itself is never changed.
import type { RegisteredTool } from "./registry";
import type { JSONSchema, ToolResult } from "./types";
import { textClipView, unknownIn } from "./registry-dltcafe-text";

const str: JSONSchema = { type: "string" };
const obj = (properties: Record<string, JSONSchema>, required: string[] = []): JSONSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const ok = (summary: string, data?: unknown): ToolResult => ({ ok: true, summary, data });
const fail = (message: string, code = "INVALID_PARAMS"): ToolResult => ({ ok: false, summary: message, error: { code, message } });

const TEXT_UPDATE = obj({ clipId: str, text: str }, ["clipId", "text"]);
const SCHEMA = obj(
  {
    name: { type: "string", description: "Name of the new project." },
    sourceId: { type: "string", description: "Project to copy (project id or save id). Default: the open project, saved first." },
    textUpdates: { type: "array", items: TEXT_UPDATE, description: "New text for text clips in the copy, by clip id (ids match the template's)." },
  },
  ["name"],
);

export const TEMPLATE_TOOLS: RegisteredTool[] = [
  {
    name: "duplicate_project",
    domain: "project",
    title: "Duplicate project (template)",
    description:
      "Use a project as a template: copy it into a new project named `name` and open the copy (the source is not changed). Everything comes along: media, tracks, chroma keys, keyframes, text and background. Clip ids are kept, so pass textUpdates [{clipId, text}] to swap text in the same call (get ids from list_text_clips on the template). Returns the new project and its text clips.",
    inputSchema: SCHEMA,
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownIn(args, SCHEMA);
      if (bad) return fail(bad);
      if (typeof host.duplicateProject !== "function") return fail("duplicate_project is not available in this host", "UNSUPPORTED");
      const name = String(args.name ?? "").trim();
      if (!name) return fail("name is required");
      const updates = (Array.isArray(args.textUpdates) ? args.textUpdates : []) as { clipId: string; text: string }[];

      const project = await host.duplicateProject(name, typeof args.sourceId === "string" ? args.sourceId : undefined);
      const texts = () => ((host.getProject() as unknown as { textClips?: { id: string; startTime: number }[] }).textClips ?? []);
      const missing = updates.filter((u) => !texts().some((c) => c.id === u.clipId)).map((u) => u.clipId);
      if (missing.length) {
        return fail(`Copied to "${project.name}" (${project.id}), but these text clip ids aren't in it: ${missing.join(", ")}. Nothing was changed in the copy; use list_text_clips.`, "NOT_FOUND");
      }
      if (updates.length) {
        if (typeof host.updateTextOverlay !== "function") return fail("This host cannot change text", "UNSUPPORTED");
        for (const u of updates) await host.updateTextOverlay(u.clipId, { text: u.text });
        if (typeof host.saveProject === "function") await host.saveProject();
      }
      const textClips = texts()
        .slice()
        .sort((a, b) => a.startTime - b.startTime)
        .map((c) => textClipView(host, c.id));
      return ok(`Created "${project.name}" from the template${updates.length ? ` with ${updates.length} text change(s)` : ""}`, { project, textClips });
    },
  },
];
