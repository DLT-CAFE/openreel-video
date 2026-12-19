// DLT Cafe: running the carousel-studio engines (Python + HyperFrames) as child
// processes. Short calls (build one slide, print a slide's HTML) are awaited; renders
// run as jobs the page polls. Commands are fixed argv lists, never a shell string.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { shellPath } from "./config";

export interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly onLine?: (line: string) => void;
  readonly onSpawn?: (child: ChildProcess) => void;
}

const MAX_OUT = 2_000_000;

export function run(cmd: string, args: readonly string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let child: ChildProcess;
    try {
      child = spawn(cmd, args as string[], {
        cwd: opts.cwd,
        env: { ...process.env, PATH: shellPath(), PYTHONUNBUFFERED: "1", ...opts.env },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: String(error) });
      return;
    }
    opts.onSpawn?.(child);
    const timer = opts.timeoutMs ? setTimeout(() => child.kill("SIGTERM"), opts.timeoutMs) : null;
    let partial = "";
    const feed = (chunk: string): void => {
      if (!opts.onLine) return;
      partial += chunk;
      const lines = partial.split(/\r?\n|\r/);
      partial = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) opts.onLine(l);
    };
    child.stdout?.on("data", (d: Buffer) => {
      const s = d.toString();
      if (stdout.length < MAX_OUT) stdout += s;
      feed(s);
    });
    child.stderr?.on("data", (d: Buffer) => {
      const s = d.toString();
      if (stderr.length < MAX_OUT) stderr += s;
      feed(s);
    });
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(error) });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (partial.trim()) opts.onLine?.(partial);
      resolve({ code, stdout, stderr });
    });
  });
}

export type JobStatus = "running" | "done" | "failed" | "stopped";

export interface Job {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly runDir?: string;
  readonly slideIds?: string[];
  status: JobStatus;
  log: string[];
  startedAt: number;
  endedAt?: number;
  result?: unknown;
  error?: string;
}

const jobs = new Map<string, Job>();
const children = new Map<string, ChildProcess>();
const MAX_JOBS = 40;

export interface JobContext {
  readonly job: Job;
  log(line: string): void;
  run(cmd: string, args: readonly string[], opts?: RunOptions): Promise<RunResult>;
}

/** Starts work in the background; returns the job at once. */
export function startJob(kind: string, label: string, meta: { runDir?: string; slideIds?: string[] }, work: (ctx: JobContext) => Promise<unknown>): Job {
  const job: Job = { id: randomUUID().slice(0, 8), kind, label, ...meta, status: "running", log: [], startedAt: Date.now() };
  jobs.set(job.id, job);
  if (jobs.size > MAX_JOBS) {
    for (const [id, j] of jobs) {
      if (j.status !== "running") {
        jobs.delete(id);
        if (jobs.size <= MAX_JOBS) break;
      }
    }
  }
  const log = (line: string): void => {
    job.log.push(line.slice(0, 500));
    if (job.log.length > 200) job.log.splice(0, job.log.length - 200);
  };
  const ctx: JobContext = {
    job,
    log,
    run: (cmd, args, opts = {}) =>
      run(cmd, args, {
        ...opts,
        onLine: (l) => {
          log(l);
          opts.onLine?.(l);
        },
        onSpawn: (c) => children.set(job.id, c),
      }),
  };
  void work(ctx)
    .then((result) => {
      if (job.status === "running") {
        job.status = "done";
        job.result = result;
      }
    })
    .catch((error: unknown) => {
      if (job.status === "running") {
        job.status = "failed";
        job.error = error instanceof Error ? error.message : String(error);
        log(`error: ${job.error}`);
      }
    })
    .finally(() => {
      job.endedAt = Date.now();
      children.delete(job.id);
    });
  return job;
}

export const getJob = (id: string): Job | undefined => jobs.get(id);
export const listJobs = (runDir?: string): Job[] => [...jobs.values()].filter((j) => !runDir || j.runDir === runDir).sort((a, b) => b.startedAt - a.startedAt);

export function stopJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job || job.status !== "running") return false;
  job.status = "stopped";
  job.endedAt = Date.now();
  children.get(id)?.kill("SIGTERM");
  return true;
}

/** Throws with the tail of stderr when a command failed. */
export function check(r: RunResult, what: string): RunResult {
  if (r.code !== 0) {
    const tail = (r.stderr || r.stdout).trim().split("\n").slice(-8).join("\n");
    throw new Error(`${what} failed (exit ${r.code})${tail ? `:\n${tail}` : ""}`);
  }
  return r;
}
