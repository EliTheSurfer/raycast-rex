import { hasCustomLabel, isShellProcess, kindFromProcess, normalizeAgentKind } from "./agents";
import { fileUrlToPath } from "./parsers";
import { RexError, runRex, parseJson } from "./rex";
import { isLocalServer, resolveServer } from "./server-selection";
import {
  STATUS_PRIORITY,
  type AgentInfo,
  type AgentStatus,
  type AgentTask,
  type BlockedKind,
  type ForegroundProcess,
  type PaneInfo,
  type RexSnapshot,
  type SessionInfo,
  type TabInfo,
  type WorktreeInfo,
} from "./types";

export const MIN_API_REVISION = 14;

export const TERMINAL_CREATOR = "com.superlogical.terminal";

export const SNAPSHOT_SCRIPT = `
local function call(m, a)
  local r, e = rex.call(m, a)
  if r == nil then return { error = tostring(e) } end
  return r
end
local out = { version = call("server.version"), sessions = {} }
local list = call("session.list")
for _, s in ipairs(list.sessions or {}) do
  rex.session.attach{ session_id = s.session_id }
  local view = call("session.view", { session_id = s.session_id })
  local blocks = {}
  for _, w in ipairs(view.windows or {}) do
    for _, l in ipairs(w.layers or {}) do
      for _, b in ipairs(l.blocks or {}) do
        if b.creator_name == "${TERMINAL_CREATOR}" then
          local function m(name)
            return call("block.method", { session_id = s.session_id, block_id = b.block_id, method = name })
          end
          blocks[b.block_id] = { program_status = m("program_status"), pwd = m("pwd"), title = m("title"), process = m("process") }
        end
      end
    end
  end
  out.sessions[#out.sessions + 1] = { session_id = s.session_id, label = s.label, view = view, blocks = blocks }
end
return out
`;

export interface RawRecord {
  id?: string;
  state?: string;
  kind?: string;
  progress?: number | null;
  app?: string;
  effective_app?: string;
  title?: string;
  msg?: string;
  updated_at?: string;
  owner?: { pid?: number; name?: string } | null;
}

export interface RawBlockData {
  program_status?: { records?: RawRecord[] | Record<string, never>; error?: string };
  pwd?: { pwd?: string; error?: string };
  title?: { title?: string; error?: string };
  process?: { foreground?: ForegroundProcess & { cwd?: string }; child?: ForegroundProcess; error?: string };
}

export interface RawBlock {
  block_id: string;
  label?: string;
  creator_name?: string;
  flavor?: string;
}

export interface RawLayer {
  kind?: string;
  blocks?: RawBlock[] | null;
}

export interface RawWindow {
  window_id: string;
  label?: string;
  focused_block_id?: string | null;
  zoomed_block_id?: string | null;
  tiled_zoomed_block_id?: string | null;
  layers?: RawLayer[] | null;
}

export interface RawView {
  session_id?: string;
  label?: string;
  active_window_id?: string | null;
  windows?: RawWindow[] | null;
  error?: string;
}

export interface RawSession {
  session_id: string;
  label: string;
  view: RawView;
  blocks: Record<string, RawBlockData> | unknown[];
}

export interface RawSnapshot {
  version?: { rex_version?: string; api_revision?: number; error?: string };
  sessions?: RawSession[];
}

const KNOWN_STATES = new Set<AgentStatus>(["idle", "working", "done", "blocked", "error"]);
const BLOCKED_KINDS = new Set<BlockedKind>(["permission", "question", "auth"]);

export function isDefaultWindowLabel(label?: string): boolean {
  return !label?.trim() || /^Window [0-9a-f]{8}$/i.test(label.trim());
}

export function mapState(state?: string): AgentStatus {
  return state && KNOWN_STATES.has(state as AgentStatus) ? (state as AgentStatus) : "unknown";
}

export function rollUpStatus(statuses: (AgentStatus | undefined)[]): AgentStatus | undefined {
  const present = new Set(statuses.filter(Boolean));
  return STATUS_PRIORITY.find((status) => present.has(status));
}

export function recordsOf(data?: RawBlockData): RawRecord[] {
  const records = data?.program_status?.records;
  return Array.isArray(records) ? records : [];
}

function liveRecords(records: RawRecord[], foreground?: ForegroundProcess): RawRecord[] {
  return records.filter((record) => {
    const owner = record.owner?.pid;
    if (!owner || !foreground?.pid) return true;
    return owner === foreground.pid || !isShellProcess(foreground);
  });
}

export function paneCwd(data?: RawBlockData): { cwd?: string; foreground_cwd?: string } {
  return {
    cwd: fileUrlToPath(data?.pwd?.pwd) ?? data?.process?.foreground?.cwd,
    foreground_cwd: data?.process?.foreground?.cwd,
  };
}

export function detectAgent(pane: PaneInfo, data?: RawBlockData): AgentInfo | undefined {
  const records = liveRecords(recordsOf(data), pane.foreground);
  const root = records.find((record) => !record.id) ?? records[0];
  const statusKind = normalizeAgentKind(root?.effective_app ?? root?.app);
  if (root && statusKind) {
    const tasks: AgentTask[] = records
      .filter((record) => record !== root && record.id)
      .map((record) => ({
        id: record.id as string,
        title: record.title,
        state: mapState(record.state),
        message: record.msg,
      }));
    const blockedKind =
      root.kind && BLOCKED_KINDS.has(root.kind as BlockedKind) ? (root.kind as BlockedKind) : undefined;
    const status = mapState(root.state);
    return {
      ...pane,
      kind: statusKind,
      agent_status: status,
      blocked_kind: status === "blocked" ? blockedKind : undefined,
      message: root.msg,
      status_title: root.title,
      progress: typeof root.progress === "number" ? root.progress : undefined,
      tasks,
      updated_at: root.updated_at,
    };
  }
  const processKind = kindFromProcess(pane.foreground);
  if (processKind) return { ...pane, kind: processKind, agent_status: "unknown", tasks: [] };
  return undefined;
}

