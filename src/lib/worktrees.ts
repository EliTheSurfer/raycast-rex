import { execFile } from "node:child_process";
import { dirname, isAbsolute, resolve } from "node:path";
import { basename } from "./parsers";
import { expandHome } from "./rex";
import type { WorktreeInfo } from "./types";

export class GitError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "GitError";
  }
}

export type GitRunner = (args: string[], options?: { timeout?: number }) => Promise<string>;

export const runGit: GitRunner = (args, options = {}) =>
  new Promise((resolvePromise, reject) => {
    execFile(
      "git",
      args,
      { timeout: options.timeout ?? 15_000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr ?? "").trim() || error.message;
          return reject(new GitError(detail.split("\n")[0] || "Git failed", detail));
        }
        resolvePromise(String(stdout ?? ""));
      },
    );
  });

export function parseRevParse(output: string, directory: string): WorktreeInfo | undefined {
  const [topLevel, gitDir, commonDir] = output.split(/\r?\n/).map((line) => line.trim());
  if (!topLevel || !gitDir || !commonDir) return undefined;
  const absolute = (path: string) => (isAbsolute(path) ? path : resolve(directory, path));
  const git = absolute(gitDir);
  const common = absolute(commonDir);
  const repoRoot = basename(common) === ".git" ? dirname(common) : topLevel;
  return {
    repo_name: basename(repoRoot) ?? repoRoot,
    repo_root: repoRoot,
    checkout_path: topLevel,
    is_linked_worktree: git !== common,
  };
}

const cache = new Map<string, Promise<WorktreeInfo | undefined>>();

export function clearWorktreeCache(): void {
  cache.clear();
}

export function detectWorktree(directory: string, git: GitRunner = runGit): Promise<WorktreeInfo | undefined> {
  const cached = cache.get(directory);
  if (cached) return cached;
  const pending = git(["-C", directory, "rev-parse", "--show-toplevel", "--git-dir", "--git-common-dir"])
    .then((output) => parseRevParse(output, directory))
    .catch(() => undefined);
  cache.set(directory, pending);
  return pending;
}

export function worktreePath(template: string, repo: string, branch: string): string {
  const safeBranch = branch.trim().replaceAll("/", "-");
  return expandHome(template.replaceAll("{repo}", repo).replaceAll("{branch}", safeBranch));
}

export async function branchExists(repoRoot: string, branch: string, git: GitRunner = runGit): Promise<boolean> {
  try {
    await git(["-C", repoRoot, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

export function worktreeAddArgs(
  repoRoot: string,
  branch: string,
  path: string,
  base: string | undefined,
  exists: boolean,
): string[] {
  if (exists) return ["-C", repoRoot, "worktree", "add", path, branch];
  const args = ["-C", repoRoot, "worktree", "add", "-b", branch, path];
  if (base?.trim()) args.push(base.trim());
  return args;
}

export async function addWorktree(
  options: { repoRoot: string; branch: string; path: string; base?: string },
  git: GitRunner = runGit,
): Promise<{ created: boolean }> {
  const exists = await branchExists(options.repoRoot, options.branch, git);
  await git(worktreeAddArgs(options.repoRoot, options.branch, options.path, options.base, exists), {
    timeout: 120_000,
  });
  clearWorktreeCache();
  return { created: !exists };
}

export function worktreeRemoveArgs(repoRoot: string, path: string, force: boolean): string[] {
  return ["-C", repoRoot, "worktree", "remove", ...(force ? ["--force"] : []), path];
}

export async function removeWorktree(
  options: { repoRoot: string; path: string; force: boolean; killSession: () => Promise<void> },
  git: GitRunner = runGit,
): Promise<void> {
  await git(worktreeRemoveArgs(options.repoRoot, options.path, options.force), { timeout: 120_000 });
  clearWorktreeCache();
  await options.killSession();
}
