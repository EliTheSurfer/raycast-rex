import { describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const { commandLineWithCwd, reportsAs, waitForAgent } = await import("../src/lib/agent-launch");
type ReadinessProbe = import("../src/lib/agent-launch").ReadinessProbe;

function clock() {
  let now = 0;
  return { now: () => now, sleep: async (ms: number) => void (now += ms) };
}

function probe(overrides: Partial<ReadinessProbe>): ReadinessProbe {
  const time = clock();
  return {
    status: async () => ({ records: [] }),
    foreground: async () => ({ foreground: { argv0: "-zsh", name: "zsh" } }),
    screen: async () => "",
    ...time,
    ...overrides,
  };
}

describe("waiting for an agent", () => {
  it("is ready once the agent reports a non-working status", async () => {
    let calls = 0;
    const result = await waitForAgent(
      "codex",
      probe({
        status: async () => ({
          records: [{ app: "codex", effective_app: "codex", state: ++calls < 3 ? "working" : "idle" }],
        }),
      }),
    );
    expect(result).toBe("status");
    expect(calls).toBe(3);
  });

  it("ignores another program's status", () => {
    expect(reportsAs("claude", { records: [{ effective_app: "codex", state: "idle" }] })).toBeUndefined();
    expect(reportsAs("claude", { records: [{ app: "claude-code", state: "idle" }] })).toBeDefined();
  });

  it("falls back to a stable screen once the agent is in the foreground", async () => {
    let frame = 0;
    const result = await waitForAgent(
      "cursor",
      probe({
        foreground: async () => ({ foreground: { argv0: "/Users/user/.local/bin/cursor-agent", name: "node" } }),
        screen: async () => (++frame < 4 ? `loading ${frame}` : "ready"),
      }),
    );
    expect(result).toBe("screen");
  });

  it("does not trust a stable screen before the minimum wait", async () => {
    const time = clock();
    const result = await waitForAgent(
      "copilot",
      probe({ ...time, foreground: async () => ({ foreground: { argv0: "copilot" } }), screen: async () => "same" }),
      { minimumMs: 3_000 },
    );
    expect(result).toBe("screen");
    expect(time.now()).toBeGreaterThanOrEqual(3_000);
  });

  it("never treats a blank screen as settled", async () => {
    await expect(
      waitForAgent(
        "cursor",
        probe({ foreground: async () => ({ foreground: { argv0: "cursor-agent" } }), screen: async () => "\n  \n" }),
        { timeoutMs: 10_000 },
      ),
    ).rejects.toMatchObject({ code: "agent_not_ready" });
  });

  it("waits for a status record from agents known to report one, even on a settled screen", async () => {
    await expect(
      waitForAgent(
        "codex",
        probe({ foreground: async () => ({ foreground: { argv0: "codex" } }), screen: async () => "Update available" }),
        { timeoutMs: 10_000 },
      ),
    ).rejects.toMatchObject({ code: "agent_not_ready" });
  });

  it("gives up after the timeout with agent_not_ready", async () => {
    await expect(waitForAgent("claude", probe({}), { timeoutMs: 5_000 })).rejects.toMatchObject({
      code: "agent_not_ready",
    });
  });

  it("survives probe failures while waiting", async () => {
    let calls = 0;
    const result = await waitForAgent(
      "claude",
      probe({
        status: async () => {
          if (++calls < 2) throw new Error("busy");
          return { records: [{ app: "claude-code", state: "idle" }] };
        },
      }),
    );
    expect(result).toBe("status");
  });
});

describe("typing into a split", () => {
  it("changes directory first when one was chosen", () => {
    expect(commandLineWithCwd("claude", "/Users/user/My App")).toBe("cd '/Users/user/My App' && claude");
    expect(commandLineWithCwd("claude")).toBe("claude");
  });
});
