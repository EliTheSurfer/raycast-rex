import {
  AGENT_LAUNCH,
  kindFromProcess,
  launchCommandLine,
  newSessionLaunchArgs,
  newTabLaunchArgs,
  normalizeAgentKind,
  type AgentDestination,
  type LaunchRequest,
} from "./agents";
import {
  capturePane,
  renameResource,
  sendKeys,
  sendPrompt,
  sendText,
  splitShownPane,
  type CreatedSession,
  type CreatedWindow,
} from "./operations";
import { shellQuote } from "./parsers";
import { RexError, runRexJson } from "./rex";
import { recordsOf, type RawBlockData } from "./snapshot";
import type { AgentKind, RexSnapshot } from "./types";

export interface PreparedPane {
  sessionId: string;
  blockId: string;
  windowId?: string;
}

export function destinationTypes(destination: AgentDestination) {
  return {
    createsDestination: !destination.startsWith("pane:"),
    paneId: destination.startsWith("pane:") ? destination.slice(5) : undefined,
    sessionId: destination.startsWith("tab:") ? destination.slice(4) : undefined,
  };
}

export async function typeCommand(sessionId: string, blockId: string, commandLine: string): Promise<void> {
  await sendText(sessionId, blockId, commandLine);
  await sendKeys(sessionId, blockId, ["enter"]);
}

export function commandLineWithCwd(commandLine: string, cwd?: string): string {
  return cwd ? `cd ${shellQuote(cwd)} && ${commandLine}` : commandLine;
}

export async function prepareAgentPane(
  destination: AgentDestination,
  request: LaunchRequest,
  snapshot: RexSnapshot,
  explicitCwd: boolean,
): Promise<PreparedPane> {
  if (destination.startsWith("pane:")) {
    const blockId = destination.slice(5);
    const pane = snapshot.panes.find((item) => item.block_id === blockId);
    if (!pane) throw new RexError("The selected pane is gone", "not_found", "Choose another destination.");
    await typeCommand(pane.session_id, blockId, launchCommandLine({ ...request, environment: [] }));
    return { sessionId: pane.session_id, blockId, windowId: pane.window_id };
  }
  if (destination.startsWith("tab:")) {
    const sessionId = destination.slice(4);
    const created = await runRexJson<CreatedWindow>(newTabLaunchArgs(sessionId, request));
    const blockId = created.block_ids?.[0];
    if (!blockId) throw new RexError("Rex created the tab but did not return its pane", "invalid_json");
    return { sessionId, blockId, windowId: created.window_id };
  }
  if (destination === "new-session") {
    const created = await runRexJson<CreatedSession>(newSessionLaunchArgs(request), { autostart: true });
    const first = created.initial_windows?.[0];
    const blockId = first?.block_ids?.[0];
    if (!blockId) throw new RexError("Rex created the session but did not return its pane", "invalid_json");
    return { sessionId: created.session_id, blockId, windowId: first?.window_id };
  }
  const pane = await splitShownPane(destination === "split-down" ? "down" : "right");
  await typeCommand(
    pane.session_id,
    pane.block_id,
    commandLineWithCwd(launchCommandLine(request), explicitCwd ? request.cwd : undefined),
  );
  return { sessionId: pane.session_id, blockId: pane.block_id, windowId: pane.window_id };
}

export interface ReadinessProbe {
  status: () => Promise<RawBlockData["program_status"]>;
  foreground: () => Promise<RawBlockData["process"]>;
  screen: () => Promise<string>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export function reportsAs(kind: AgentKind, status: RawBlockData["program_status"]) {
  return recordsOf({ program_status: status }).find(
    (record) => normalizeAgentKind(record.effective_app ?? record.app) === kind,
  );
}

export async function waitForAgent(
  kind: AgentKind,
  probe: ReadinessProbe,
  options: { timeoutMs?: number; intervalMs?: number; stableMs?: number; minimumMs?: number } = {},
): Promise<"status" | "screen"> {
  const timeout = options.timeoutMs ?? 60_000;
  const interval = options.intervalMs ?? 500;
  const stable = options.stableMs ?? 1_000;
  const minimum = options.minimumMs ?? 2_000;
  const start = probe.now();
  const expectsStatus = AGENT_LAUNCH[kind].statusApps.length > 0;
  let lastScreen: string | undefined;
  let stableSince = start;

  while (probe.now() - start < timeout) {
    const record = reportsAs(kind, await probe.status().catch(() => undefined));
    if (record && record.state !== "working") return "status";
    if (!record && !expectsStatus) {
      const process = await probe.foreground().catch(() => undefined);
      if (kindFromProcess(process?.foreground) === kind) {
        const screen = (await probe.screen().catch(() => "")).trim();
        if (!screen || screen !== lastScreen) {
          lastScreen = screen;
          stableSince = probe.now();
        } else if (probe.now() - stableSince >= stable && probe.now() - start >= minimum) {
          return "screen";
        }
      }
    }
    await probe.sleep(interval);
  }
  throw new RexError(
    "The agent did not become ready",
    "agent_not_ready",
    `It was started, but did not report readiness within ${Math.round(timeout / 1000)} seconds, so the initial prompt was not sent.`,
  );
}

export function blockProbe(sessionId: string, blockId: string): ReadinessProbe {
  return {
    status: () =>
      runRexJson<RawBlockData["program_status"]>(["block", "call", "-s", sessionId, "-b", blockId, "program_status"]),
    foreground: () => runRexJson<RawBlockData["process"]>(["block", "call", "-s", sessionId, "-b", blockId, "process"]),
    screen: () => capturePane(sessionId, blockId, 40),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

export async function startAgent(options: {
  destination: AgentDestination;
  request: LaunchRequest;
  snapshot: RexSnapshot;
  explicitCwd: boolean;
  prompt?: string;
}): Promise<PreparedPane> {
  const prepared = await prepareAgentPane(options.destination, options.request, options.snapshot, options.explicitCwd);
  await renameResource("pane", prepared.sessionId, prepared.blockId, options.request.name);
  const prompt = options.prompt?.trim();
  if (prompt) {
    await waitForAgent(options.request.kind, blockProbe(prepared.sessionId, prepared.blockId));
    await sendPrompt(prepared.sessionId, prepared.blockId, prompt);
  }
  return prepared;
}
