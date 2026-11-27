import { Action, ActionPanel, Alert, Icon, closeMainWindow, confirmAlert } from "@raycast/api";
import type { ReactNode } from "react";
import { agentName } from "../lib/agents";
import { closeResource, focusResource, sendKeys, toggleZoom, type ResourceKind } from "../lib/operations";
import { paneDisplayName } from "../lib/snapshot";
import type { AgentInfo, PaneInfo, SessionInfo, TabInfo } from "../lib/types";
import { UtilityActions, runAction, shortcuts, tabTitle } from "../lib/ui";
import { CreateSessionForm } from "./create-session-form";
import { CreateWorktreeForm } from "./create-worktree-form";
import { PaneOutput } from "./pane-output";
import { PromptAgentForm } from "./prompt-agent-form";
import { CreateTabForm, RenameForm, RunCommandForm, SplitPaneForm } from "./resource-forms";
import { StartAgentForm } from "./start-agent-form";

type Done = () => void | Promise<void>;

function capitalize(value: string): string {
  return `${value[0].toUpperCase()}${value.slice(1)}`;
}

export async function focusAndReveal(
  noun: ResourceKind | "agent" | "worktree",
  sessionId: string,
  target: string | undefined,
  windowId: string | undefined,
  onDone?: Done,
) {
  let shouldClose = false;
  const succeeded = await runAction(
    `Focusing ${noun}`,
    async () => {
      shouldClose = await focusResource(sessionId, target, { windowId });
    },
    { success: `${capitalize(noun)} Focused` },
  );
  if (!succeeded) return;
  if (shouldClose) {
    void onDone?.();
    await closeMainWindow({ clearRootSearch: true });
  } else {
    await onDone?.();
  }
}

export async function confirmClose(kind: ResourceKind, sessionId: string, id: string, label: string, onDone?: Done) {
  const confirmed = await confirmAlert({
    title: `Close ${kind} “${label}”?`,
    message:
      kind === "session"
        ? "All of its tabs, panes, and running processes will be stopped."
        : "Its running processes will be stopped.",
    primaryAction: { title: `Close ${capitalize(kind)}`, style: Alert.ActionStyle.Destructive },
  });
  if (!confirmed) return;
  await runAction(`Closing ${kind}`, () => closeResource(kind, sessionId, id), {
    success: `${capitalize(kind)} Closed`,
    onSuccess: onDone,
  });
}

function KeyActions({ pane, agent }: { pane: PaneInfo; agent?: boolean }) {
  const keys: [string, string][] = agent
    ? [
        ["Enter", "enter"],
        ["Tab", "tab"],
        ["Shift Tab", "shift+tab"],
        ["Arrow Up", "up"],
        ["Arrow Down", "down"],
        ["Arrow Left", "left"],
        ["Arrow Right", "right"],
      ]
    : [
        ["Enter", "enter"],
        ["Escape", "escape"],
        ["Tab", "tab"],
        ["Shift Tab", "shift+tab"],
        ["Control C", "ctrl+c"],
        ["Arrow Up", "up"],
        ["Arrow Down", "down"],
        ["Arrow Left", "left"],
        ["Arrow Right", "right"],
      ];
  return (
    <ActionPanel.Submenu title="Send Key…" icon={Icon.Keyboard}>
      {keys.map(([title, key]) => (
        <Action
          key={key}
          title={`Send ${title}`}
          onAction={() =>
            runAction(`Sending ${title}`, () => sendKeys(pane.session_id, pane.block_id, [key]), {
              success: `${title} Sent`,
            })
          }
        />
      ))}
    </ActionPanel.Submenu>
  );
}

function ShowInFinder({ path }: { path?: string }) {
  return path ? <Action.ShowInFinder path={path} shortcut={shortcuts.copyPath} /> : null;
}

