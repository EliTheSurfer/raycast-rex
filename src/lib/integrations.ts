import { Color } from "@raycast/api";
import { runRex, runRexJson } from "./rex";
import { LOCAL_SERVER } from "./server-selection";

export interface SkillItem {
  kind: string;
  path?: string;
  state: string;
}

export interface Harness {
  id: string;
  detected: boolean;
  items: SkillItem[];
}

export type IntegrationState = "current" | "outdated" | "missing" | "foreign" | "not_detected";

export function combinedState(harness: Harness): IntegrationState {
  const states = harness.items.map((item) => item.state).filter((state) => state !== "unsupported");
  if (states.includes("foreign")) return "foreign";
  if (states.includes("outdated") || states.includes("unreadable")) return "outdated";
  if (states.includes("missing")) return harness.detected ? "missing" : "not_detected";
  if (!harness.detected && states.length === 0) return "not_detected";
  return "current";
}

export function integrationStateTitle(state: IntegrationState): string {
  if (state === "not_detected") return "Not Detected";
  return `${state[0].toUpperCase()}${state.slice(1)}`;
}

export function integrationStateColor(state: IntegrationState): Color {
  if (state === "current") return Color.Green;
  if (state === "outdated") return Color.Orange;
  if (state === "foreign") return Color.Red;
  return Color.SecondaryText;
}

export function skillPath(harness: Harness): string | undefined {
  return harness.items.find((item) => item.kind === "skill")?.path;
}

export function sharedSkillHarnesses(harness: Harness, all: Harness[]): string[] {
  const path = skillPath(harness);
  if (!path) return [];
  return all.filter((other) => other.id !== harness.id && skillPath(other) === path).map((other) => other.id);
}

export async function loadIntegrations(): Promise<Harness[]> {
  const report = await runRexJson<{ harnesses?: Harness[] | null }>(["skill", "status", "--json"], {
    server: LOCAL_SERVER,
  });
  return report.harnesses ?? [];
}

export function setupArgs(id: string, options: { force?: boolean; dryRun?: boolean } = {}): string[] {
  return [
    "skill",
    "setup",
    "--agent",
    id,
    ...(options.force ? ["--force"] : []),
    ...(options.dryRun ? ["--dry-run"] : ["--json"]),
  ];
}

export function removeArgs(id: string, options: { dryRun?: boolean } = {}): string[] {
  return ["skill", "remove", "--agent", id, ...(options.dryRun ? ["--dry-run"] : [])];
}

export async function setupIntegration(id: string, force = false) {
  await runRex(setupArgs(id, { force }), { server: LOCAL_SERVER, timeout: 60_000 });
}

export async function previewIntegration(id: string): Promise<string> {
  return runRex(setupArgs(id, { dryRun: true }), { server: LOCAL_SERVER, timeout: 60_000 });
}

export async function removeIntegration(id: string) {
  await runRex(removeArgs(id), { server: LOCAL_SERVER, timeout: 60_000 });
}
