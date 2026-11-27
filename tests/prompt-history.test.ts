import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const { resetRaycast, storage } = await import("./helpers/raycast-api");
const history = await import("../src/lib/prompt-history");
type AgentInfo = import("../src/lib/types").AgentInfo;

const agent: AgentInfo = {
  block_id: "block:1",
  window_id: "window:1",
  session_id: "session:1",
  label: "reviewer",
  focused: false,
  is_shell: false,
  kind: "claude",
  agent_status: "idle",
  tasks: [],
};

beforeEach(() => resetRaycast());

describe("prompt history", () => {
  it("stores newest first under prompt-history-v1", async () => {
    await history.addPromptHistory(agent, "block:1", "first");
    await history.addPromptHistory(agent, "block:1", "second");
    const items = await history.getPromptHistory();
    expect(items.map((item) => item.text)).toEqual(["second", "first"]);
    expect(items[0]).toMatchObject({ agent: "reviewer", kind: "claude", target: "block:1" });
    expect(storage.has("prompt-history-v1")).toBe(true);
  });

  it("deduplicates on text and target", async () => {
    await history.addPromptHistory(agent, "block:1", "same");
    await history.addPromptHistory(agent, "block:2", "same");
    await history.addPromptHistory(agent, "block:1", "same");
    const items = await history.getPromptHistory();
    expect(items.map((item) => item.target)).toEqual(["block:1", "block:2"]);
  });

  it("caps the history at 30 entries", async () => {
    for (let index = 0; index < 35; index++) await history.addPromptHistory(agent, "block:1", `prompt ${index}`);
    const items = await history.getPromptHistory();
    expect(items).toHaveLength(30);
    expect(items[0].text).toBe("prompt 34");
  });

  it("reads a corrupt value as empty", async () => {
    storage.set("prompt-history-v1", "{not json");
    await expect(history.getPromptHistory()).resolves.toEqual([]);
    storage.set("prompt-history-v1", JSON.stringify({ text: "x" }));
    await expect(history.getPromptHistory()).resolves.toEqual([]);
    storage.set("prompt-history-v1", JSON.stringify([{ nope: true }]));
    await expect(history.getPromptHistory()).resolves.toEqual([]);
  });

  it("clears", async () => {
    await history.addPromptHistory(agent, "block:1", "x");
    await history.clearPromptHistory();
    await expect(history.getPromptHistory()).resolves.toEqual([]);
  });
});
