import { closeMainWindow, popToRoot } from "@raycast/api";
import { focusResource } from "./operations";
import { RexError } from "./rex";
import { openRexApp, performAppAction } from "./reveal";
import { getSnapshot } from "./snapshot";
import { ATTENTION_STATUSES, type AgentInfo } from "./types";
import { runAction } from "./ui";

export async function openRex(): Promise<void> {
  const ok = await runAction("Opening Rex", () => openRexApp(), { success: "Rex Opened" });
  if (ok) await closeMainWindow({ clearRootSearch: true });
}

export function firstNeedingAttention(agents: AgentInfo[]): AgentInfo | undefined {
  for (const status of ATTENTION_STATUSES) {
    const agent = agents.find((item) => item.agent_status === status);
    if (agent) return agent;
  }
  return undefined;
}

export async function focusAttention(): Promise<void> {
  let shouldClose = false;
  const ok = await runAction(
    "Finding an agent",
    async () => {
      const snapshot = await getSnapshot();
      const agent = firstNeedingAttention(snapshot.agents);
      if (!agent) throw new RexError("No agent currently needs attention", "no_attention_agent");
      shouldClose = await focusResource(agent.session_id, agent.block_id, { windowId: agent.window_id });
    },
    { success: "Agent Focused" },
  );
  if (ok && shouldClose) await closeMainWindow({ clearRootSearch: true });
}

export async function quickAppAction(
  steps: [string, Record<string, string>][],
  title: string,
  success: string,
): Promise<void> {
  const ok = await runAction(
    title,
    async () => {
      for (const [action, args] of steps) await performAppAction(action, args, { launch: false });
    },
    { success },
  );
  if (ok) {
    await popToRoot({ clearSearchBar: true });
    await closeMainWindow({ clearRootSearch: true });
  }
}
