import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { devStatus, openBugReport } from "./dev";
import { handleAgentApi } from "./api";

let repo: string;
const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();

beforeEach(() => {
  repo = mkdtempSync(path.join(os.tmpdir(), "devchat-"));
  mkdirSync(path.join(repo, "packages", "agent"), { recursive: true });
  writeFileSync(path.join(repo, "packages", "agent", "x.ts"), "export {};\n");
  execFileSync("git", ["init", "-q", "-b", "dltcafe/main", repo]);
  git("-c", "user.email=t@t", "-c", "user.name=t", "add", ".");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");
  process.env.OPENREEL_DEV_REPO = repo;
  delete process.env.OPENREEL_DEV_CHAT;
});
afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  delete process.env.OPENREEL_DEV_REPO;
});

describe("Dev chat", () => {
  it("is only available where the source checkout exists", async () => {
    expect((await devStatus()).available).toBe(true);
    process.env.OPENREEL_DEV_REPO = path.join(repo, "nope");
    expect((await devStatus()).available).toBe(false);
    process.env.OPENREEL_DEV_REPO = repo;
    process.env.OPENREEL_DEV_CHAT = "0";
    expect((await devStatus()).available).toBe(false);
  });

  it("starts a report on a new fix/ branch with a committed note and local context", async () => {
    const r = await openBugReport({ title: "Image vanishes on play!", description: "Press play", rendererLog: "boom", mcpCalls: [{ name: "x" }], screenshot: Buffer.from("png").toString("base64"), route: "editor" });
    expect(r.branch).toMatch(/^fix\/\d{4}-\d{2}-\d{2}-image-vanishes-on-play$/);
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe(r.branch);
    const md = readFileSync(path.join(repo, r.file), "utf8");
    expect(md).toContain("# Image vanishes on play!");
    expect(md).toContain("**Status:** open");
    expect(readFileSync(path.join(repo, r.contextDir, "renderer.log"), "utf8")).toBe("boom");
    expect(existsSync(path.join(repo, r.contextDir, "screenshot.png"))).toBe(true);
    // Context is git-ignored; the note is not.
    const status = git("status", "--porcelain", "--untracked-files=all");
    expect(status).toContain(r.file);
    expect(status).not.toContain("context/");
  });

  it("stays on an existing fix/ branch for the next report", async () => {
    const a = await openBugReport({ title: "one" });
    const b = await openBugReport({ title: "two" });
    expect(b.branch).toBe(a.branch);
  });

  it("refuses to leave a dirty main branch", async () => {
    writeFileSync(path.join(repo, "packages", "agent", "x.ts"), "export const changed = 1;\n");
    await expect(openBugReport({ title: "x" })).rejects.toThrow(/uncommitted changes on dltcafe\/main/);
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("dltcafe/main");
  });

  it("will not run a dev session off a fix/ branch", async () => {
    const shim = { command: "node", args: [] };
    const reply = await handleAgentApi("POST", "runs", async () => JSON.stringify({ agent: "claude-code", dev: true, prompt: "hi" }), shim);
    expect(reply.status).toBe(400);
    expect(JSON.stringify(reply.json)).toMatch(/fix\/ branch/);
  });
});
