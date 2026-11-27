import { describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const agents = await import("../src/lib/agents");
const { AGENT_KINDS } = await import("../src/lib/types");

const request = {
  kind: "codex" as const,
  name: "codex-2",
  cwd: "/Users/user/src/app",
  arguments: ["--model", "o4 mini"],
  environment: ["ROLE=review"],
};

describe("kind normalization", () => {
  it("accepts every kind, case and separators", () => {
    for (const kind of AGENT_KINDS) expect(agents.normalizeAgentKind(kind)).toBe(kind);
    expect(agents.normalizeAgentKind(" Codex ")).toBe("codex");
  });

  it("maps aliases, including Rex's status app names", () => {
    expect(agents.normalizeAgentKind("claude-code")).toBe("claude");
    expect(agents.normalizeAgentKind("Claude Code")).toBe("claude");
    expect(agents.normalizeAgentKind("cursor-agent")).toBe("cursor");
    expect(agents.normalizeAgentKind("github-copilot")).toBe("copilot");
    expect(agents.normalizeAgentKind("kilocode")).toBe("kilo");
    expect(agents.normalizeAgentKind("qoder")).toBe("qodercli");
    expect(agents.normalizeAgentKind("vim")).toBeUndefined();
    expect(agents.normalizeAgentKind(undefined)).toBeUndefined();
  });

  it("titles known and unknown kinds", () => {
    expect(agents.agentTitle("claude-code")).toBe("Claude Code");
    expect(agents.agentTitle("my_tool")).toBe("My Tool");
    expect(agents.agentTitle("")).toBe("Agent");
  });

  it("has a launch entry with a title and command for all 22 kinds", () => {
    expect(AGENT_KINDS).toHaveLength(22);
    for (const kind of AGENT_KINDS) {
      expect(agents.AGENT_LAUNCH[kind].title).toBeTruthy();
      expect(agents.AGENT_LAUNCH[kind].command).toBeTruthy();
    }
  });
});

describe("process detection", () => {
  it("reads the basename of argv0, invoked_path, script and name", () => {
    expect(agents.kindFromProcess({ argv0: "claude", name: "2.1.332" })).toBe("claude");
    expect(agents.kindFromProcess({ argv0: "/opt/x/vendor/bin/codex", name: "codex" })).toBe("codex");
    expect(agents.kindFromProcess({ argv0: "/Users/user/.local/bin/cursor-agent", name: "node" })).toBe("cursor");
    expect(agents.kindFromProcess({ name: "node", script: "/usr/lib/node_modules/opencode/bin/opencode" })).toBe(
      "opencode",
    );
    expect(agents.kindFromProcess({ argv0: "-zsh", name: "zsh" })).toBeUndefined();
  });

  it("recognizes shells, including login shells and wrapped shells", () => {
    expect(agents.isShellProcess({ argv0: "-zsh", name: "zsh" })).toBe(true);
    expect(agents.isShellProcess({ argv0: "/bin/zsh", name: "zsh" })).toBe(true);
    expect(agents.isShellProcess({ argv0: "fish" })).toBe(true);
    expect(agents.isShellProcess({ argv0: "vim", name: "vim" })).toBe(false);
    expect(agents.isShellProcess(undefined)).toBe(true);
  });
});

describe("default names", () => {
  it("uses the kind, then numbered suffixes when taken", () => {
    expect(agents.defaultAgentName("claude", [])).toBe("claude");
    expect(agents.defaultAgentName("claude", [{ label: "claude" }])).toBe("claude-2");
    expect(agents.defaultAgentName("claude", [{ label: "claude" }, { label: "claude-2" }])).toBe("claude-3");
  });

  it("validates names", () => {
    expect(agents.AGENT_NAME_PATTERN.test("claude-2")).toBe(true);
    expect(agents.AGENT_NAME_PATTERN.test("2claude")).toBe(false);
    expect(agents.AGENT_NAME_PATTERN.test("Claude")).toBe(false);
    expect(agents.AGENT_NAME_PATTERN.test("a".repeat(33))).toBe(false);
  });
});

describe("launch argv per destination", () => {
  it("creates a session with --interactive and the environment wrapper", () => {
    expect(agents.newSessionLaunchArgs(request)).toEqual([
      "new",
      "codex-2",
      "-c",
      "/Users/user/src/app",
      "--interactive",
      "--json",
      "--",
      "/usr/bin/env",
      "ROLE=review",
      "codex",
      "--model",
      "o4 mini",
    ]);
  });

  it("creates a tab without moving focus", () => {
    expect(agents.newTabLaunchArgs("session:1", { ...request, environment: [] })).toEqual([
      "window",
      "new",
      "-s",
      "session:1",
      "codex-2",
      "-c",
      "/Users/user/src/app",
      "--interactive",
      "--focus=false",
      "--json",
      "--",
      "codex",
      "--model",
      "o4 mini",
    ]);
  });

  it("splits a known pane with an explicit directory and label", () => {
    expect(agents.splitLaunchArgs("session:1", "block:1", "below", { ...request, environment: [] })).toEqual([
      "split",
      "-s",
      "session:1",
      "-b",
      "block:1",
      "--split=below",
      "-c",
      "/Users/user/src/app",
      "--label",
      "codex-2",
      "--interactive",
      "--focus=false",
      "--json",
      "--",
      "codex",
      "--model",
      "o4 mini",
    ]);
  });

  it("types a shell-quoted command line into an existing pane", () => {
    expect(agents.launchCommandLine(request)).toBe("/usr/bin/env ROLE=review codex --model 'o4 mini'");
    expect(agents.launchCommandLine({ kind: "cursor", arguments: [], environment: [] })).toBe("cursor-agent");
  });

  it("recognizes destinations", () => {
    expect(agents.isAgentDestination("new-session")).toBe(true);
    expect(agents.isAgentDestination("pane:block:1")).toBe(true);
    expect(agents.isAgentDestination("tab:session:1")).toBe(true);
    expect(agents.isAgentDestination("new-workspace")).toBe(false);
    expect(agents.isAgentDestination("pane:")).toBe(false);
  });
});
