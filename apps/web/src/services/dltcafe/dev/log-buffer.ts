// DLT Cafe: the renderer's last console lines and errors, kept for Dev chat bug reports.
const MAX_LINES = 400;
const lines: string[] = [];
let installed = false;

function fmt(a: unknown): string {
  if (typeof a === "string") return a;
  if (a instanceof Error) return `${a.message}\n${a.stack ?? ""}`;
  try {
    return JSON.stringify(a)?.slice(0, 2000) ?? String(a);
  } catch {
    return String(a);
  }
}

function push(level: string, args: unknown[]): void {
  lines.push(`${new Date().toISOString()} [${level}] ${args.map(fmt).join(" ")}`);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
}

export function installRendererLogCapture(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      push(level, args);
      orig(...args);
    };
  }
  window.addEventListener("error", (e) => push("uncaught", [e.error ?? e.message]));
  window.addEventListener("unhandledrejection", (e) => push("unhandled", [e.reason]));
}

export function recentRendererLog(n = 200): string {
  return lines.slice(-n).join("\n");
}
