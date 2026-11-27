import { describe, expect, it, vi } from "vitest";
import { fixture } from "./helpers/fixtures";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));
vi.mock("node:os", async (original) => ({ ...(await original<typeof import("node:os")>()), homedir: () => "/Users/user" }));

const ops = await import("../src/lib/operations");
const { buildSnapshot } = await import("../src/lib/snapshot");
const { chooseAppClient, appActionArgs } = await import("../src/lib/reveal");
const { firstNeedingAttention } = await import("../src/lib/quick-actions");
type RawSnapshot = import("../src/lib/snapshot").RawSnapshot;
type RexClient = import("../src/lib/reveal").RexClient;
type AgentInfo = import("../src/lib/types").AgentInfo;

describe("resource commands", () => {
  it("renames each kind with its own subcommand", () => {
    expect(ops.renameArgs("session", "session:1", "session:1", "work")).toEqual(["session", "rename", "session:1", "work"]);
    expect(ops.renameArgs("tab", "session:1", "window:1", "logs")).toEqual([
      "window",
      "rename",
      "-s",
      "session:1",
      "window:1",
      "logs",
    ]);
    expect(ops.renameArgs("pane", "session:1", "block:1", "api")).toEqual([
      "block",
      "rename",
      "-s",
      "session:1",
      "block:1",
      "api",
    ]);
  });

  it("closes each kind with its own subcommand", () => {
    expect(ops.closeArgs("session", "session:1", "session:1")).toEqual(["session", "kill", "session:1"]);
    expect(ops.closeArgs("tab", "session:1", "window:1")).toEqual(["window", "close", "-s", "session:1", "window:1"]);
    expect(ops.closeArgs("pane", "session:1", "block:1")).toEqual(["block", "close", "-s", "session:1", "block:1"]);
  });

  it("always passes a working directory when creating", () => {
    expect(ops.createSessionArgs({})).toEqual(["new", "-c", "/Users/user", "--json"]);
    expect(ops.createSessionArgs({ label: " app ", cwd: "/src/app", command: ["/usr/bin/env", "A=1", "/bin/zsh", "-l"] })).toEqual([
      "new",
      "app",
      "-c",
      "/src/app",
      "--json",
      "--",
      "/usr/bin/env",
      "A=1",
      "/bin/zsh",
      "-l",
    ]);
    expect(ops.createTabArgs("session:1", { label: "", focus: false })).toEqual([
      "window",
      "new",
      "-s",
      "session:1",
      "-c",
      "/Users/user",
      "--focus=false",
      "--json",
    ]);
  });

  it("splits with a percentage ratio and Rex's direction names", () => {
    expect(ops.ratioPercent("0.333")).toBe(33);
    expect(ops.ratioPercent("0.667")).toBe(67);
    expect(ops.splitArgs("session:1", "block:1", { direction: "down", ratio: 33, cwd: "/src", focus: true })).toEqual([
      "split",
      "-s",
      "session:1",
      "-b",
      "block:1",
      "--split=below",
      "--ratio",
      "33",
      "-c",
      "/src",
      "--focus=true",
      "--json",
    ]);
  });

  it("moves sessions by one-based index", () => {
    const session = { session_id: "session:2", number: 2 } as import("../src/lib/types").SessionInfo;
    expect(ops.moveSessionArgs(session, "up")).toEqual(["session", "move", "session:2", "--index", "1"]);
    expect(ops.moveSessionArgs(session, "down")).toEqual(["session", "move", "session:2", "--index", "3"]);
  });

  it("sends text after -- so a leading dash is never read as a flag", () => {
    expect(ops.sendTextArgs("session:1", "block:1", "--help me")).toEqual([
      "send",
      "-s",
      "session:1",
      "-b",
      "block:1",
      "--",
      "--help me",
    ]);
  });

  it("only focuses inside Rex when there is a target", () => {
    expect(ops.focusArgs("session:1", "block:1")).toEqual(["focus", "-s", "session:1", "block:1"]);
    expect(ops.focusArgs("session:1")).toEqual([]);
  });
});

describe("multi-line paste script", () => {
  it("uses a long-bracket string that cannot be closed by the text", () => {
    expect(ops.luaString("a\nb")).toBe("[[\na\nb]]");
    expect(ops.luaString("x ]] y")).toBe("[=[\nx ]] y]=]");
    expect(ops.luaString("ends with ]")).toBe("[=[\nends with ]]=]");
    expect(ops.luaString("]=] and ]]")).toBe("[==[\n]=] and ]]]==]");
  });

  it("sends a paste event to the block", () => {
    const script = ops.pasteScript("session:1", "block:1", "line 1\nline 2");
    expect(script).toContain('rex.call("block.event"');
    expect(script).toContain('type = [[\npaste]]');
    expect(script).toContain("text = [[\nline 1\nline 2]]");
  });
});

describe("new panes", () => {
  it("finds the panes a split added", () => {
    const before = buildSnapshot(fixture<RawSnapshot>("snapshot-local.json"), "");
    const after = { ...before, panes: [...before.panes, { ...before.panes[0], block_id: "block:new" }] };
    expect(ops.newPanes(before, after).map((pane) => pane.block_id)).toEqual(["block:new"]);
  });
});

describe("reveal", () => {
  const clients = fixture<{ clients: RexClient[] }>("clients.json").clients;

  it("picks the app client of this Mac", () => {
    expect(chooseAppClient(clients, "mac-host.local")?.info?.kind).toBe("app");
    expect(chooseAppClient(clients.filter((client) => client.info?.kind !== "app"))).toBeUndefined();
  });

  it("prefers the app whose label matches the host name", () => {
    const other = { client_id: "client:other", info: { kind: "app", label: "laptop" }, principal: { kind: "tailscale" } };
    const here = { client_id: "client:here", info: { kind: "app", label: "MAC-HOST" }, principal: { kind: "tailscale" } };
    expect(chooseAppClient([other, here], "mac-host")?.client_id).toBe("client:here");
  });

  it("ignores disconnected apps", () => {
    expect(
      chooseAppClient([{ client_id: "c", info: { kind: "app" }, connection_state: "disconnected" }], "x"),
    ).toBeUndefined();
  });

  it("builds app action arguments", () => {
    expect(appActionArgs("client:1", "session.select", { session_id: "session:1" })).toEqual([
      "-C",
      "client:1",
      "do",
      "session.select",
      "session_id=session:1",
    ]);
  });
});

describe("focus attention", () => {
  const agent = (block_id: string, agent_status: AgentInfo["agent_status"]) =>
    ({ block_id, agent_status }) as AgentInfo;

  it("picks blocked, then error, then done", () => {
    expect(firstNeedingAttention([agent("a", "done"), agent("b", "error"), agent("c", "blocked")])?.block_id).toBe("c");
    expect(firstNeedingAttention([agent("a", "done"), agent("b", "error")])?.block_id).toBe("b");
    expect(firstNeedingAttention([agent("a", "working"), agent("b", "done")])?.block_id).toBe("b");
    expect(firstNeedingAttention([agent("a", "idle"), agent("b", "unknown")])).toBeUndefined();
  });
});
