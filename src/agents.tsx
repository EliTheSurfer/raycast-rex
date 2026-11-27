import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useState } from "react";
import { AgentActions } from "./components/resource-actions";
import { StartAgentForm } from "./components/start-agent-form";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { agentIcon } from "./lib/agent-appearance";
import { agentName, agentTitle } from "./lib/agents";
import { serverDisplayName } from "./lib/server-selection";
import { ATTENTION_STATUSES, type AgentInfo, type AgentStatus, type RexSnapshot } from "./lib/types";
import {
  ErrorView,
  ManageHostsAction,
  abbreviatePath,
  blockedReason,
  shortcuts,
  statusIcon,
  statusTag,
  statusTitle,
  tabTitle,
} from "./lib/ui";

type Filter = "all" | "attention" | AgentStatus;

function matches(agent: AgentInfo, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "attention") return ATTENTION_STATUSES.includes(agent.agent_status);
  return agent.agent_status === filter;
}

function location(agent: AgentInfo, snapshot?: RexSnapshot): string {
  const session = snapshot?.sessions.find((item) => item.session_id === agent.session_id);
  const tab = snapshot?.tabs.find((item) => item.window_id === agent.window_id);
  return `${session?.label || agent.session_id} › ${tabTitle(tab)}`;
}

function AgentDetail({ agent, snapshot }: { agent: AgentInfo; snapshot?: RexSnapshot }) {
  const tasks = agent.tasks
    .map(
      (task) => `- **${statusTitle(task.state)}** ${task.title || task.id}${task.message ? ` — ${task.message}` : ""}`,
    )
    .join("\n");
  const markdown = [
    `## ${agentName(agent)}`,
    agent.message ? `> ${agent.message}` : "",
    tasks ? `### Tasks\n\n${tasks}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return (
    <List.Item.Detail
      markdown={markdown}
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.TagList title="Status">
            <List.Item.Detail.Metadata.TagList.Item
              text={statusTitle(agent.agent_status)}
              color={statusIcon(agent.agent_status).tintColor}
            />
          </List.Item.Detail.Metadata.TagList>
          {agent.agent_status === "blocked" && blockedReason(agent.blocked_kind) ? (
            <List.Item.Detail.Metadata.Label title="Waiting For" text={blockedReason(agent.blocked_kind)} />
          ) : null}
          {typeof agent.progress === "number" ? (
            <List.Item.Detail.Metadata.Label title="Progress" text={`${agent.progress}%`} />
          ) : null}
          {agent.status_title ? <List.Item.Detail.Metadata.Label title="Task" text={agent.status_title} /> : null}
          <List.Item.Detail.Metadata.Label title="Agent" text={agentTitle(agent.kind)} icon={agentIcon(agent.kind)} />
          <List.Item.Detail.Metadata.Label title="Location" text={location(agent, snapshot)} />
          {agent.foreground_cwd || agent.cwd ? (
            <List.Item.Detail.Metadata.Label
              title="Directory"
              text={abbreviatePath(agent.foreground_cwd || agent.cwd)}
            />
          ) : null}
          {agent.updated_at ? (
            <List.Item.Detail.Metadata.Label title="Updated" text={new Date(agent.updated_at).toLocaleString()} />
          ) : null}
          <List.Item.Detail.Metadata.Label title="Subagents and Tasks" text={String(agent.tasks.length)} />
        </List.Item.Detail.Metadata>
      }
    />
  );
}

export default function Command() {
  const snapshot = useRexSnapshot();
  const [filter, setFilter] = useState<Filter>("all");
  const [showDetail, setShowDetail] = useState(false);
  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;
  const allAgents = snapshot.data?.agents || [];
  const agents = allAgents.filter((agent) => matches(agent, filter));

  const toggleDetail = (
    <Action
      title={showDetail ? "Hide Details" : "Show Details"}
      icon={Icon.Sidebar}
      shortcut={shortcuts.toggleDetail}
      onAction={() => setShowDetail((value) => !value)}
    />
  );

  return (
    <List
      isLoading={snapshot.isLoading}
      isShowingDetail={showDetail && agents.length > 0}
      searchBarPlaceholder={`Search agents, names, projects, paths on ${serverDisplayName(snapshot.server)}…`}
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
        <List.Dropdown tooltip="Filter Agents" value={filter} onChange={(value) => setFilter(value as Filter)}>
          <List.Dropdown.Item value="all" title="All Agents" />
          <List.Dropdown.Item value="attention" title="Needs Attention" icon={statusIcon("blocked")} />
          <List.Dropdown.Item value="error" title="Error" icon={statusIcon("error")} />
          <List.Dropdown.Item value="done" title="Done" icon={statusIcon("done")} />
          <List.Dropdown.Item value="working" title="Working" icon={statusIcon("working")} />
          <List.Dropdown.Item value="idle" title="Idle" icon={statusIcon("idle")} />
          <List.Dropdown.Item value="unknown" title="Unknown" icon={statusIcon("unknown")} />
        </List.Dropdown>
      }
    >
      <List.EmptyView
        icon={Icon.Person}
        title={
          snapshot.isLoading
            ? "Loading Agents…"
            : filter === "all"
              ? "No Live Agents"
              : filter === "attention"
                ? "No Agent Needs Attention"
                : `No ${statusTitle(filter)} Agents`
        }
        description={filter === "all" ? "Start a coding agent in a Rex pane." : "Choose another status filter."}
      />
      {agents.map((agent) => (
        <List.Item
          key={agent.block_id}
          icon={agentIcon(agent.kind)}
          title={agentName(agent)}
          subtitle={showDetail ? undefined : location(agent, snapshot.data)}
          keywords={[
            agent.kind,
            agent.block_id,
            agent.label,
            agent.foreground_cwd || "",
            agent.cwd || "",
            agent.title || "",
          ]}
          accessories={[statusTag(agent), ...(agent.focused && !showDetail ? [{ tag: "Focused" }] : [])]}
          detail={<AgentDetail agent={agent} snapshot={snapshot.data} />}
          actions={<AgentActions agent={agent} agents={allAgents} onDone={snapshot.revalidate} extra={toggleDetail} />}
        />
      ))}
      {filter === "all" && !snapshot.isLoading ? (
        <List.Section title={agents.length > 0 ? "Actions" : "Get Started"}>
          <List.Item
            icon={Icon.Play}
            title={agents.length > 0 ? "Start Another Agent" : "Start Your First Agent"}
            actions={
              <ActionPanel>
                <Action.Push
                  title="Start Agent"
                  icon={Icon.Play}
                  target={<StartAgentForm onDone={snapshot.revalidate} />}
                />
                <Action
                  title="Refresh"
                  icon={Icon.ArrowClockwise}
                  shortcut={shortcuts.refresh}
                  onAction={snapshot.revalidate}
                />
                <ManageHostsAction />
              </ActionPanel>
            }
          />
        </List.Section>
      ) : null}
    </List>
  );
}
