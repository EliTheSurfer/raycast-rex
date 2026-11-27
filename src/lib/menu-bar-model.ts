import type { AgentInfo, AgentStatus } from "./types";

export const MENU_BAR_ORDER: AgentStatus[] = ["blocked", "error", "done", "working", "unknown"];

export interface MenuBarModel {
  visible: boolean;
  leading?: AgentStatus;
  leadingCount?: number;
  groups: { status: AgentStatus; agents: AgentInfo[] }[];
  idle: AgentInfo[];
  total: number;
  tooltip: (server: string) => string;
}

export function menuBarModel(agents: AgentInfo[], showIdle: boolean): MenuBarModel {
  const groups = MENU_BAR_ORDER.map((status) => ({
    status,
    agents: agents.filter((agent) => agent.agent_status === status),
  })).filter((group) => group.agents.length > 0);
  const idle = agents.filter((agent) => agent.agent_status === "idle");
  const leading = groups[0];
  const count = (statuses: AgentStatus[]) => agents.filter((agent) => statuses.includes(agent.agent_status)).length;
  return {
    visible: showIdle || groups.length > 0,
    leading: leading?.status,
    leadingCount: leading?.agents.length,
    groups,
    idle,
    total: agents.length,
    tooltip: (server) =>
      [
        "Rex",
        server,
        `${count(["blocked", "error"])} need attention`,
        `${count(["done"])} done`,
        `${count(["working"])} working`,
        `${idle.length} idle`,
      ].join(" · "),
  };
}
