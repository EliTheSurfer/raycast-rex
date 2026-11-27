import { describe, expect, it, vi } from "vitest";
import { fixture } from "./helpers/fixtures";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const hosts = await import("../src/lib/hosts");
const integrations = await import("../src/lib/integrations");
const actions = await import("../src/lib/rex-actions");
const { menuBarModel } = await import("../src/lib/menu-bar-model");
const { buildSnapshot } = await import("../src/lib/snapshot");
const ui = await import("../src/lib/ui");

describe("hosts", () => {
  it("parses hosts and checks", () => {
    const parsed = hosts.parseHosts(fixture("hosts.json"));
    expect(parsed.localEndpoint).toMatch(/^unix:\/\//);
    expect(parsed.hosts.map((host) => host.label)).toEqual(["nas", "laptop", "rex"]);
    const checks = hosts.parseHostChecks(fixture("hosts-check.json"));
    expect(checks.get("nas")?.status).toBe("unreachable_from_here");
    expect(checks.get("laptop")?.status).toBe("reachable");
  });
});

describe("integrations", () => {
  const harnesses = fixture<{ harnesses: import("../src/lib/integrations").Harness[] }>("skill-status.json").harnesses;

  it("combines item states and ignores unsupported hooks", () => {
    expect(harnesses.map((harness) => [harness.id, integrations.combinedState(harness)])).toEqual([
      ["claude", "current"],
      ["codex", "current"],
      ["opencode", "current"],
      ["pi", "current"],
    ]);
    const item = (state: string) => ({ kind: "skill", state });
    expect(integrations.combinedState({ id: "x", detected: true, items: [item("missing")] })).toBe("missing");
    expect(integrations.combinedState({ id: "x", detected: false, items: [item("missing")] })).toBe("not_detected");
    expect(integrations.combinedState({ id: "x", detected: true, items: [item("current"), item("outdated")] })).toBe(
      "outdated",
    );
    expect(integrations.combinedState({ id: "x", detected: true, items: [item("foreign")] })).toBe("foreign");
    expect(integrations.integrationStateTitle("not_detected")).toBe("Not Detected");
  });

  it("names the agents that share a skill folder", () => {
    const pi = harnesses.find((harness) => harness.id === "pi")!;
    expect(integrations.sharedSkillHarnesses(pi, harnesses)).toEqual(["codex", "opencode"]);
    const claude = harnesses.find((harness) => harness.id === "claude")!;
    expect(integrations.sharedSkillHarnesses(claude, harnesses)).toEqual([]);
  });

  it("builds setup, preview and remove arguments", () => {
    expect(integrations.setupArgs("codex")).toEqual(["skill", "setup", "--agent", "codex", "--json"]);
    expect(integrations.setupArgs("codex", { force: true })).toEqual([
      "skill",
      "setup",
      "--agent",
      "codex",
      "--force",
      "--json",
    ]);
    expect(integrations.setupArgs("codex", { dryRun: true })).toEqual(["skill", "setup", "--agent", "codex", "--dry-run"]);
    expect(integrations.removeArgs("pi")).toEqual(["skill", "remove", "--agent", "pi"]);
  });
});

describe("actions", () => {
  const all = fixture<{ actions: import("../src/lib/rex-actions").RexAction[] }>("actions.json").actions;

  it("lists only titled actions and tags their source", () => {
    const listed = actions.listedActions(all);
    expect(listed.every((action) => action.title)).toBe(true);
    expect(actions.actionSourceTag(listed[0])).toBe("init.lua");
    expect(actions.actionSourceTag({ name: "com.superlogical.terminal.reset", kind: "block" })).toBe(
      "com.superlogical.terminal",
    );
  });

  it("coerces form values against the schema", () => {
    const goto = all.find((action) => action.name === "goto_session");
    expect(goto).toBeDefined();
    expect(actions.coerceArguments(goto!, { index: "2" })).toEqual({ index: 2 });
    expect(() => actions.coerceArguments(goto!, { index: "" })).toThrow("Enter a value");
    expect(() => actions.coerceArguments(goto!, { index: "1.5" })).toThrow("whole number");
    expect(actions.invokeArgs("goto_session", { index: 2 })).toEqual(["do", "goto_session", "--args", '{"index":2}']);
    expect(actions.invokeArgs("lazygit_popup", {})).toEqual(["do", "lazygit_popup"]);
  });
});

describe("menu bar", () => {
  const snapshot = buildSnapshot(fixture("snapshot-local.json"), "");

  it("counts the same agents as the Dashboard and leads with the most urgent group", () => {
    const model = menuBarModel(snapshot.agents, true);
    expect(model.total).toBe(snapshot.agents.length);
    expect(model.groups.map((group) => group.status)).toEqual(["working", "unknown"]);
    expect(model.leading).toBe("working");
    expect(model.leadingCount).toBe(1);
    expect(model.idle.map((agent) => agent.kind)).toEqual(["codex"]);
    expect(model.tooltip("This Mac")).toBe("Rex · This Mac · 0 need attention · 0 done · 1 working · 1 idle");
  });

  it("hides when only idle agents remain and idle is not shown", () => {
    const idle = snapshot.agents.filter((agent) => agent.agent_status === "idle");
    expect(menuBarModel(idle, false).visible).toBe(false);
    expect(menuBarModel(idle, true).visible).toBe(true);
    expect(menuBarModel([], false).visible).toBe(false);
  });
});

describe("status presentation", () => {
  it("labels, colours and explains each status", () => {
    expect(["blocked", "error", "done", "working", "unknown", "idle"].map((status) => ui.statusTitle(status as never))).toEqual([
      "Needs Attention",
      "Error",
      "Done",
      "Working",
      "Unknown",
      "Idle",
    ]);
    expect(ui.statusIconSource("error")).toBe("XMarkCircle");
    expect(ui.blockedReason("auth")).toBe("Waiting for credentials");
    expect(ui.statusTag({ agent_status: "working", progress: 42 }).tag.value).toBe("Working 42%");
    expect(ui.statusTag({ agent_status: "blocked", blocked_kind: "question" }).tooltip).toBe(
      "Needs Attention · Waiting for an answer",
    );
    expect(ui.tabTitle({ label: "", number: 3 })).toBe("Tab 3");
    expect(ui.abbreviatePath("/Users/user/src", "/Users/user")).toBe("~/src");
  });
});
