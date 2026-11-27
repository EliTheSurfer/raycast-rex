import {
  Icon,
  Keyboard,
  LaunchType,
  MenuBarExtra,
  launchCommand,
  openExtensionPreferences,
  showHUD,
} from "@raycast/api";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { agentIcon } from "./lib/agent-appearance";
import { agentName } from "./lib/agents";
import { menuBarModel } from "./lib/menu-bar-model";
import { focusResource } from "./lib/operations";
import { getRexPreferences } from "./lib/preferences";
import { formatRexError, unreachableHostOf } from "./lib/rex";
import { openRexApp } from "./lib/reveal";
import { serverDisplayName } from "./lib/server-selection";
import type { AgentInfo, RexSnapshot } from "./lib/types";
import { statusIcon, statusTitle, tabTitle } from "./lib/ui";

function agentLocation(agent: AgentInfo, snapshot: RexSnapshot): string {
  const session = snapshot.sessions.find((item) => item.session_id === agent.session_id);
  const tab = snapshot.tabs.find((item) => item.window_id === agent.window_id);
  return [session?.label, tab ? tabTitle(tab) : undefined].filter(Boolean).join(" › ") || agent.block_id;
}

async function reportFailure(error: unknown): Promise<void> {
  const formatted = formatRexError(error);
  await showHUD(formatted.message ? `${formatted.title}: ${formatted.message}` : formatted.title).catch(
    () => undefined,
  );
}

async function focusAgent(agent: AgentInfo): Promise<void> {
  try {
    await focusResource(agent.session_id, agent.block_id, { windowId: agent.window_id });
  } catch (error) {
    await reportFailure(error);
  }
}

async function openRex(): Promise<void> {
  try {
    await openRexApp();
  } catch (error) {
    await reportFailure(error);
  }
}

function open(name: string) {
  return () => void launchCommand({ name, type: LaunchType.UserInitiated }).catch(reportFailure);
}

function AgentItem({ agent, snapshot }: { agent: AgentInfo; snapshot: RexSnapshot }) {
  return (
    <MenuBarExtra.Item
      icon={agentIcon(agent.kind)}
      title={agentName(agent)}
      subtitle={agentLocation(agent, snapshot)}
      tooltip={[statusTitle(agent.agent_status), agent.message, agentLocation(agent, snapshot)]
        .filter(Boolean)
        .join(" · ")}
      onAction={() => void focusAgent(agent)}
    />
  );
}

export default function Command() {
  const snapshot = useRexSnapshot();
  const data = snapshot.data;
  const model = menuBarModel(data?.agents || [], getRexPreferences().showIdleInMenuBar !== false);
  const server = serverDisplayName(snapshot.server);
  const unreachable = unreachableHostOf(snapshot.error);

  if (!model.visible && !snapshot.error) return null;

  return (
    <MenuBarExtra
      isLoading={snapshot.isLoading}
      icon={model.leading ? statusIcon(model.leading) : Icon.Terminal}
      title={model.leadingCount ? String(model.leadingCount) : undefined}
      tooltip={
        unreachable
          ? `Rex · Host “${server}” is unreachable`
          : snapshot.error
            ? "Rex is unavailable"
            : model.tooltip(server)
      }
    >
      {snapshot.error ? (
        <MenuBarExtra.Item
          title={unreachable ? `Host “${server}” Unreachable — Manage Hosts…` : "Rex Unavailable — Open Rex"}
          icon={Icon.ExclamationMark}
          onAction={unreachable ? open("hosts") : () => void openRex()}
        />
      ) : null}

      {data
        ? model.groups.map(({ status, agents }) => (
            <MenuBarExtra.Section key={status} title={`${statusTitle(status)} (${agents.length})`}>
              {agents.map((agent) => (
                <AgentItem key={agent.block_id} agent={agent} snapshot={data} />
              ))}
            </MenuBarExtra.Section>
          ))
        : null}

      {data && model.idle.length > 0 ? (
        <MenuBarExtra.Section>
          <MenuBarExtra.Submenu title={`Idle (${model.idle.length})…`} icon={statusIcon("idle")}>
            {model.idle.map((agent) => (
              <AgentItem key={agent.block_id} agent={agent} snapshot={data} />
            ))}
          </MenuBarExtra.Submenu>
        </MenuBarExtra.Section>
      ) : null}

      {data && !snapshot.error && model.total === 0 ? (
        <MenuBarExtra.Section>
          <MenuBarExtra.Item title="No Live Agents" icon={Icon.Circle} />
        </MenuBarExtra.Section>
      ) : null}

      <MenuBarExtra.Section>
        <MenuBarExtra.Item
          title="Dashboard"
          icon={Icon.List}
          shortcut={Keyboard.Shortcut.Common.Open}
          onAction={open("dashboard")}
        />
        <MenuBarExtra.Item
          title="Start Agent"
          icon={Icon.Person}
          shortcut={Keyboard.Shortcut.Common.New}
          onAction={open("start-agent")}
        />
        <MenuBarExtra.Item
          title="Prompt Agent"
          icon={Icon.Message}
          shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
          onAction={open("prompt-agent")}
        />
        <MenuBarExtra.Item
          title="Open Rex"
          icon={Icon.Terminal}
          shortcut={{ modifiers: ["cmd"], key: "t" }}
          onAction={() => void openRex()}
        />
        <MenuBarExtra.Item
          title="Refresh"
          icon={Icon.ArrowClockwise}
          shortcut={Keyboard.Shortcut.Common.Refresh}
          onAction={() => void snapshot.revalidate()}
        />
        <MenuBarExtra.Item title="Manage Hosts…" icon={Icon.Network} onAction={open("hosts")} />
        <MenuBarExtra.Item title="Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
      </MenuBarExtra.Section>
    </MenuBarExtra>
  );
}
