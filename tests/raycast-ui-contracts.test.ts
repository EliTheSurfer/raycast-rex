import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shortcuts } from "../src/lib/shortcuts";

const reservedShortcuts = new Set([
  "cmd+w",
  "delete",
  "deleteForward",
  "cmd+delete",
  "opt+delete",
  "escape",
  "cmd+k",
  "cmd+,",
  "cmd+p",
  "cmd+shift+/",
  "enter",
  "cmd+q",
  "cmd+escape",
  "cmd+enter",
  "cmd+a",
]);

function shortcutKey(shortcut: { modifiers: readonly string[]; key: string }) {
  return [...[...shortcut.modifiers].sort(), shortcut.key].join("+");
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const sources = sourceFiles(join(process.cwd(), "src")).map((path) => ({ path, source: readFileSync(path, "utf8") }));
const manifest = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
  commands: { name: string; subtitle?: string; mode: string }[];
  preferences: { name: string; default?: unknown; data?: { value: string }[] }[];
};

describe("Raycast UI contracts", () => {
  it("does not assign Raycast-reserved shortcuts", () => {
    for (const [name, shortcut] of Object.entries(shortcuts)) {
      expect(reservedShortcuts, `${name} uses reserved shortcut ${shortcutKey(shortcut)}`).not.toContain(
        shortcutKey(shortcut),
      );
    }
    for (const { path, source } of sources) {
      for (const match of source.matchAll(/shortcut=\{\{\s*modifiers:\s*\[([^\]]*)\],\s*key:\s*"([^"]+)"/g)) {
        const modifiers = match[1].split(",").map((item) => item.trim().replace(/"/g, "")).filter(Boolean);
        expect(reservedShortcuts, `${path} uses a reserved shortcut`).not.toContain(
          shortcutKey({ modifiers, key: match[2] }),
        );
      }
    }
  });

  it("does not put actions inside List.EmptyView", () => {
    for (const { path, source } of sources) {
      for (const emptyView of source.match(/<List\.EmptyView\b[\s\S]*?\/>/g) || []) {
        expect(emptyView, `${path} passes actions to List.EmptyView`).not.toMatch(/\bactions\s*=/);
      }
    }
  });

  it("ends submenu titles with an ellipsis", () => {
    for (const { path, source } of sources) {
      for (const match of source.matchAll(/<(?:ActionPanel|MenuBarExtra)\.Submenu\b[^>]*?title=\{?([^\n>]*)/g)) {
        expect(match[1], `${path} submenu title missing ellipsis`).toMatch(/…/);
      }
    }
  });

  it("declares the 22 commands, all subtitled Rex except the menu bar", () => {
    expect(manifest.commands).toHaveLength(22);
    for (const command of manifest.commands) {
      if (command.mode === "menu-bar") continue;
      expect(command.subtitle, command.name).toBe("Rex");
    }
    for (const command of manifest.commands) {
      expect(sources.some(({ path }) => /\/src\/[^/]+\.tsx?$/.test(path) && path.includes(`/src/${command.name}.`))).toBe(
        true,
      );
    }
  });

  it("offers Open in Rex and Keep Raycast Open after focusing, and the worktree template default", () => {
    const focus = manifest.preferences.find((item) => item.name === "focusBehavior");
    expect(focus?.data?.map((item) => item.value)).toEqual(["open", "none"]);
    expect(manifest.preferences.find((item) => item.name === "worktreeDirectory")?.default).toBe(
      "~/.rex/worktrees/{repo}/{branch}",
    );
  });

  it("never mentions Herdr in user-facing code", () => {
    for (const { path, source } of sources) expect(source, path).not.toMatch(/herdr/i);
  });
});
