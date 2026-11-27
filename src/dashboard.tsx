import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useState } from "react";
import { CreateSessionForm } from "./components/create-session-form";
import { AgentActions, PaneActions, SessionActions, TabActions } from "./components/resource-actions";
import { StartAgentForm } from "./components/start-agent-form";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { agentIcon } from "./lib/agent-appearance";
import { agentName } from "./lib/agents";
import { serverDisplayName } from "./lib/server-selection";
import { paneDisplayName } from "./lib/snapshot";
import { ATTENTION_STATUSES } from "./lib/types";
import {
  ErrorView,
  ManageHostsAction,
  abbreviatePath,
  plural,
  shortcuts,
  statusIcon,
  statusTag,
  statusTitle,
  tabTitle,
} from "./lib/ui";

type Scope = "all" | "attention" | "sessions" | "tabs" | "panes" | "agents";

const SCOPE_TITLES: Record<Scope, string> = {
  all: "Everything",
  attention: "Needs Attention",
  sessions: "Sessions",
  tabs: "Tabs",
  panes: "Panes",
  agents: "Agents",
};

export default function Command() {
  const snapshot = useRexSnapshot();
  const [scope, setScope] = useState<Scope>("all");
  const data = snapshot.data;

  if (snapshot.error && !data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;

  const show = (value: Scope) => scope === "all" || scope === value;
  const sessions = data?.sessions || [];
  const tabs = data?.tabs || [];
  const panes = data?.panes || [];
  const agents = data?.agents || [];
  const attention = agents.filter((agent) => ATTENTION_STATUSES.includes(agent.agent_status));
  const agentBlocks = new Set(agents.map((agent) => agent.block_id));
  const plainPanes = panes.filter((pane) => !agentBlocks.has(pane.block_id));
  const listedAgents = scope === "agents" ? agents : agents.filter((agent) => !attention.includes(agent));
  const sessionLabel = (id: string) => sessions.find((session) => session.session_id === id)?.label || id;
  const tabOf = (id: string) => tabs.find((tab) => tab.window_id === id);

  return (
    <List
      isLoading={snapshot.isLoading}
      searchBarPlaceholder={`Search sessions, tabs, panes, agents, paths on ${serverDisplayName(snapshot.server)}…`}
      actions={
        <ActionPanel>
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            shortcut={shortcuts.refresh}
            onAction={snapshot.revalidate}
          />
          <ManageHostsAction />
        </ActionPanel>
      }
      searchBarAccessory={
        <List.Dropdown tooltip="Filter Dashboard" value={scope} onChange={(value) => setScope(value as Scope)}>
          {(Object.keys(SCOPE_TITLES) as Scope[]).map((value) => (
            <List.Dropdown.Item key={value} value={value} title={SCOPE_TITLES[value]} />
          ))}
        </List.Dropdown>
      }
    >
      <List.EmptyView
        icon={Icon.Terminal}
        title={
          snapshot.isLoading
            ? "Loading Rex…"
            : scope === "attention"
              ? "No Agent Needs Attention"
              : `No ${scope === "all" ? "Rex Resources" : SCOPE_TITLES[scope]}`
        }
        description={
          scope === "attention"
            ? "Blocked, failed, and finished agents appear here."
            : "Create a session to get started."
        }
      />

      {(scope === "all" || scope === "attention") && attention.length > 0 ? (
        <List.Section title="Needs Attention" subtitle={`${attention.length}`}>
          {attention.map((agent) => (
            <List.Item
              key={`attention-${agent.block_id}`}
              icon={agentIcon(agent.kind)}
              title={agentName(agent)}
              subtitle={agent.message || abbreviatePath(agent.foreground_cwd || agent.cwd)}
              keywords={[agent.kind, agent.block_id, sessionLabel(agent.session_id), agent.cwd || ""]}
              accessories={[statusTag(agent)]}
              actions={<AgentActions agent={agent} agents={agents} onDone={snapshot.revalidate} />}
            />
          ))}
        </List.Section>
      ) : null}

      {show("sessions") ? (
        <List.Section title="Sessions" subtitle={`${sessions.length}`}>
          {sessions.map((session) => (
            <List.Item
              key={session.session_id}
              icon={session.worktree?.is_linked_worktree ? Icon.Hammer : Icon.Folder}
              title={session.label}
              subtitle={`${plural(session.tab_count, "tab")} · ${plural(session.pane_count, "pane")}`}
              keywords={[
                session.session_id,
                session.cwd || "",
                session.worktree?.repo_name || "",
                session.worktree?.checkout_path || "",
              ]}
              accessories={[
                ...(session.worktree?.is_linked_worktree ? [{ tag: session.worktree.repo_name }] : []),
                ...(session.agent_status
                  ? [{ icon: statusIcon(session.agent_status), tooltip: statusTitle(session.agent_status) }]
                  : []),
                ...(session.focused ? [{ tag: "Focused" }] : []),
              ]}
              actions={<SessionActions session={session} onDone={snapshot.revalidate} />}
            />
          ))}
        </List.Section>
      ) : null}

      {show("tabs") ? (
        <List.Section title="Tabs" subtitle={`${tabs.length}`}>
          {tabs.map((tab) => (
            <List.Item
              key={tab.window_id}
              icon={Icon.AppWindowList}
              title={tabTitle(tab)}
              subtitle={`${sessionLabel(tab.session_id)} · ${plural(tab.pane_count, "pane")}`}
              keywords={[tab.window_id, tab.session_id, sessionLabel(tab.session_id)]}
              accessories={[
                ...(tab.zoomed_block_id ? [{ icon: Icon.Maximize, tooltip: "A pane is zoomed" }] : []),
                ...(tab.agent_status
                  ? [{ icon: statusIcon(tab.agent_status), tooltip: statusTitle(tab.agent_status) }]
                  : []),
                ...(tab.focused ? [{ tag: "Focused" }] : []),
              ]}
              actions={<TabActions tab={tab} onDone={snapshot.revalidate} />}
            />
          ))}
        </List.Section>
      ) : null}

      {show("panes") ? (
        <List.Section title="Panes" subtitle={`${(scope === "panes" ? panes : plainPanes).length}`}>
          {(scope === "panes" ? panes : plainPanes).map((pane) => (
            <List.Item
              key={`pane-${pane.block_id}`}
              icon={Icon.Terminal}
              title={paneDisplayName(pane)}
              subtitle={[sessionLabel(pane.session_id), tabTitle(tabOf(pane.window_id))].join(" › ")}
              keywords={[pane.block_id, pane.cwd || "", pane.foreground_cwd || "", pane.title || ""]}
              accessories={[...(pane.focused ? [{ tag: "Focused" }] : [])]}
              actions={<PaneActions pane={pane} agents={agents} onDone={snapshot.revalidate} />}
            />
          ))}
        </List.Section>
      ) : null}

      {(scope === "all" || scope === "agents") && listedAgents.length > 0 ? (
        <List.Section title="Agents" subtitle={`${listedAgents.length}`}>
          {listedAgents.map((agent) => (
            <List.Item
              key={`agent-${agent.block_id}`}
              icon={agentIcon(agent.kind)}
              title={agentName(agent)}
              subtitle={abbreviatePath(agent.foreground_cwd || agent.cwd) || agent.block_id}
              keywords={[agent.kind, agent.block_id, agent.label, agent.title || "", sessionLabel(agent.session_id)]}
              accessories={[statusTag(agent), ...(agent.focused ? [{ tag: "Focused" }] : [])]}
              actions={<AgentActions agent={agent} agents={agents} onDone={snapshot.revalidate} />}
            />
          ))}
        </List.Section>
      ) : null}

      {!snapshot.isLoading && data && panes.length === 0 ? (
        <List.Section title="Quick Start">
          <List.Item
            icon={Icon.Plus}
            title="Create Your First Session"
            actions={
              <ActionPanel>
                <Action.Push title="Create Session" target={<CreateSessionForm onDone={snapshot.revalidate} />} />
              </ActionPanel>
            }
          />
          <List.Item
            icon={Icon.Person}
            title="Start an Agent"
            actions={
              <ActionPanel>
                <Action.Push title="Start Agent" target={<StartAgentForm onDone={snapshot.revalidate} />} />
              </ActionPanel>
            }
          />
        </List.Section>
      ) : null}
    </List>
  );
}
