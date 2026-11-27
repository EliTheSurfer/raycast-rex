import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("../helpers/raycast-api"));

const { preferences } = await import("../helpers/raycast-api");
preferences.focusBehavior = "none";

const { getSnapshot } = await import("../../src/lib/snapshot");
const { detectWorktree, addWorktree, removeWorktree, clearWorktreeCache } = await import("../../src/lib/worktrees");
const ops = await import("../../src/lib/operations");
const { blockProbe, reportsAs, startAgent, waitForAgent } = await import("../../src/lib/agent-launch");
const { runRexJson } = await import("../../src/lib/rex");

const created: string[] = [];
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "rex-raycast-it-")));
const label = (name: string) => `zz-it-${name}-${process.pid}`;

async function sessionIds(): Promise<string[]> {
  const result = await runRexJson<{ sessions?: { session_id: string }[] }>(["ls", "--json"]);
  return (result.sessions ?? []).map((session) => session.session_id);
}

async function killOwn(sessionId: string) {
  if (!created.includes(sessionId)) throw new Error(`refusing to kill ${sessionId}`);
  if ((await sessionIds()).includes(sessionId)) await ops.closeResource("session", sessionId, sessionId);
}

afterAll(async () => {
  const listed = await runRexJson<{ sessions?: { session_id: string; label: string }[] }>(["ls", "--json"]);
  for (const session of listed.sessions ?? []) {
    if (session.label.startsWith("zz-it-") && session.label.endsWith(`-${process.pid}`)) created.push(session.session_id);
  }
  for (const sessionId of new Set(created)) await killOwn(sessionId).catch(() => undefined);
  rmSync(scratch, { recursive: true, force: true });
});

describe("live server", () => {
  it("builds a snapshot through the extension's own code", async () => {
    const session = await ops.createSession({ label: label("snapshot"), cwd: scratch });
    created.push(session.session_id);
    const snapshot = await getSnapshot({ server: "", detectWorktree });
    const mine = snapshot.sessions.find((item) => item.session_id === session.session_id);
    expect(mine).toMatchObject({ label: label("snapshot"), tab_count: 1, pane_count: 1 });
    expect(snapshot.panes.find((pane) => pane.session_id === session.session_id)?.is_shell).toBe(true);
    await killOwn(session.session_id);
    expect(await sessionIds()).not.toContain(session.session_id);
  });

  it("round-trips a Git worktree: create, detect, remove, force remove", async () => {
    const repo = join(scratch, "repo");
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    git("-c", "user.email=it@example.com", "-c", "user.name=it", "commit", "-q", "--allow-empty", "-m", "init");
    clearWorktreeCache();

    const checkout = join(scratch, "worktrees", "repo", "feature-it");
    const add = await addWorktree({ repoRoot: repo, branch: "feature/it", path: checkout });
    expect(add.created).toBe(true);
    const session = await ops.createSession({ label: label("worktree"), cwd: checkout });
    created.push(session.session_id);

    let worktree;
    for (let attempt = 0; attempt < 40 && !worktree; attempt++) {
      const snapshot = await getSnapshot({ server: "", detectWorktree });
      worktree = snapshot.sessions.find((item) => item.session_id === session.session_id)?.worktree;
      if (!worktree) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(worktree).toMatchObject({ repo_name: "repo", repo_root: repo, checkout_path: checkout, is_linked_worktree: true });

    writeFileSync(join(checkout, "dirty.txt"), "uncommitted");
    await expect(
      removeWorktree({ repoRoot: repo, path: checkout, force: false, killSession: () => killOwn(session.session_id) }),
    ).rejects.toThrow();
    expect(await sessionIds()).toContain(session.session_id);
    expect(existsSync(checkout)).toBe(true);

    await removeWorktree({ repoRoot: repo, path: checkout, force: true, killSession: () => killOwn(session.session_id) });
    expect(existsSync(checkout)).toBe(false);
    expect(await sessionIds()).not.toContain(session.session_id);
    expect(git("branch", "--list", "feature/it").trim()).toContain("feature/it");

    const again = await addWorktree({ repoRoot: repo, branch: "feature/it", path: checkout });
    expect(again.created).toBe(false);
    await removeWorktree({ repoRoot: repo, path: checkout, force: false, killSession: async () => undefined });
  });

  it.runIf(process.env.REX_INTEGRATION_AGENT)(
    "starts Codex in a new session, prompts it once it is ready, and focuses it",
    async () => {
      const snapshot = await getSnapshot({ server: "" });
      const started = await startAgent({
        destination: "new-session",
        snapshot,
        explicitCwd: true,
        request: { kind: "codex", name: label("codex"), cwd: scratch, arguments: [], environment: ["REX_IT=1"] },
      });
      created.push(started.sessionId);
      const probe = blockProbe(started.sessionId, started.blockId);
      for (let attempt = 0; attempt < 60; attempt++) {
        if (reportsAs("codex", await probe.status().catch(() => undefined))) break;
        const screen = await probe.screen().catch(() => "");
        if (/Update available|Do you trust/.test(screen)) await ops.sendKeys(started.sessionId, started.blockId, ["escape"]);
        await probe.sleep(500);
      }
      await expect(waitForAgent("codex", probe)).resolves.toBe("status");
      await ops.sendPrompt(started.sessionId, started.blockId, "Reply with exactly the word PONG and nothing else.");

      const after = await getSnapshot({ server: "" });
      const agent = after.agents.find((item) => item.block_id === started.blockId);
      expect(agent).toMatchObject({ kind: "codex", label: label("codex") });
      await expect(ops.focusResource(started.sessionId, started.blockId)).resolves.toBe(false);
      const focused = await getSnapshot({ server: "" });
      expect(focused.panes.find((pane) => pane.block_id === started.blockId)?.focused).toBe(true);

      let screen = "";
      for (let attempt = 0; attempt < 120 && !/^\s*•?\s*PONG\s*$/m.test(screen); attempt++) {
        await probe.sleep(500);
        screen = await probe.screen();
      }
      expect(screen).toContain("Reply with exactly the word PONG");
      expect(screen).toMatch(/^\s*•?\s*PONG\s*$/m);
      await killOwn(started.sessionId);
    },
  );
  it.runIf(process.env.REX_INTEGRATION_HOST)("reads a remote host selected by label", async () => {
    const host = process.env.REX_INTEGRATION_HOST as string;
    const { storage } = await import("../helpers/raycast-api");
    storage.set("selectedServer", host);
    const snapshot = await getSnapshot({ detectWorktree });
    storage.delete("selectedServer");
    expect(snapshot.server).toBe(host);
    expect(snapshot.api_revision).toBeGreaterThanOrEqual(14);
    expect(snapshot.sessions.length).toBeGreaterThan(0);
    expect(snapshot.sessions.every((session) => session.worktree === undefined)).toBe(true);
  });
});
