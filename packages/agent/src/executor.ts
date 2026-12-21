import type { EditingHost } from "./host";
import type { ToolResult } from "./types";
import { getTool } from "./registry";
import { resolveClipId } from "./serialize";
import { snapshotIds, withStateAfterWrite } from "./state-after-write"; // DLT Cafe
import { EXTRA_ACCEPTED_FIELDS } from "./schema-extras";

/**
 * Resolve agent-friendly clip references (clipIndex / atSec [+ trackIndex]) to a
 * canonical clipId so the model never has to juggle UUIDs. Leaves an explicit
 * clipId untouched.
 */
function resolveRefs(
  args: Record<string, unknown>,
  host: EditingHost,
): Record<string, unknown> {
  if (typeof args.clipId === "string") return args;
  const hasRef =
    typeof args.clipIndex === "number" || typeof args.atSec === "number";
  if (!hasRef) return args;
  try {
    const id = resolveClipId(host.getProject(), {
      index: args.clipIndex as number | undefined,
      atSec: args.atSec as number | undefined,
      trackIndex: args.trackIndex as number | undefined,
    });
    if (id) return { ...args, clipId: id };
  } catch {
    // no open project / resolution failed — let the tool report it
  }
  return args;
}

/** Fields every clip tool accepts in place of clipId (see resolveRefs). */
const CLIP_REF_FIELDS = ["clipIndex", "atSec", "trackIndex"];

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * DLT Cafe: reject top-level fields a tool's schema does not list, instead of ignoring them and
 * reporting success. Tools whose schema lists no properties are left alone.
 */
export function unknownTopLevelFields(schema: unknown, args: Record<string, unknown>, toolName = ""): ToolResult | null {
  const props = Object.keys((schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {});
  if (!props.length) return null;
  const allowed = new Set(props);
  if (allowed.has("clipId")) for (const f of CLIP_REF_FIELDS) allowed.add(f);
  for (const f of EXTRA_ACCEPTED_FIELDS[toolName] ?? []) allowed.add(f);
  const extra = Object.keys(args).filter((k) => !allowed.has(k) && args[k] !== undefined);
  if (!extra.length) return null;
  const hints = extra
    .map((k) => {
      const best = props.map((p) => [p, editDistance(k, p)] as const).sort((x, y) => x[1] - y[1])[0];
      return best && best[1] <= Math.max(2, Math.floor(k.length / 3)) ? `${k} → ${best[0]}?` : null;
    })
    .filter(Boolean);
  const message = `Unknown field${extra.length > 1 ? "s" : ""}: ${extra.join(", ")}.${hints.length ? ` Did you mean ${hints.join(", ")}` : ""} Valid fields: ${props.join(", ")}.`;
  return { ok: false, summary: message, error: { code: "INVALID_PARAMS", message } };
}

export async function executeTool(
  name: string,
  args: Record<string, unknown> | undefined,
  host: EditingHost,
): Promise<ToolResult> {
  const tool = getTool(name);
  if (!tool) {
    return {
      ok: false,
      summary: `Unknown tool: ${name}`,
      error: { code: "UNKNOWN_TOOL", message: `No tool named '${name}'` },
    };
  }
  const unknown = unknownTopLevelFields(tool.inputSchema, args ?? {}, name);
  if (unknown) return unknown;
  const resolved = resolveRefs(args ?? {}, host);
  try {
    // DLT Cafe: writes return the new state (state-after-write.ts).
    const before = tool.readOnly ? null : snapshotIds(host);
    return withStateAfterWrite(tool, resolved, await tool.handler(resolved, host), host, before);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool execution failed";
    return { ok: false, summary: message, error: { code: "TOOL_ERROR", message } };
  }
}

export function isDestructive(name: string): boolean {
  return getTool(name)?.destructive ?? false;
}

export function isExpensive(name: string): boolean {
  return getTool(name)?.expensive ?? false;
}
