import { describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const { mergeStartAgentPresets, normalizeStartAgentPreset, quicklinkPreset } = await import(
  "../src/lib/start-agent-preset"
);

describe("start agent presets", () => {
  it("merges launch context, then arguments, ignoring empty values", () => {
    expect(
      mergeStartAgentPresets(
        { kind: "codex", destination: "tab:session:1", prompt: "from context", focusAfter: false },
        { kind: "claude", destination: "", prompt: "from argument" },
      ),
    ).toEqual({ kind: "claude", destination: "tab:session:1", prompt: "from argument", focusAfter: false });
  });

  it("drops invalid kinds, destinations and types", () => {
    expect(
      normalizeStartAgentPreset({
        kind: "vim",
        destination: "new-workspace",
        name: 3,
        cwd: "/tmp",
        arguments: "--yolo",
        focusAfter: "yes",
      }),
    ).toEqual({ cwd: "/tmp", arguments: "--yolo" });
    expect(normalizeStartAgentPreset(null)).toEqual({});
    expect(normalizeStartAgentPreset(["claude"])).toEqual({});
  });

  it("never serializes the environment into a quicklink", () => {
    const preset = quicklinkPreset({ kind: "claude", destination: "new-session", environment: ["TOKEN=secret"] });
    expect(preset).toEqual({ kind: "claude", destination: "new-session" });
    expect(JSON.stringify(preset)).not.toContain("secret");
  });
});
