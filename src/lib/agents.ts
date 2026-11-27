import { homedir } from "node:os";
import { basename, shellCommandLine, withEnvironment } from "./parsers";
import { AGENT_KINDS, type AgentInfo, type AgentKind, type ForegroundProcess } from "./types";

export interface AgentLaunch {
  title: string;
  command: string;
  statusApps: string[];
  executables: string[];
}

export const AGENT_LAUNCH: Record<AgentKind, AgentLaunch> = {
  claude: { title: "Claude Code", command: "claude", statusApps: ["claude-code"], executables: ["claude"] },
  antigravity: { title: "Antigravity", command: "antigravity", statusApps: [], executables: ["antigravity"] },
  codex: { title: "Codex", command: "codex", statusApps: ["codex"], executables: ["codex"] },
  gemini: { title: "Gemini CLI", command: "gemini", statusApps: [], executables: ["gemini"] },
  cursor: { title: "Cursor", command: "cursor-agent", statusApps: [], executables: ["cursor-agent"] },
  pi: { title: "Pi", command: "pi", statusApps: [], executables: ["pi"] },
  opencode: { title: "OpenCode", command: "opencode", statusApps: [], executables: ["opencode"] },
  copilot: { title: "GitHub Copilot", command: "copilot", statusApps: [], executables: ["copilot"] },
  devin: { title: "Devin", command: "devin", statusApps: [], executables: ["devin"] },
  droid: { title: "Droid", command: "droid", statusApps: [], executables: ["droid"] },
  kimi: { title: "Kimi", command: "kimi", statusApps: [], executables: ["kimi"] },
  amp: { title: "Amp", command: "amp", statusApps: [], executables: ["amp"] },
  grok: { title: "Grok", command: "grok", statusApps: [], executables: ["grok"] },
  hermes: { title: "Hermes", command: "hermes", statusApps: [], executables: ["hermes"] },
  kilo: { title: "Kilo Code", command: "kilocode", statusApps: [], executables: ["kilocode", "kilo"] },
  kiro: { title: "Kiro", command: "kiro-cli", statusApps: [], executables: ["kiro-cli", "kiro"] },
  cline: { title: "Cline", command: "cline", statusApps: [], executables: ["cline"] },
  omp: { title: "OMP", command: "omp", statusApps: [], executables: ["omp"] },
  mastracode: { title: "MastraCode", command: "mastracode", statusApps: [], executables: ["mastracode"] },
  qodercli: { title: "Qoder CLI", command: "qodercli", statusApps: [], executables: ["qodercli"] },
  maki: { title: "Maki", command: "maki", statusApps: [], executables: ["maki"] },
  agy: { title: "Agy", command: "agy", statusApps: [], executables: ["agy"] },
};

const ALIASES: Record<string, AgentKind> = {
  claudecode: "claude",
  claude_code: "claude",
  antigravity_cli: "antigravity",
  antigravitycli: "antigravity",
  geminicli: "gemini",
  gemini_cli: "gemini",
  cursoragent: "cursor",
  cursor_agent: "cursor",
  open_code: "opencode",
  githubcopilot: "copilot",
  github_copilot: "copilot",
  kimi_code: "kimi",
  hermesagent: "hermes",
  hermes_agent: "hermes",
  kilocode: "kilo",
  kilo_code: "kilo",
  kiro_cli: "kiro",
  mastra: "mastracode",
  mastra_code: "mastracode",
  qoder: "qodercli",
  qoder_cli: "qodercli",
};

export function isAgentKind(value: unknown): value is AgentKind {
  return typeof value === "string" && (AGENT_KINDS as readonly string[]).includes(value);
}

export function normalizeAgentKind(value?: string): AgentKind | undefined {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (isAgentKind(normalized)) return normalized;
  return ALIASES[normalized] ?? ALIASES[normalized.replaceAll("_", "")];
}

