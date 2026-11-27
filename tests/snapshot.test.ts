import { describe, expect, it, vi } from "vitest";
import { fixture } from "./helpers/fixtures";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const {
  assertSupported,
  attachWorktrees,
  buildSnapshot,
  detectAgent,
  isDefaultWindowLabel,
  mapState,
  paneDisplayName,
  rollUpStatus,
} = await import("../src/lib/snapshot");
const { agentName } = await import("../src/lib/agents");
type RawSnapshot = import("../src/lib/snapshot").RawSnapshot;
type PaneInfo = import("../src/lib/types").PaneInfo;

const local = fixture<RawSnapshot>("snapshot-local.json");
const remote = fixture<RawSnapshot>("snapshot-remote-rev14.json");
const snapshot = buildSnapshot(local, "");

function pane(overrides: Partial<PaneInfo> = {}): PaneInfo {
  return {
    block_id: "block:1",
    window_id: "window:1",
    session_id: "session:1",
    label: "shell",
    focused: false,
    is_shell: false,
    ...overrides,
  };
}

describe("buildSnapshot from a recorded server", () => {
  it("keeps server order and counts tabs and panes", () => {
    expect(snapshot.sessions.map((session) => session.label)).toEqual(["raycast-rex", "agents-demo"]);
    expect(snapshot.sessions.map((session) => [session.tab_count, session.pane_count])).toEqual([
      [1, 2],
      [6, 8],
    ]);
    expect(snapshot.tabs).toHaveLength(7);
    expect(snapshot.panes).toHaveLength(10);
    expect(snapshot.version).toBe("0.1.0-preview.25");
    expect(snapshot.api_revision).toBe(24);
  });

  it("numbers tabs and drops the generated window labels", () => {
    const demo = snapshot.tabs.filter((tab) => tab.session_id === snapshot.sessions[1].session_id);
    expect(demo.map((tab) => [tab.number, tab.label])).toEqual([
      [1, ""],
      [2, "tab-renamed"],
      [3, "codex"],
      [4, "cursor-agent"],
      [5, "copilot"],
      [6, ""],
    ]);
  });

  it("marks the active window and its focused block as focused", () => {
    const focusedTabs = snapshot.tabs.filter((tab) => tab.focused);
    expect(focusedTabs).toHaveLength(2);
    for (const tab of focusedTabs) {
      const focusedPanes = snapshot.panes.filter((item) => item.window_id === tab.window_id && item.focused);
      expect(focusedPanes.length).toBeLessThanOrEqual(1);
    }
    expect(snapshot.sessions.every((session) => session.focused === false)).toBe(true);
  });

  it("detects Claude Code and Codex from their status records", () => {
    const claude = snapshot.agents.find((agent) => agent.kind === "claude");
    const codex = snapshot.agents.find((agent) => agent.kind === "codex");
    expect(claude).toMatchObject({ agent_status: "working", message: "Running tests" });
    expect(codex).toMatchObject({ agent_status: "idle", label: "codex-1" });
  });

  it("detects Cursor and Copilot by their foreground process with status unknown", () => {
    const byKind = Object.fromEntries(snapshot.agents.map((agent) => [agent.kind, agent.agent_status]));
    expect(byKind).toMatchObject({ cursor: "unknown", copilot: "unknown" });
    expect(snapshot.agents).toHaveLength(4);
  });

  it("treats plain shells as panes, not agents", () => {
    const shells = snapshot.panes.filter((item) => !snapshot.agents.some((agent) => agent.block_id === item.block_id));
    expect(shells).toHaveLength(6);
    expect(shells.every((item) => item.is_shell)).toBe(true);
  });

  it("reads the working directory from the OSC 7 URL, else from the foreground process", () => {
    const shell = snapshot.panes.find((item) => item.cwd === "/tmp");
    expect(shell).toBeDefined();
    const claude = snapshot.agents.find((agent) => agent.kind === "claude");
    expect(claude?.cwd).toBe("/Users/user/projects/raycast-rex");
  });

  it("rolls the session and tab status up from their agents", () => {
    const [own, demo] = snapshot.sessions;
    expect(own.agent_status).toBe("working");
    expect(demo.agent_status).toBe("unknown");
    const codexTab = snapshot.tabs.find((tab) => tab.label === "codex");
    expect(codexTab?.agent_status).toBe("idle");
    expect(snapshot.tabs.find((tab) => tab.label === "tab-renamed")?.agent_status).toBeUndefined();
  });

  it("reports the zoomed block of a tab", () => {
    const view = fixture<import("../src/lib/snapshot").RawView>("session-view-zoomed.json");
    const zoomed = buildSnapshot(
      { version: { api_revision: 24 }, sessions: [{ session_id: "session:z", label: "z", view, blocks: {} }] },
      "",
    );
    expect(zoomed.tabs[0].zoomed_block_id).toMatch(/^block:/);
    expect(zoomed.tabs[1].zoomed_block_id).toBeUndefined();
  });

  it("accepts a remote host on API revision 14", () => {
    expect(() => assertSupported(remote, "laptop")).not.toThrow();
    const built = buildSnapshot(remote, "laptop");
    expect(built.server).toBe("laptop");
    expect(built.sessions[0].label).toBe("remote-project");
    expect(built.agents.map((agent) => agent.kind)).toEqual(["claude"]);
  });

  it("refuses servers older than revision 14", () => {
    expect(() => assertSupported({ version: { api_revision: 13 } }, "old")).toThrow(
      expect.objectContaining({ code: "unsupported_version" }),
    );
  });

  it("accepts an empty records object as no records", () => {
    const built = buildSnapshot(
      {
        version: { api_revision: 24 },
        sessions: [
          {
            session_id: "session:e",
            label: "e",
            view: {
              active_window_id: "window:e",
              windows: [
                {
                  window_id: "window:e",
                  focused_block_id: "block:e",
                  layers: [
                    {
                      blocks: [
                        { block_id: "block:e", label: "shell", creator_name: "com.superlogical.terminal" },
                        { block_id: "block:fs", label: "files", creator_name: "com.superlogical.fs" },
                      ],
                    },
                  ],
                },
              ],
            },
            blocks: { "block:e": { program_status: { records: {} } } },
          },
        ],
      },
      "",
    );
    expect(built.panes).toHaveLength(1);
    expect(built.agents).toHaveLength(0);
  });
});