export function AgentActions({
  agent,
  agents,
  onDone,
  extra,
}: {
  agent: AgentInfo;
  agents: AgentInfo[];
  onDone?: Done;
  extra?: ReactNode;
}) {
  const name = agentName(agent);
  return (
    <ActionPanel>
      <Action
        title="Focus Agent"
        icon={Icon.BullsEye}
        onAction={() => focusAndReveal("agent", agent.session_id, agent.block_id, agent.window_id, onDone)}
      />
      <Action.Push
        title="Prompt Agent"
        icon={Icon.Message}
        shortcut={shortcuts.prompt}
        target={<PromptAgentForm agents={agents} initialAgentId={agent.block_id} onSent={onDone} />}
      />
      <Action.Push
        title="View Live Output"
        icon={Icon.Eye}
        shortcut={shortcuts.output}
        target={<PaneOutput sessionId={agent.session_id} blockId={agent.block_id} title={name} />}
      />
      {extra}
      <ActionPanel.Section title="Control">
        <Action
          title="Interrupt Agent"
          icon={Icon.Stop}
          shortcut={shortcuts.interrupt}
          onAction={() =>
            runAction("Interrupting agent", () => sendKeys(agent.session_id, agent.block_id, ["ctrl+c"]), {
              success: "Interrupt Sent",
              onSuccess: onDone,
            })
          }
        />
        <Action
          title="Send Escape"
          icon={Icon.XMarkCircle}
          shortcut={shortcuts.escape}
          onAction={() =>
            runAction("Sending Escape", () => sendKeys(agent.session_id, agent.block_id, ["escape"]), {
              success: "Escape Sent",
              onSuccess: onDone,
            })
          }
        />
        <KeyActions pane={agent} agent />
      </ActionPanel.Section>
      <ActionPanel.Section title="Manage">
        <Action.Push
          title="Rename Agent"
          icon={Icon.Pencil}
          shortcut={shortcuts.rename}
          target={
            <RenameForm
              kind="pane"
              noun="agent"
              sessionId={agent.session_id}
              id={agent.block_id}
              currentName={name}
              onDone={onDone}
            />
          }
        />
        <Action.CopyToClipboard title="Copy Pane ID" content={agent.block_id} shortcut={shortcuts.copyId} />
        <ShowInFinder path={agent.foreground_cwd || agent.cwd} />
        <Action
          title="Close Pane"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={shortcuts.delete}
          onAction={() => confirmClose("pane", agent.session_id, agent.block_id, name, onDone)}
        />
      </ActionPanel.Section>
      <UtilityActions onRefresh={onDone} />
    </ActionPanel>
  );
}

export function SessionActions({ session, onDone, extra }: { session: SessionInfo; onDone?: Done; extra?: ReactNode }) {
  const path = session.worktree?.checkout_path || session.cwd;
  return (
    <ActionPanel>
      <Action
        title="Focus Session"
        icon={Icon.BullsEye}
        onAction={() => focusAndReveal("session", session.session_id, undefined, session.active_window_id, onDone)}
      />
      <ActionPanel.Section title="Create">
        <Action.Push
          title="Create Tab"
          icon={Icon.Plus}
          shortcut={shortcuts.create}
          target={<CreateTabForm sessionId={session.session_id} defaultCwd={session.cwd} onDone={onDone} />}
        />
        <Action.Push
          title="Create Session"
          icon={Icon.Folder}
          shortcut={shortcuts.createSession}
          target={<CreateSessionForm onDone={onDone} />}
        />
        <Action.Push
          title="Create Git Worktree"
          icon={Icon.Hammer}
          shortcut={shortcuts.createWorktree}
          target={<CreateWorktreeForm initialSessionId={session.session_id} onDone={onDone} />}
        />
      </ActionPanel.Section>
      <ActionPanel.Section title="Manage">
        <Action.Push
          title="Rename Session"
          icon={Icon.Pencil}
          shortcut={shortcuts.rename}
          target={
            <RenameForm
              kind="session"
              sessionId={session.session_id}
              id={session.session_id}
              currentName={session.label}
              onDone={onDone}
            />
          }
        />
        {extra}
        <Action.CopyToClipboard title="Copy Session ID" content={session.session_id} shortcut={shortcuts.copyId} />
        <ShowInFinder path={path} />
        <Action
          title="Close Session"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={shortcuts.delete}
          onAction={() => confirmClose("session", session.session_id, session.session_id, session.label, onDone)}
        />
      </ActionPanel.Section>
      <UtilityActions onRefresh={onDone} />
    </ActionPanel>
  );
}

