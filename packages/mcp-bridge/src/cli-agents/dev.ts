// DLT Cafe: Dev chat. Claude Code working on Cafe Content's own source, started from inside the app
// so a bug can be reported and fixed the moment it shows up.
//
// It is only available where the OpenReel checkout exists on this Mac (OPENREEL_DEV_REPO, default
// ~/DLT-Cafe/01-group/04-engineering/repos/openreel), so other people's installs never offer it;
// OPENREEL_DEV_CHAT=0 turns it off. Work happens on a fix/ branch, never on the main branch.
// Claude Code is told not to push, not to touch the installed app and to treat projects and media as
// read-only; pushing and edits under /Applications are also blocked outright with --disallowedTools,
// and every edit or command still goes through the chat's Approve / Deny.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEV_DEFAULT_REPO = path.join(os.homedir(), "DLT-Cafe", "01-group", "04-engineering", "repos", "openreel");
const PROTECTED_BRANCHES = ["dltcafe/main", "main", "master"];

export function devRepo(): string {
  return process.env.OPENREEL_DEV_REPO?.trim() || DEV_DEFAULT_REPO;
}

function git(repo: string, args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile("git", ["-C", repo, ...args], { timeout: 15000 }, (e, out, err) => {
      const code = e ? (typeof (e as { code?: unknown }).code === "number" ? ((e as { code: number }).code) : 1) : 0;
      resolve({ code, out: String(out).trim(), err: String(err).trim() });
    });
  });
}

export interface DevStatus {
  readonly available: boolean;
  readonly reason?: string;
  readonly repo?: string;
  readonly branch?: string;
  readonly commit?: string;
  readonly dirty?: boolean;
}