describe("agent detection", () => {
  it("maps known states one to one and anything else to unknown", () => {
    expect(["idle", "working", "done", "blocked", "error"].map(mapState)).toEqual([
      "idle",
      "working",
      "done",
      "blocked",
      "error",
    ]);
    expect(mapState("sleeping")).toBe("unknown");
    expect(mapState(undefined)).toBe("unknown");
  });

  it("keeps the blocked reason, progress, and child records as tasks", () => {
    const agent = detectAgent(pane({ foreground: { argv0: "claude", pid: 7 } }), {
      program_status: {
        records: [
          { app: "claude-code", effective_app: "claude-code", state: "blocked", kind: "permission", progress: 40, owner: { pid: 7 } },
          { id: "sub-1", effective_app: "claude-code", state: "working", title: "Explore", owner: { pid: 7 } },
        ],
      },
    });
    expect(agent).toMatchObject({
      kind: "claude",
      agent_status: "blocked",
      blocked_kind: "permission",
      progress: 40,
      tasks: [{ id: "sub-1", title: "Explore", state: "working" }],
    });
  });

  it("drops an unknown blocked kind and treats an unknown state on a detected agent as unknown", () => {
    const agent = detectAgent(pane({ foreground: { argv0: "codex", pid: 3 } }), {
      program_status: { records: [{ app: "codex", effective_app: "codex", state: "thinking", kind: "other" }] },
    });
    expect(agent).toMatchObject({ kind: "codex", agent_status: "unknown", blocked_kind: undefined });
  });

  it("ignores a stale record once the shell is back in the foreground", () => {
    const agent = detectAgent(pane({ foreground: { argv0: "-zsh", name: "zsh", pid: 10 }, is_shell: true }), {
      program_status: { records: [{ app: "claude-code", effective_app: "claude-code", state: "done", owner: { pid: 99 } }] },
    });
    expect(agent).toBeUndefined();
  });

  it("detects an agent by its executable when it reports nothing", () => {
    expect(detectAgent(pane({ foreground: { argv0: "/opt/homebrew/bin/gemini", name: "node" } }))?.kind).toBe("gemini");
    expect(detectAgent(pane({ foreground: { argv0: "-zsh", name: "zsh" } }))).toBeUndefined();
  });

  it("orders roll-up by priority", () => {
    expect(rollUpStatus(["idle", "working", "done"])).toBe("done");
    expect(rollUpStatus(["idle", "error", "blocked"])).toBe("blocked");
    expect(rollUpStatus(["idle", "unknown"])).toBe("unknown");
    expect(rollUpStatus(["idle", "error", "working"])).toBe("error");
    expect(rollUpStatus([])).toBeUndefined();
  });
});

describe("naming", () => {
  const base = { kind: "claude", label: "shell", cwd: "/Users/user/projects/app", title: undefined as string | undefined };

  it("prefers a custom block label", () => {
    expect(agentName({ ...base, label: "reviewer" }, "/Users/user")).toBe("reviewer");
  });

  it("uses the terminal title unless it is just the product name", () => {
    expect(agentName({ ...base, title: "Fix login flow" }, "/Users/user")).toBe("Fix login flow");
    expect(agentName({ ...base, title: "Claude Code" }, "/Users/user")).toBe("app");
    expect(agentName({ ...base, kind: "copilot", title: "GitHub Copilot" }, "/Users/user")).toBe("app");
  });

  it("falls back to the directory, then the agent title", () => {
    expect(agentName({ ...base, cwd: "/Users/user" }, "/Users/user")).toBe("Claude Code");
    expect(agentName({ ...base, cwd: undefined }, "/Users/user")).toBe("Claude Code");
  });

  it("names plain panes by label, then title, then Shell", () => {
    expect(paneDisplayName(pane({ label: "logs" }))).toBe("logs");
    expect(paneDisplayName(pane({ title: "user@host:~" }))).toBe("user@host:~");
    expect(paneDisplayName(pane())).toBe("Shell");
  });

  it("recognizes generated window labels", () => {
    expect(isDefaultWindowLabel("Window 56fda0cf")).toBe(true);
    expect(isDefaultWindowLabel("")).toBe(true);
    expect(isDefaultWindowLabel("claude")).toBe(false);
  });
});

describe("attachWorktrees", () => {
  it("detects each distinct directory once and attaches the result", async () => {
    const detect = vi.fn(async (directory: string) =>
      directory === "/Users/user/projects/raycast-rex"
        ? { repo_name: "raycast-rex", repo_root: directory, checkout_path: directory, is_linked_worktree: false }
        : undefined,
    );
    const result = await attachWorktrees(snapshot, detect);
    const directories = new Set(snapshot.sessions.map((session) => session.cwd));
    expect(detect).toHaveBeenCalledTimes(directories.size);
    expect(result.sessions[0].worktree?.repo_name).toBe("raycast-rex");
    expect(result.sessions[1].worktree).toBeUndefined();
  });
});
