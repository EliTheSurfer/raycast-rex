import { getPreferenceValues } from "@raycast/api";

export type RexPreferences = Preferences;

export function getRexPreferences(): RexPreferences {
  return getPreferenceValues<RexPreferences>();
}

export function getRefreshIntervalMs(): number {
  const value = Number(getRexPreferences().refreshInterval || "5");
  return Math.max(2, Number.isFinite(value) ? value : 5) * 1_000;
}

export function getOutputLines(): number {
  const value = Number(getRexPreferences().outputLines || "150");
  return Math.min(2_000, Math.max(20, Number.isFinite(value) ? value : 150));
}

export function opensRexAfterFocus(): boolean {
  return getRexPreferences().focusBehavior !== "none";
}

export const DEFAULT_WORKTREE_DIRECTORY = "~/.rex/worktrees/{repo}/{branch}";

export function getWorktreeDirectoryTemplate(): string {
  return getRexPreferences().worktreeDirectory?.trim() || DEFAULT_WORKTREE_DIRECTORY;
}
