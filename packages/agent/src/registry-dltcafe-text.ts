// DLT Cafe: strict create_text_clip / update_text_clip. They replace the upstream tools of the same
// name (registry-dltcafe.ts pushes them; the registry map lets later tools win).
//
// Why: upstream took `updates: { type: "object" }` and passed `transform` straight to the title
// engine, which shallow-merges it. An agent that sent `position`, `x`/`y`, or a half position got a
// success back while nothing moved (or the other axis became NaN). These versions check every field,
// accept position as a frame fraction or in pixels, merge partial transforms properly, and return the
// clip's new state after the write.
import type { RegisteredTool } from "./registry";
import type { EditingHost } from "./host";
import type { JSONSchema, ToolResult } from "./types";
import type { Action } from "@openreel/core/types/actions";

const str: JSONSchema = { type: "string" };
const num: JSONSchema = { type: "number" };
const obj = (properties: Record<string, JSONSchema>, required: string[] = [], description?: string): JSONSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
  ...(description ? { description } : {}),
});
const ok = (summary: string, data?: unknown): ToolResult => ({ ok: true, summary, data });
const fail = (message: string, code = "INVALID_PARAMS"): ToolResult => ({ ok: false, summary: message, error: { code, message } });
const genId = () => `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const TEXT_ANIMATIONS = [
  "none", "typewriter", "fade", "slide-left", "slide-right", "slide-up", "slide-down", "scale", "blur",
  "bounce", "rotate", "wave", "shake", "pop", "glitch", "split", "flip", "word-by-word", "rainbow",
  "rise", "drop", "elastic", "swing", "zoom-blur", "cascade",
] as const;

/** TextStyle fields the title engine understands. */
export const TEXT_STYLE_FIELDS = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "color", "backgroundColor", "strokeColor",
  "strokeWidth", "shadowColor", "shadowBlur", "shadowOffsetX", "shadowOffsetY", "textAlign",
  "verticalAlign", "lineHeight", "letterSpacing", "textDecoration", "shader",
] as const;

const XY = obj({ x: num, y: num }, []);
const POSITION: JSONSchema = obj({ x: num, y: num }, [], "Centre of the text as a fraction of the frame: x 0 = left edge, 1 = right; y 0 = top, 1 = bottom. 0.5/0.5 is the middle.");
const POSITION_PX: JSONSchema = obj({ x: num, y: num }, [], "Centre of the text in project pixels from the top-left (e.g. x 540, y 1260 on a 1080x1350 frame). Converted to position.");
const STYLE: JSONSchema = {
  type: "object",
  additionalProperties: false,
  description: "Text style. Only the listed fields; colours as #RRGGBB.",
  properties: Object.fromEntries(TEXT_STYLE_FIELDS.map((k) => [k, k === "shader" ? { type: "object" } : k.match(/Size|Width|Blur|Offset|Height|Spacing/) ? num : k === "fontWeight" ? { type: ["number", "string"] } : str])) as Record<string, JSONSchema>,
};
const TRANSFORM: JSONSchema = obj({ position: POSITION, scale: XY, rotation: num, anchor: XY, opacity: num }, [], "Partial transform; anything left out is kept.");
const ANIMATION: JSONSchema = {
  description: `Entrance/exit preset: ${TEXT_ANIMATIONS.join(", ")}. A string, or { type, inDuration?, outDuration? }.`,
  anyOf: [{ type: "string", enum: [...TEXT_ANIMATIONS] }, obj({ type: { type: "string", enum: [...TEXT_ANIMATIONS] }, preset: { type: "string", enum: [...TEXT_ANIMATIONS] }, inDuration: num, outDuration: num })],
} as JSONSchema;

const PLACEMENT_FIELDS = { position: POSITION, positionPx: POSITION_PX, transform: TRANSFORM, style: STYLE, animation: ANIMATION, animationInSec: num, animationOutSec: num };

const CREATE_CLIP = obj({ text: str, startTime: num, duration: num, trackId: str, ...PLACEMENT_FIELDS, id: { type: "string", description: "Only used by hosts without a live editor." }, keyframes: { type: "array" } }, ["text"]);
const UPDATES = obj({ text: str, ...PLACEMENT_FIELDS });

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** Names fields not in the schema (recursively for listed sub-objects); null when all are known. */
export function unknownIn(value: unknown, schema: JSONSchema, path = ""): string | null {
  const s = schema as { properties?: Record<string, JSONSchema>; anyOf?: JSONSchema[]; additionalProperties?: unknown };
  if (s.anyOf) {
    if (!isRec(value)) return null;
    const objSchema = s.anyOf.find((x) => (x as { properties?: unknown }).properties);
    return objSchema ? unknownIn(value, objSchema, path) : null;
  }
  const items = (schema as { items?: JSONSchema }).items;
  if (Array.isArray(value) && items) {
    for (let i = 0; i < value.length; i++) {
      const nested = unknownIn(value[i], items, `${path}[${i}]`);
      if (nested) return nested;
    }
    return null;
  }
  if (!s.properties || !isRec(value)) return null;
  for (const key of Object.keys(value)) {
    const sub = s.properties[key];
    const where = path ? `${path}.${key}` : key;
    if (!sub) {
      if (s.additionalProperties === false) return `Unknown field "${where}". Valid fields${path ? ` in ${path}` : ""}: ${Object.keys(s.properties).join(", ")}`;
      continue;
    }
    const nested = unknownIn(value[key], sub, where);
    if (nested) return nested;
  }
  return null;
}

function checkNumbers(v: Rec | undefined, where: string): string | null {
  if (!v) return null;
  for (const [k, n] of Object.entries(v)) if (typeof n !== "number" || !Number.isFinite(n)) return `${where}.${k} must be a number`;
  return null;
}

function animationOf(v: unknown): { animation?: string; inSec?: number; outSec?: number; error?: string } {
  if (v === undefined) return {};
  const name = typeof v === "string" ? v : isRec(v) ? (v.type ?? v.preset) : undefined;
  if (typeof name !== "string" || !(TEXT_ANIMATIONS as readonly string[]).includes(name)) return { error: `animation must be one of ${TEXT_ANIMATIONS.join(", ")}` };
  const r = isRec(v) ? v : {};
  return { animation: name, inSec: typeof r.inDuration === "number" ? r.inDuration : undefined, outSec: typeof r.outDuration === "number" ? r.outDuration : undefined };
}

interface TextClipView { id: string; trackId?: string; text?: string; startTime?: number; duration?: number; transform?: Rec; style?: Rec }

function findTextClip(host: EditingHost, id: string): TextClipView | undefined {
  const clips = (host.getProject() as unknown as { textClips?: TextClipView[] }).textClips ?? [];
  return clips.find((c) => c.id === id);
}

function projectSize(host: EditingHost): { width: number; height: number } {
  const s = (host.getProject() as unknown as { settings?: { width?: number; height?: number } }).settings ?? {};
  return { width: s.width || 1920, height: s.height || 1080 };
}

/** Build the full transform to write: existing values, then transform, then position / positionPx. */
function resolveTransform(host: EditingHost, existing: Rec | undefined, input: Rec): { transform?: Rec; error?: string } {
  const t = isRec(input.transform) ? input.transform : undefined;
  const pos = isRec(input.position) ? input.position : undefined;
  const px = isRec(input.positionPx) ? input.positionPx : undefined;
  if (!t && !pos && !px) return {};
  if ([t?.position, pos, px].filter(Boolean).length > 1) return { error: "Give the position once: position, positionPx or transform.position" };
  for (const [v, w] of [[pos, "position"], [px, "positionPx"], [t?.position, "transform.position"], [t?.scale, "transform.scale"], [t?.anchor, "transform.anchor"]] as const) {
    const e = checkNumbers(isRec(v) ? v : undefined, w);
    if (e) return { error: e };
  }
  const base: Rec = {
    position: { x: 0.5, y: 0.5 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    anchor: { x: 0.5, y: 0.5 },
    opacity: 1,
    ...(existing ?? {}),
  };
  const merge = (a: unknown, b: unknown) => ({ ...(isRec(a) ? a : {}), ...(isRec(b) ? b : {}) });
  let position = merge(base.position, t?.position ?? pos);
  if (px) {
    const { width, height } = projectSize(host);
    position = merge(position, { ...(typeof px.x === "number" ? { x: px.x / width } : {}), ...(typeof px.y === "number" ? { y: px.y / height } : {}) });
  }
  const out: Rec = {
    ...base,
    position,
    scale: merge(base.scale, t?.scale),
    anchor: merge(base.anchor, t?.anchor),
    ...(typeof t?.rotation === "number" ? { rotation: t.rotation } : {}),
    ...(typeof t?.opacity === "number" ? { opacity: t.opacity } : {}),
  };
  const p = out.position as { x: number; y: number };
  if (p.x < -1 || p.x > 2 || p.y < -1 || p.y > 2) {
    return { error: `position ${p.x.toFixed(3)}, ${p.y.toFixed(3)} is far outside the frame. position is a fraction of the frame (0-1); use positionPx for pixels.` };
  }
  if (typeof out.opacity === "number" && (out.opacity < 0 || out.opacity > 1)) return { error: "transform.opacity must be 0-1" };
  return { transform: out };
}

export function textClipView(host: EditingHost, id: string) {
  const c = findTextClip(host, id);
  if (!c) return { id };
  const { width, height } = projectSize(host);
  const p = (c.transform?.position ?? {}) as { x?: number; y?: number };
  return {
    id: c.id,
    trackId: c.trackId,
    text: c.text,
    startTime: c.startTime,
    duration: c.duration,
    transform: c.transform,
    positionPx: typeof p.x === "number" && typeof p.y === "number" ? { x: Math.round(p.x * width), y: Math.round(p.y * height) } : undefined,
    style: c.style,
  };
}

export const TEXT_TOOLS: RegisteredTool[] = [
  {
    name: "create_text_clip",
    domain: "text",
    title: "Create text",
    description:
      "Create a text overlay. Pass { clip: { text, startTime?, duration?, trackId?, style?, animation?, position? | positionPx? | transform? } }. position is the text centre as a fraction of the frame (0.5,0.5 = middle); positionPx is in project pixels. Unknown fields are rejected. Returns the clip's new state.",
    inputSchema: obj({ clip: CREATE_CLIP }, ["clip"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownIn(args, obj({ clip: CREATE_CLIP }, ["clip"]));
      if (bad) return fail(bad);
      host.requireOpenProject();
      const clip = isRec(args.clip) ? args.clip : undefined;
      if (!clip) return fail("clip is required");
      const text = typeof clip.text === "string" ? clip.text : "";
      if (!text.trim()) return fail("clip.text is required");
      for (const k of ["startTime", "duration", "animationInSec", "animationOutSec"]) {
        if (clip[k] !== undefined && (typeof clip[k] !== "number" || !Number.isFinite(clip[k] as number) || (clip[k] as number) < 0)) return fail(`clip.${k} must be a number of seconds, 0 or more`);
      }
      if (clip.duration === 0) return fail("clip.duration must be more than 0");
      const anim = animationOf(clip.animation);
      if (anim.error) return fail(anim.error);
      const placed = resolveTransform(host, undefined, clip);
      if (placed.error) return fail(placed.error);
      const startSec = typeof clip.startTime === "number" ? clip.startTime : 0;
      const durationSec = typeof clip.duration === "number" ? clip.duration : 3;
      let id: string | undefined;
      if (typeof host.createTextOverlay === "function") {
        const ref = await host.createTextOverlay({
          text,
          startSec,
          durationSec,
          trackId: typeof clip.trackId === "string" ? clip.trackId : undefined,
          style: isRec(clip.style) ? clip.style : undefined,
          animation: anim.animation,
          animationInSec: (clip.animationInSec as number | undefined) ?? anim.inSec,
          animationOutSec: (clip.animationOutSec as number | undefined) ?? anim.outSec,
        });
        id = ref.id;
        if (placed.transform) {
          if (typeof host.updateTextOverlay !== "function") return fail("This host cannot position text", "UNSUPPORTED");
          await host.updateTextOverlay(id, { transform: placed.transform });
        }
      } else {
        const result = await host.applyAction({
          type: "text/create",
          id: genId(),
          timestamp: Date.now(),
          params: { clip: { ...clip, ...(placed.transform ? { transform: placed.transform } : {}) } },
        } as Action);
        if (!result.success) return fail(result.error?.message ?? "text/create failed", result.error?.code ?? "ERROR");
        return ok(`Created text "${text}"`, { actionId: result.actionId });
      }
      return ok(`Created text "${text}"${anim.animation ? ` (${anim.animation})` : ""}`, textClipView(host, id));
    },
  },
  {
    name: "update_text_clip",
    domain: "text",
    title: "Update text",
    description:
      "Change a text overlay. Pass { clipId, updates: { text?, style?, animation?, position? | positionPx? | transform? } }. position is the text centre as a fraction of the frame (0.5,0.5 = middle); positionPx is in project pixels; a partial position or transform keeps the rest. Unknown fields are rejected. Returns the clip's new state.",
    inputSchema: obj({ clipId: str, updates: UPDATES }, ["clipId", "updates"]),
    readOnly: false,
    destructive: false,
    expensive: false,
    handler: async (args, host) => {
      const bad = unknownIn(args, obj({ clipId: str, updates: UPDATES, clipIndex: num, atSec: num, trackIndex: num }));
      if (bad) return fail(bad);
      host.requireOpenProject();
      if (typeof args.clipId !== "string" || !args.clipId.trim()) return fail("clipId is required");
      const clipId = args.clipId;
      const updates = isRec(args.updates) ? args.updates : undefined;
      if (!updates || Object.keys(updates).length === 0) return fail("updates must contain at least one field: text, style, animation, position, positionPx or transform");
      // The live host reports a missing clip itself; a host without project.textClips may still hold it.
      const existing = findTextClip(host, clipId);
      if (!existing && typeof host.updateTextOverlay !== "function") return fail(`Text clip "${clipId}" not found`, "NOT_FOUND");
      if (updates.text !== undefined && (typeof updates.text !== "string" || !updates.text.trim())) return fail("updates.text must be non-empty text");
      const anim = animationOf(updates.animation);
      if (anim.error) return fail(anim.error);
      const placed = resolveTransform(host, existing?.transform, updates);
      if (placed.error) return fail(placed.error);
      if (typeof host.updateTextOverlay === "function") {
        await host.updateTextOverlay(clipId, {
          text: typeof updates.text === "string" ? updates.text : undefined,
          style: isRec(updates.style) ? updates.style : undefined,
          transform: placed.transform,
          animation: anim.animation,
          animationInSec: (updates.animationInSec as number | undefined) ?? anim.inSec,
          animationOutSec: (updates.animationOutSec as number | undefined) ?? anim.outSec,
        });
      } else {
        const result = await host.applyAction({
          type: "text/update",
          id: genId(),
          timestamp: Date.now(),
          params: { clipId, updates: { ...updates, ...(placed.transform ? { transform: placed.transform } : {}) } },
        } as Action);
        if (!result.success) return fail(result.error?.message ?? "text/update failed", result.error?.code ?? "ERROR");
      }
      const changed = Object.keys(updates).join(", ");
      return ok(`Updated text (${changed})`, textClipView(host, clipId));
    },
  },
];