export function TabActions({ tab, onDone }: { tab: TabInfo; onDone?: Done }) {
  const title = tabTitle(tab);
  return (
    <ActionPanel>
      <Action
        title="Focus Tab"
        icon={Icon.BullsEye}
        onAction={() => focusAndReveal("tab", tab.session_id, tab.window_id, tab.window_id, onDone)}
      />
      <Action.Push
        title="Rename Tab"
        icon={Icon.Pencil}
        shortcut={shortcuts.rename}
        target={
          <RenameForm
            kind="tab"
            sessionId={tab.session_id}
            id={tab.window_id}
            currentName={tab.label}
            onDone={onDone}
          />
        }
      />
      <Action.CopyToClipboard title="Copy Tab ID" content={tab.window_id} shortcut={shortcuts.copyId} />
      <Action
        title="Close Tab"
        icon={Icon.Trash}
        style={Action.Style.Destructive}
        shortcut={shortcuts.delete}
        onAction={() => confirmClose("tab", tab.session_id, tab.window_id, title, onDone)}
      />
      <UtilityActions onRefresh={onDone} />
    </ActionPanel>
  );
}

export function PaneActions({ pane, agents, onDone }: { pane: PaneInfo; agents: AgentInfo[]; onDone?: Done }) {
  const agent = agents.find((candidate) => candidate.block_id === pane.block_id);
  if (agent) return <AgentActions agent={agent} agents={agents} onDone={onDone} />;
  const label = paneDisplayName(pane);
  const cwd = pane.foreground_cwd || pane.cwd;

  return (
    <ActionPanel>
      <Action
        title="Focus Pane"
        icon={Icon.BullsEye}
        onAction={() => focusAndReveal("pane", pane.session_id, pane.block_id, pane.window_id, onDone)}
      />
      <Action.Push
        title="View Live Output"
        icon={Icon.Eye}
        shortcut={shortcuts.output}
        target={<PaneOutput sessionId={pane.session_id} blockId={pane.block_id} title={label} />}
      />
      <Action.Push
        title="Run Command"
        icon={Icon.Terminal}
        shortcut={shortcuts.runCommand}
        target={<RunCommandForm sessionId={pane.session_id} blockId={pane.block_id} onDone={onDone} />}
      />
      <Action.Push
        title="Start Agent"
        icon={Icon.Person}
        shortcut={shortcuts.startAgent}
        target={<StartAgentForm initialPaneId={pane.block_id} onDone={onDone} />}
      />
      <ActionPanel.Section title="Layout">
        <Action.Push
          title="Split Pane"
          icon={Icon.Sidebar}
          shortcut={shortcuts.split}
          target={
            <SplitPaneForm sessionId={pane.session_id} blockId={pane.block_id} defaultCwd={cwd} onDone={onDone} />
          }
        />
        <Action
          title="Toggle Zoom"
          icon={Icon.Maximize}
          shortcut={shortcuts.zoom}
          onAction={() =>
            runAction("Toggling pane zoom", () => toggleZoom(pane.session_id, pane.block_id), {
              success: "Pane Zoom Toggled",
              onSuccess: onDone,
            })
          }
        />
        <KeyActions pane={pane} />
      </ActionPanel.Section>
      <ActionPanel.Section title="Manage">
        <Action.Push
          title="Rename Pane"
          icon={Icon.Pencil}
          shortcut={shortcuts.rename}
          target={
            <RenameForm
              kind="pane"
              sessionId={pane.session_id}
              id={pane.block_id}
              currentName={pane.label === "shell" ? "" : pane.label}
              onDone={onDone}
            />
          }
        />
        <Action.CopyToClipboard title="Copy Pane ID" content={pane.block_id} shortcut={shortcuts.copyId} />
        <ShowInFinder path={cwd} />
        <Action
          title="Close Pane"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={shortcuts.delete}
          onAction={() => confirmClose("pane", pane.session_id, pane.block_id, label, onDone)}
        />
      </ActionPanel.Section>
      <UtilityActions onRefresh={onDone} />
    </ActionPanel>
  );
}