export function agentTitle(value?: string): string {
  const kind = normalizeAgentKind(value);
  if (kind) return AGENT_LAUNCH[kind].title;
  if (!value?.trim()) return "Agent";
  return value
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const EXECUTABLE_KINDS = new Map<string, AgentKind>(
  (Object.entries(AGENT_LAUNCH) as [AgentKind, AgentLaunch][]).flatMap(([kind, launch]) =>
    launch.executables.map((executable) => [executable, kind] as const),
  ),
);

export function processNames(foreground?: ForegroundProcess): string[] {
  if (!foreground) return [];
  return [foreground.argv0, foreground.invoked_path, foreground.script, foreground.name]
    .map((value) => basename(value?.replace(/^-/, "")))
    .filter((value): value is string => Boolean(value));
}

export function kindFromProcess(foreground?: ForegroundProcess): AgentKind | undefined {
  for (const name of processNames(foreground)) {
    const kind = EXECUTABLE_KINDS.get(name.toLowerCase());
    if (kind) return kind;
  }
  return undefined;
}

const SHELLS = new Set(["zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh", "nu", "xonsh", "login"]);

export function isShellProcess(foreground?: ForegroundProcess): boolean {
  if (!foreground) return true;
  const names = processNames(foreground);
  return names.length === 0 || names.some((name) => SHELLS.has(name.toLowerCase()));
}

function isSelfTitled(title: string, kind?: string): boolean {
  return title.toLowerCase() === agentTitle(kind).toLowerCase() || normalizeAgentKind(title) !== undefined;
}

export const DEFAULT_BLOCK_LABEL = "shell";

export function hasCustomLabel(label?: string): boolean {
  const value = label?.trim();
  return Boolean(value) && value !== DEFAULT_BLOCK_LABEL;
}

export function agentName(
  agent: Pick<AgentInfo, "label" | "kind" | "cwd" | "foreground_cwd" | "title">,
  home = homedir(),
): string {
  if (hasCustomLabel(agent.label)) return agent.label.trim();
  const title = agent.title?.trim();
  if (title && !isSelfTitled(title, agent.kind)) return title;
  const dir = (agent.foreground_cwd || agent.cwd)?.replace(/\/+$/, "");
  if (dir && dir !== home) {
    const base = basename(dir);
    if (base) return base;
  }
  return agentTitle(agent.kind);
}

export const AGENT_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;

export function defaultAgentName(kind: AgentKind, agents: Pick<AgentInfo, "label">[]): string {
  const taken = new Set(agents.map((agent) => agent.label?.trim()).filter(Boolean));
  if (!taken.has(kind)) return kind;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${kind}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export type AgentDestination = `pane:${string}` | `tab:${string}` | "new-session" | "split-right" | "split-down";

export function isAgentDestination(value: unknown): value is AgentDestination {
  return (
    value === "new-session" ||
    value === "split-right" ||
    value === "split-down" ||
    (typeof value === "string" && (value.startsWith("pane:") || value.startsWith("tab:")) && value.length > 5)
  );
}

export interface LaunchRequest {
  kind: AgentKind;
  name: string;
  cwd: string;
  arguments: string[];
  environment: string[];
}

export function agentArgv(request: Pick<LaunchRequest, "kind" | "arguments">): string[] {
  return [AGENT_LAUNCH[request.kind].command, ...request.arguments];
}

export function launchCommandLine(request: Pick<LaunchRequest, "kind" | "arguments" | "environment">): string {
  return shellCommandLine(withEnvironment(request.environment, agentArgv(request)));
}

export function newSessionLaunchArgs(request: LaunchRequest): string[] {
  return [
    "new",
    request.name,
    "-c",
    request.cwd,
    "--interactive",
    "--json",
    "--",
    ...withEnvironment(request.environment, agentArgv(request)),
  ];
}

export function newTabLaunchArgs(sessionId: string, request: LaunchRequest): string[] {
  return [
    "window",
    "new",
    "-s",
    sessionId,
    request.name,
    "-c",
    request.cwd,
    "--interactive",
    "--focus=false",
    "--json",
    "--",
    ...withEnvironment(request.environment, agentArgv(request)),
  ];
}

export function splitLaunchArgs(
  sessionId: string,
  blockId: string,
  direction: "right" | "below",
  request: LaunchRequest,
): string[] {
  return [
    "split",
    "-s",
    sessionId,
    "-b",
    blockId,
    `--split=${direction}`,
    "-c",
    request.cwd,
    "--label",
    request.name,
    "--interactive",
    "--focus=false",
    "--json",
    "--",
    ...withEnvironment(request.environment, agentArgv(request)),
  ];
}