export function buildSnapshot(raw: RawSnapshot, server: string): RexSnapshot {
  const sessions: SessionInfo[] = [];
  const tabs: TabInfo[] = [];
  const panes: PaneInfo[] = [];
  const agents: AgentInfo[] = [];

  (raw.sessions ?? []).forEach((session, sessionIndex) => {
    const view = session.view ?? {};
    const blockData = Array.isArray(session.blocks) ? {} : (session.blocks ?? {});
    const windows = view.windows ?? [];
    const sessionPanes: PaneInfo[] = [];
    const sessionAgents: AgentInfo[] = [];

    windows.forEach((window, windowIndex) => {
      const tabFocused = window.window_id === view.active_window_id;
      const windowPanes: PaneInfo[] = [];
      const windowAgents: AgentInfo[] = [];
      for (const layer of window.layers ?? []) {
        for (const block of layer.blocks ?? []) {
          if (block.creator_name !== TERMINAL_CREATOR) continue;
          const data = blockData[block.block_id];
          const foreground = data?.process?.foreground;
          const pane: PaneInfo = {
            block_id: block.block_id,
            window_id: window.window_id,
            session_id: session.session_id,
            label: block.label ?? "",
            focused: tabFocused && window.focused_block_id === block.block_id,
            ...paneCwd(data),
            title: data?.title?.title || undefined,
            foreground: foreground
              ? {
                  name: foreground.name,
                  argv0: foreground.argv0,
                  invoked_path: foreground.invoked_path,
                  script: foreground.script,
                  pid: foreground.pid,
                }
              : undefined,
            is_shell: isShellProcess(foreground),
          };
          windowPanes.push(pane);
          const agent = detectAgent(pane, data);
          if (agent) windowAgents.push(agent);
        }
      }
      tabs.push({
        window_id: window.window_id,
        session_id: session.session_id,
        label: isDefaultWindowLabel(window.label) ? "" : (window.label ?? "").trim(),
        number: windowIndex + 1,
        focused: tabFocused,
        pane_count: windowPanes.length,
        agent_status: rollUpStatus(windowAgents.map((agent) => agent.agent_status)),
        zoomed_block_id: window.zoomed_block_id ?? window.tiled_zoomed_block_id ?? undefined,
      });
      sessionPanes.push(...windowPanes);
      sessionAgents.push(...windowAgents);
    });

    const anchor = sessionPanes.find((pane) => pane.focused) ?? sessionPanes[0];
    sessions.push({
      session_id: session.session_id,
      label: session.label || view.label || session.session_id,
      number: sessionIndex + 1,
      focused: false,
      active_window_id: view.active_window_id ?? undefined,
      tab_count: windows.length,
      pane_count: sessionPanes.length,
      cwd: anchor?.foreground_cwd ?? anchor?.cwd,
      agent_status: rollUpStatus(sessionAgents.map((agent) => agent.agent_status)),
    });
    panes.push(...sessionPanes);
    agents.push(...sessionAgents);
  });

  return {
    server,
    version: raw.version?.rex_version ?? "unknown",
    api_revision: raw.version?.api_revision ?? 0,
    sessions,
    tabs,
    panes,
    agents,
  };
}

export function assertSupported(raw: RawSnapshot, server: string): void {
  const revision = raw.version?.api_revision;
  if (typeof revision === "number" && revision < MIN_API_REVISION) {
    throw new RexError(
      "This Rex server is too old",
      "unsupported_version",
      `It speaks API revision ${revision}; the extension needs ${MIN_API_REVISION} or newer. Update Rex on that machine.`,
      server,
    );
  }
}

export type WorktreeDetector = (directory: string) => Promise<WorktreeInfo | undefined>;

export async function attachWorktrees(snapshot: RexSnapshot, detect: WorktreeDetector): Promise<RexSnapshot> {
  const directories = [...new Set(snapshot.sessions.map((session) => session.cwd).filter(Boolean) as string[])];
  const results = new Map<string, WorktreeInfo | undefined>();
  await Promise.all(
    directories.map(async (directory) => {
      results.set(directory, await detect(directory).catch(() => undefined));
    }),
  );
  return {
    ...snapshot,
    sessions: snapshot.sessions.map((session) =>
      session.cwd && results.get(session.cwd) ? { ...session, worktree: results.get(session.cwd) } : session,
    ),
  };
}

export async function fetchRawSnapshot(server: string, signal?: AbortSignal): Promise<RawSnapshot> {
  const output = await runRex(["do", "-", "--json"], { server, signal, input: SNAPSHOT_SCRIPT });
  return parseJson<RawSnapshot>(output, server);
}

export async function getSnapshot(
  options: { server?: string; signal?: AbortSignal; detectWorktree?: WorktreeDetector } = {},
): Promise<RexSnapshot> {
  const server = await resolveServer(options.server);
  const raw = await fetchRawSnapshot(server, options.signal);
  assertSupported(raw, server);
  const snapshot = buildSnapshot(raw, server);
  if (!isLocalServer(server) || !options.detectWorktree) return snapshot;
  return attachWorktrees(snapshot, options.detectWorktree);
}

export function paneDisplayName(pane: PaneInfo): string {
  if (hasCustomLabel(pane.label)) return pane.label.trim();
  return pane.title || "Shell";
}
