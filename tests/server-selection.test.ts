import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));

const { preferences, resetRaycast, storage } = await import("./helpers/raycast-api");
const selection = await import("../src/lib/server-selection");

beforeEach(() => {
  resetRaycast();
  selection.releaseServerPin();
});

describe("resolveServer", () => {
  it("falls back to this Mac", async () => {
    await expect(selection.resolveServer()).resolves.toBe("");
  });

  it("uses the Default Host preference before this Mac", async () => {
    preferences.defaultServer = " studio ";
    await expect(selection.resolveServer()).resolves.toBe("studio");
  });

  it("uses the stored selection before the preference, including an explicit This Mac", async () => {
    preferences.defaultServer = "studio";
    storage.set("selectedServer", "laptop");
    await expect(selection.resolveServer()).resolves.toBe("laptop");
    storage.set("selectedServer", "");
    await expect(selection.resolveServer()).resolves.toBe("");
  });

  it("uses the pin of the view on screen before the stored selection", async () => {
    storage.set("selectedServer", "laptop");
    const release = selection.pinServer("studio");
    await expect(selection.resolveServer()).resolves.toBe("studio");
    await expect(selection.resolveStoredServer()).resolves.toBe("laptop");
    release();
    await expect(selection.resolveServer()).resolves.toBe("laptop");
  });

  it("lets an explicit argument win over everything", async () => {
    storage.set("selectedServer", "laptop");
    selection.pinServer("studio");
    await expect(selection.resolveServer("nas")).resolves.toBe("nas");
    await expect(selection.resolveServer("")).resolves.toBe("");
  });

  it("moves an active pin when a new host is selected", async () => {
    const release = selection.pinServer("studio");
    await selection.setSelectedServer("nas");
    await expect(selection.resolveServer()).resolves.toBe("nas");
    release();
  });

  it("releases only its own pin", async () => {
    const first = selection.pinServer("a");
    selection.pinServer("b");
    first();
    await expect(selection.resolveServer()).resolves.toBe("b");
  });
});

describe("clearSelectedServerIf", () => {
  it("clears the selection when the removed host was selected, ignoring case", async () => {
    storage.set("selectedServer", "Studio");
    await selection.clearSelectedServerIf("studio");
    expect(storage.has("selectedServer")).toBe(false);
  });

  it("keeps another selection", async () => {
    storage.set("selectedServer", "laptop");
    await selection.clearSelectedServerIf("studio");
    expect(storage.get("selectedServer")).toBe("laptop");
  });
});

describe("dataOfServer", () => {
  it("discards cached data read for another server", () => {
    const cached = { server: "studio", snapshot: { sessions: [] } };
    expect(selection.dataOfServer(cached, "studio")).toBe(cached.snapshot);
    expect(selection.dataOfServer(cached, "")).toBeUndefined();
    expect(selection.dataOfServer(cached, undefined)).toBeUndefined();
    expect(selection.dataOfServer(undefined, "studio")).toBeUndefined();
  });

  it("names this Mac", () => {
    expect(selection.serverDisplayName("")).toBe("This Mac");
    expect(selection.serverDisplayName("studio")).toBe("studio");
  });
});