export async function devStatus(): Promise<DevStatus> {
  if (process.env.OPENREEL_DEV_CHAT === "0") return { available: false, reason: "Dev chat is turned off (OPENREEL_DEV_CHAT=0)." };
  const repo = devRepo();
  if (!existsSync(path.join(repo, ".git")) || !existsSync(path.join(repo, "packages", "agent"))) {
    return { available: false, reason: `No Cafe Content checkout at ${repo}.` };
  }
  const [branch, commit, status] = await Promise.all([
    git(repo, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(repo, ["rev-parse", "--short", "HEAD"]),
    git(repo, ["status", "--porcelain"]),
  ]);
  if (branch.code !== 0) return { available: false, reason: `git can't read ${repo}: ${branch.err}` };
  return { available: true, repo, branch: branch.out, commit: commit.out, dirty: status.out.length > 0 };
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "bug";

export interface BugReportInput {
  readonly title: string;
  readonly description?: string;
  /** A chat message or tool result the report was started from. */
  readonly quoted?: string;
  readonly route?: string;
  readonly selection?: unknown;
  readonly rendererLog?: string;
  readonly mainLog?: string;
  readonly mcpCalls?: unknown;
  /** PNG, base64 (no data: prefix). */
  readonly screenshot?: string;
  readonly appVersion?: string;
  readonly appCommit?: string;
}

export interface BugReport {
  readonly bugId: string;
  readonly branch: string;
  readonly repo: string;
  /** Repo-relative path of the bug's markdown file (committed with the fix). */
  readonly file: string;
  /** Repo-relative folder with logs, MCP calls and the screenshot (git-ignored: may hold user content). */
  readonly contextDir: string;
}

/** Make sure work happens on a fix/ branch; create one from HEAD when on a protected or other branch. */
async function ensureFixBranch(repo: string, name: string): Promise<string> {
  const cur = (await git(repo, ["rev-parse", "--abbrev-ref", "HEAD"])).out;
  if (cur.startsWith("fix/")) return cur;
  const dirty = (await git(repo, ["status", "--porcelain"])).out;
  if (dirty) {
    throw new Error(`The repo has uncommitted changes on ${cur}. Commit or stash them first, so the fix starts on a clean fix/ branch.`);
  }
  let branch = `fix/${name}`;
  for (let i = 2; (await git(repo, ["rev-parse", "--verify", "--quiet", branch])).code === 0; i++) branch = `fix/${name}-${i}`;
  const r = await git(repo, ["switch", "-c", branch]);
  if (r.code !== 0) throw new Error(`Couldn't create ${branch}: ${r.err}`);
  return branch;
}

const MAX_LOG = 200_000;
const clip = (s: string | undefined) => (s && s.length > MAX_LOG ? s.slice(-MAX_LOG) : s ?? "");

export async function openBugReport(input: BugReportInput): Promise<BugReport> {
  const st = await devStatus();
  if (!st.available || !st.repo) throw new Error(st.reason ?? "Dev chat isn't available here");
  const repo = st.repo;
  const title = (input.title || "Bug").replace(/\s+/g, " ").trim().slice(0, 120);
  const date = new Date();
  const stamp = date.toISOString().slice(0, 10);
  const bugId = `${stamp}-${slug(title)}-${Math.random().toString(36).slice(2, 6)}`;
  const branch = await ensureFixBranch(repo, `${stamp}-${slug(title)}`);
  if (PROTECTED_BRANCHES.includes(branch)) throw new Error(`Refusing to work on ${branch}`);

  const bugsDir = path.join(repo, "docs", "bugs");
  const ctxRel = path.join("docs", "bugs", "context", bugId);
  const ctxDir = path.join(repo, ctxRel);
  mkdirSync(ctxDir, { recursive: true });
  const ignore = path.join(bugsDir, ".gitignore");
  if (!existsSync(ignore) || !readFileSync(ignore, "utf8").includes("context/")) {
    writeFileSync(ignore, "# Logs, MCP calls and screenshots can hold project content: kept local.\ncontext/\n");
  }
  writeFileSync(path.join(ctxDir, "renderer.log"), clip(input.rendererLog));
  if (input.mainLog) writeFileSync(path.join(ctxDir, "main.log"), clip(input.mainLog));
  writeFileSync(path.join(ctxDir, "mcp-calls.json"), JSON.stringify(input.mcpCalls ?? [], null, 2));
  writeFileSync(path.join(ctxDir, "context.json"), JSON.stringify({ route: input.route, selection: input.selection, appVersion: input.appVersion, appCommit: input.appCommit, repoCommit: st.commit, branch }, null, 2));
  if (input.screenshot) {
    const png = Buffer.from(input.screenshot, "base64");
    if (png.length > 0 && png.length < 30_000_000) writeFileSync(path.join(ctxDir, "screenshot.png"), png);
  }

  const fileRel = path.join("docs", "bugs", `${bugId}.md`);
  const md = [
    `# ${title}`,
    "",
    `- **Status:** open`,
    `- **Reported:** ${date.toISOString()}`,
    `- **Branch:** \`${branch}\``,
    `- **App:** ${input.appVersion ?? "?"} (${input.appCommit ?? "unknown commit"}); repo at ${st.commit}`,
    `- **Screen:** ${input.route ?? "?"}`,
    `- **Fix commit:** (none yet)`,
    "",
    "## What happened",
    "",
    input.description?.trim() || "(see the Dev chat)",
    ...(input.quoted ? ["", "## Reported from", "", ...input.quoted.split("\n").map((l) => `> ${l}`)] : []),
    "",
    "## Context",
    "",
    `Local only (git-ignored): \`${ctxRel}/\` — renderer.log, main.log, mcp-calls.json, context.json, screenshot.png.`,
    "",
  ].join("\n");
  writeFileSync(path.join(repo, fileRel), md);
  return { bugId, branch, repo, file: fileRel, contextDir: ctxRel };
}

/** Rules for Claude Code in Dev chat (appended to its system prompt). */
export const DEV_SYSTEM_NOTE = [
  "You are Dev chat inside Cafe Content (DLT Cafe's fork of OpenReel), working in the app's own source repo with its developer, Det.",
  "Each request starts from a bug report file in docs/bugs/ and a context folder with renderer.log, main.log, mcp-calls.json, context.json and screenshot.png (read the screenshot image).",
  "Flow: reproduce or locate the bug; explain the cause briefly; propose the fix as a diff; run the relevant tests (vitest in the package, tsc --noEmit using apps/cloud/node_modules/.bin/tsc); then ask before committing.",
  "After a fix: update the bug file's Status, Fix commit and a short 'Fix' section. Rebuild the dev build if useful (apps/desktop: pnpm run build && npx electron-builder --dir --arm64 -c.mac.identity=null) and ask Det to confirm the fix works.",
  "Rules: stay on the current fix/ branch and never switch to dltcafe/main; never push; never modify /Applications/Cafe Content.app or anything else under /Applications; treat Cafe Content projects, media and ~/DLT-Cafe content outside this repo as read-only unless Det says otherwise;",
  "keep DLT Cafe code in its own modules (dltcafe folders, registry-dltcafe-*.ts) so upstream merges stay clean; never read, copy or store CLI or API credentials.",
  "Keep replies short and plain.",
].join(" ");

/** Hard blocks for Claude Code in Dev chat, on top of the per-action approval. */
export const DEV_DISALLOWED_TOOLS = ["Bash(git push:*)", "Bash(git push)", "Edit(//Applications/**)", "Write(//Applications/**)"];
