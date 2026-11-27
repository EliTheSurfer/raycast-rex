import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));
vi.mock("node:os", async (original) => ({ ...(await original<typeof import("node:os")>()), homedir: () => "/Users/user" }));

const worktrees = await import("../src/lib/worktrees");

beforeEach(() => worktrees.clearWorktreeCache());

describe("linked worktree detection", () => {
  it("recognizes the main checkout", () => {
    expect(
      worktrees.parseRevParse("/Users/user/src/app\n/Users/user/src/app/.git\n/Users/user/src/app/.git\n", "/Users/user/src/app"),
    ).toEqual({
      repo_name: "app",
      repo_root: "/Users/user/src/app",
      checkout_path: "/Users/user/src/app",
      is_linked_worktree: false,
    });
  });

  it("recognizes a linked worktree and names it after the main checkout", () => {
    expect(
      worktrees.parseRevParse(
        "/Users/user/.rex/worktrees/app/feat\n/Users/user/src/app/.git/worktrees/feat\n/Users/user/src/app/.git\n",
        "/Users/user/.rex/worktrees/app/feat",
      ),
    ).toEqual({
      repo_name: "app",
      repo_root: "/Users/user/src/app",
      checkout_path: "/Users/user/.rex/worktrees/app/feat",
      is_linked_worktree: true,
    });
  });

  it("resolves relative git directories against the directory", () => {
    const info = worktrees.parseRevParse("/Users/user/src/app\n.git\n.git\n", "/Users/user/src/app");
    expect(info?.is_linked_worktree).toBe(false);
    expect(info?.repo_root).toBe("/Users/user/src/app");
  });

  it("returns nothing outside a repository and caches per directory", async () => {
    const git = vi.fn(async () => {
      throw new Error("not a git repository");
    });
    await expect(worktrees.detectWorktree("/tmp", git)).resolves.toBeUndefined();
    await worktrees.detectWorktree("/tmp", git);
    expect(git).toHaveBeenCalledTimes(1);
    expect(git).toHaveBeenCalledWith(["-C", "/tmp", "rev-parse", "--show-toplevel", "--git-dir", "--git-common-dir"]);
  });
});

describe("default path template", () => {
  it("replaces {repo} and {branch}, turning / in the branch into -", () => {
    expect(worktrees.worktreePath("~/.rex/worktrees/{repo}/{branch}", "app", "feature/login")).toBe(
      "/Users/user/.rex/worktrees/app/feature-login",
    );
  });

  it("keeps absolute templates", () => {
    expect(worktrees.worktreePath("/srv/{repo}-{branch}", "api", "fix")).toBe("/srv/api-fix");
  });
});

describe("adding a worktree", () => {
  it("checks out an existing local branch", async () => {
    const git = vi.fn(async (_args: string[]) => "");
    await expect(
      worktrees.addWorktree({ repoRoot: "/r", branch: "main", path: "/w", base: "origin/main" }, git),
    ).resolves.toEqual({ created: false });
    expect(git.mock.calls[0][0]).toEqual(["-C", "/r", "show-ref", "--verify", "--quiet", "refs/heads/main"]);
    expect(git.mock.calls[1][0]).toEqual(["-C", "/r", "worktree", "add", "/w", "main"]);
  });

  it("creates a missing branch from the base ref, or HEAD when none is given", async () => {
    const git = vi.fn(async (args: string[]) => {
      if (args.includes("show-ref")) throw new Error("missing");
      return "";
    });
    await worktrees.addWorktree({ repoRoot: "/r", branch: "feat", path: "/w", base: "origin/main" }, git);
    expect(git.mock.calls[1][0]).toEqual(["-C", "/r", "worktree", "add", "-b", "feat", "/w", "origin/main"]);
    await worktrees.addWorktree({ repoRoot: "/r", branch: "feat", path: "/w", base: " " }, git);
    expect(git.mock.calls[3][0]).toEqual(["-C", "/r", "worktree", "add", "-b", "feat", "/w"]);
  });
});

describe("removing a worktree", () => {
  it("asks Git first and kills the session only after Git succeeds", async () => {
    const order: string[] = [];
    const git = vi.fn(async (args: string[]) => {
      order.push(args.join(" "));
      return "";
    });
    await worktrees.removeWorktree(
      { repoRoot: "/r", path: "/w", force: false, killSession: async () => void order.push("kill") },
      git,
    );
    expect(order).toEqual(["-C /r worktree remove /w", "kill"]);
  });

  it("passes --force and never kills the session when Git refuses", async () => {
    const kill = vi.fn(async () => undefined);
    const git = vi.fn(async (_args: string[]): Promise<string> => {
      throw new worktrees.GitError("contains modified or untracked files");
    });
    await expect(
      worktrees.removeWorktree({ repoRoot: "/r", path: "/w", force: true, killSession: kill }, git),
    ).rejects.toThrow("contains modified or untracked files");
    expect(git.mock.calls[0][0]).toEqual(["-C", "/r", "worktree", "remove", "--force", "/w"]);
    expect(kill).not.toHaveBeenCalled();
  });
});
