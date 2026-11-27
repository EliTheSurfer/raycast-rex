import { homedir } from "node:os";
import { lastLines } from "./parsers";
import { RexError, runRex, runRexJson } from "./rex";
import { performAppAction, revealInRex } from "./reveal";
import { getSnapshot } from "./snapshot";
import type { RexSnapshot, SessionInfo } from "./types";

export type ResourceKind = "session" | "tab" | "pane";

export interface CreatedSession {
  session_id: string;
  initial_windows?: { window_id: string; block_ids: string[] }[];
}

export interface CreatedWindow {
  window_id: string;
  block_ids: string[];
}

export interface CreatedSplit {
  block_ids: string[];
}

export function focusArgs(sessionId: string, target?: string): string[] {
  return target ? ["focus", "-s", sessionId, target] : [];
}

export async function focusResource(
  sessionId: string,
  target: string | undefined,
  options: { server?: string; windowId?: string } = {},
): Promise<boolean> {
  if (target) await runRex(focusArgs(sessionId, target), { server: options.server });
  return revealInRex(sessionId, options);
}

export function renameArgs(kind: ResourceKind, sessionId: string, id: string, name: string): string[] {
  if (kind === "session") return ["session", "rename", id, name];
  if (kind === "tab") return ["window", "rename", "-s", sessionId, id, name];
  return ["block", "rename", "-s", sessionId, id, name];
}

export function closeArgs(kind: ResourceKind, sessionId: string, id: string): string[] {
  if (kind === "session") return ["session", "kill", id];
  if (kind === "tab") return ["window", "close", "-s", sessionId, id];
  return ["block", "close", "-s", sessionId, id];
}

export async function renameResource(kind: ResourceKind, sessionId: string, id: string, name: string) {
  await runRex(renameArgs(kind, sessionId, id, name));
}

export async function closeResource(kind: ResourceKind, sessionId: string, id: string) {
  await runRex(closeArgs(kind, sessionId, id));
}

export function createSessionArgs(options: { label?: string; cwd?: string; command?: string[] }): string[] {
  const args = ["new"];
  if (options.label?.trim()) args.push(options.label.trim());
  args.push("-c", options.cwd || homedir(), "--json");
  if (options.command?.length) args.push("--", ...options.command);
  return args;
}

export async function createSession(options: { label?: string; cwd?: string; command?: string[] }) {
  return runRexJson<CreatedSession>(createSessionArgs(options), { autostart: true });
}

export function createTabArgs(
  sessionId: string,
  options: { label?: string; cwd?: string; focus: boolean; command?: string[] },
): string[] {
  const args = ["window", "new", "-s", sessionId];
  if (options.label?.trim()) args.push(options.label.trim());
  args.push("-c", options.cwd || homedir(), `--focus=${options.focus}`, "--json");
  if (options.command?.length) args.push("--", ...options.command);
  return args;
}

export async function createTab(
  sessionId: string,
  options: { label?: string; cwd?: string; focus: boolean; command?: string[] },
) {
  return runRexJson<CreatedWindow>(createTabArgs(sessionId, options));
}

export function ratioPercent(ratio: string | number): number {
  return Math.round(Number(ratio) * 100);
}

export function splitArgs(
  sessionId: string,
  blockId: string,
  options: { direction: "right" | "down"; ratio: number; cwd?: string; focus: boolean; command?: string[] },
): string[] {
  const args = [
    "split",
    "-s",
    sessionId,
    "-b",
    blockId,
    `--split=${options.direction === "down" ? "below" : "right"}`,
    "--ratio",
    String(options.ratio),
    "-c",
    options.cwd || homedir(),
    `--focus=${options.focus}`,
    "--json",
  ];
  if (options.command?.length) args.push("--", ...options.command);
  return args;
}

export async function splitPane(
  sessionId: string,
  blockId: string,
  options: { direction: "right" | "down"; ratio: number; cwd?: string; focus: boolean; command?: string[] },
) {
  return runRexJson<CreatedSplit>(splitArgs(sessionId, blockId, options));
}

export async function toggleZoom(sessionId: string, blockId: string) {
  await runRex(["zoom", "-s", sessionId, "-b", blockId]);
}

export async function sendKeys(sessionId: string, blockId: string, keys: string[]) {
  await runRex(["send-key", "-s", sessionId, "-b", blockId, ...keys]);
}

export function sendTextArgs(sessionId: string, blockId: string, text: string): string[] {
  return ["send", "-s", sessionId, "-b", blockId, "--", text];
}

export async function sendText(sessionId: string, blockId: string, text: string) {
  await runRex(sendTextArgs(sessionId, blockId, text));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function pasteScript(sessionId: string, blockId: string, text: string): string {
  return `return rex.call("block.event", ${luaTable({
    session_id: sessionId,
    block_id: blockId,
    event: { type: "paste", payload: { text } },
  })})`;
}

export function luaString(value: string): string {
  let level = 0;
  while (value.includes(`]${"=".repeat(level)}]`) || value.endsWith(`]${"=".repeat(level)}`)) level++;
  const equals = "=".repeat(level);
  return `[${equals}[\n${value}]${equals}]`;
}

function luaTable(value: Record<string, unknown>): string {
  const fields = Object.entries(value).map(([key, entry]) => {
    const encoded = typeof entry === "string" ? luaString(entry) : luaTable(entry as Record<string, unknown>);
    return `${key} = ${encoded}`;
  });
  return `{ ${fields.join(", ")} }`;
}

export async function sendPrompt(sessionId: string, blockId: string, text: string, delayMs = 150) {
  if (text.includes("\n")) {
    await runRex(["do", "-", "-s", sessionId], { input: pasteScript(sessionId, blockId, text) });
  } else {
    await sendText(sessionId, blockId, text);
  }
  await sleep(delayMs);
  await sendKeys(sessionId, blockId, ["enter"]);
}

export async function runCommandInPane(sessionId: string, blockId: string, command: string) {
  await sendPrompt(sessionId, blockId, command, 50);
}

export async function capturePane(sessionId: string, blockId: string, lines: number): Promise<string> {
  const output = await runRex(["capture", "-s", sessionId, "-b", blockId, "--trim", "--unwrap"]);
  return lastLines(output, lines);
}

export async function blockProgramStatus(sessionId: string, blockId: string) {
  return runRexJson<{ records?: unknown }>(["block", "call", "-s", sessionId, "-b", blockId, "program_status"]);
}

function blockIds(snapshot: RexSnapshot): Set<string> {
  return new Set(snapshot.panes.map((pane) => pane.block_id));
}

export function newPanes(before: RexSnapshot, after: RexSnapshot) {
  const known = blockIds(before);
  return after.panes.filter((pane) => !known.has(pane.block_id));
}

export async function splitShownPane(direction: "right" | "down") {
  const before = await getSnapshot();
  await performAppAction(
    direction === "right" ? "pane.split.right" : "pane.split",
    direction === "down" ? { direction: "down" } : {},
  );
  for (let attempt = 0; attempt < 10; attempt++) {
    await sleep(200);
    const created = newPanes(before, await getSnapshot());
    if (created.length > 0) return created[0];
  }
  throw new RexError("Rex did not report the new pane", "not_found");
}

export function moveSessionArgs(session: SessionInfo, direction: "up" | "down"): string[] {
  const index = direction === "up" ? Math.max(1, session.number - 1) : session.number + 1;
  return ["session", "move", session.session_id, "--index", String(index)];
}
