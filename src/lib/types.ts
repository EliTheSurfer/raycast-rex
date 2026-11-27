export type AgentStatus = "working" | "blocked" | "error" | "done" | "idle" | "unknown";

export type BlockedKind = "permission" | "question" | "auth";

export const STATUS_PRIORITY: AgentStatus[] = ["blocked", "error", "done", "working", "unknown", "idle"];

export const ATTENTION_STATUSES: AgentStatus[] = ["blocked", "error", "done"];

export interface WorktreeInfo {
  repo_name: string;
  repo_root: string;
  checkout_path: string;
  is_linked_worktree: boolean;
}

export interface SessionInfo {
  session_id: string;
  label: string;
  number: number;
  focused: boolean;
  active_window_id?: string;
  tab_count: number;
  pane_count: number;
  cwd?: string;
  agent_status?: AgentStatus;
  worktree?: WorktreeInfo;
}

export interface TabInfo {
  window_id: string;
  session_id: string;
  label: string;
  number: number;
  focused: boolean;
  pane_count: number;
  agent_status?: AgentStatus;
  zoomed_block_id?: string;
}

export interface ForegroundProcess {
  name?: string;
  argv0?: string;
  invoked_path?: string;
  script?: string;
  pid?: number;
}

export interface PaneInfo {
  block_id: string;
  window_id: string;
  session_id: string;
  label: string;
  focused: boolean;
  cwd?: string;
  foreground_cwd?: string;
  title?: string;
  foreground?: ForegroundProcess;
  is_shell: boolean;
}

export interface AgentTask {
  id: string;
  title?: string;
  state: AgentStatus;
  message?: string;
}

export interface AgentInfo extends PaneInfo {
  kind: string;
  agent_status: AgentStatus;
  blocked_kind?: BlockedKind;
  message?: string;
  status_title?: string;
  progress?: number;
  tasks: AgentTask[];
  updated_at?: string;
}

export interface RexSnapshot {
  server: string;
  version: string;
  api_revision: number;
  focused_session_id?: string;
  sessions: SessionInfo[];
  tabs: TabInfo[];
  panes: PaneInfo[];
  agents: AgentInfo[];
}

export interface PromptHistoryItem {
  id: string;
  text: string;
  target: string;
  agent: string;
  kind?: string;
  createdAt: string;
}

export const AGENT_KINDS = [
  "claude",
  "antigravity",
  "codex",
  "gemini",
  "cursor",
  "pi",
  "opencode",
  "copilot",
  "devin",
  "droid",
  "kimi",
  "amp",
  "grok",
  "hermes",
  "kilo",
  "kiro",
  "cline",
  "omp",
  "mastracode",
  "qodercli",
  "maki",
  "agy",
] as const;

export type AgentKind = (typeof AGENT_KINDS)[number];
