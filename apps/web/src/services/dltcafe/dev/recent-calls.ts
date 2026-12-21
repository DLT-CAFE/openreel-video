// DLT Cafe: the last tool calls (MCP and in-app chat), kept in memory for Dev chat bug reports.
import type { ToolResult } from "@openreel/agent";

export interface RecordedCall {
  readonly at: string;
  readonly source: "mcp" | "chat";
  readonly name: string;
  readonly args: unknown;
  readonly ok: boolean;
  readonly summary: string;
  readonly error?: string;
}

const MAX = 40;
const calls: RecordedCall[] = [];

/** Long strings (data URLs, scripts) are cut so a report stays readable. */
function trim(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return v.length > 400 ? `${v.slice(0, 400)}… (${v.length} chars)` : v;
  if (Array.isArray(v)) return depth > 4 ? `[${v.length} items]` : v.slice(0, 30).map((x) => trim(x, depth + 1));
  if (v && typeof v === "object") {
    if (depth > 4) return "{…}";
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 40).map(([k, x]) => [k, trim(x, depth + 1)]));
  }
  return v;
}

export function recordToolCall(source: RecordedCall["source"], name: string, args: unknown, result: ToolResult | undefined): void {
  calls.push({
    at: new Date().toISOString(),
    source,
    name,
    args: trim(args),
    ok: Boolean(result?.ok),
    summary: String(result?.summary ?? "").slice(0, 500),
    ...(result?.error?.message ? { error: result.error.message.slice(0, 500) } : {}),
  });
  if (calls.length > MAX) calls.splice(0, calls.length - MAX);
}

export function recentToolCalls(n = 20): RecordedCall[] {
  return calls.slice(-n);
}
