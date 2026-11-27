import { homedir } from "node:os";
import {
  Action,
  ActionPanel,
  Color,
  Detail,
  Icon,
  LaunchType,
  Toast,
  launchCommand,
  openExtensionPreferences,
  showToast,
} from "@raycast/api";
import { formatRexError, RexError, unreachableHostOf } from "./rex";
import { serverDisplayName } from "./server-selection";
import { shortcuts } from "./shortcuts";
import type { AgentStatus, BlockedKind, TabInfo } from "./types";
export { shortcuts } from "./shortcuts";

export const REX_DOCS_URL = "https://www.superlogical.com/rex/docs";

export function tabTitle(tab?: Pick<TabInfo, "label" | "number">): string {
  if (!tab) return "Tab";
  return tab.label || `Tab ${tab.number}`;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function abbreviatePath(path?: string, home = homedir()): string | undefined {
  if (!path) return undefined;
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function statusTitle(status?: AgentStatus): string {
  switch (status) {
    case "working":
      return "Working";
    case "blocked":
      return "Needs Attention";
    case "error":
      return "Error";
    case "done":
      return "Done";
    case "idle":
      return "Idle";
    default:
      return "Unknown";
  }
}

export function statusColor(status?: AgentStatus): Color {
  switch (status) {
    case "working":
      return Color.Blue;
    case "blocked":
      return Color.Red;
    case "error":
      return Color.Orange;
    case "done":
      return Color.Green;
    case "idle":
      return Color.SecondaryText;
    default:
      return Color.Yellow;
  }
}

export function statusIconSource(status?: AgentStatus): Icon {
  if (status === "working") return Icon.Bolt;
  if (status === "blocked") return Icon.ExclamationMark;
  if (status === "error") return Icon.XMarkCircle;
  return Icon.CircleFilled;
}

export function statusIcon(status?: AgentStatus): { source: Icon; tintColor: Color } {
  return { source: statusIconSource(status), tintColor: statusColor(status) };
}

export function blockedReason(kind?: BlockedKind): string | undefined {
  if (kind === "permission") return "Waiting for permission";
  if (kind === "question") return "Waiting for an answer";
  if (kind === "auth") return "Waiting for credentials";
  return undefined;
}

export function statusTag(agent: { agent_status: AgentStatus; blocked_kind?: BlockedKind; progress?: number }) {
  const progress = agent.agent_status === "working" && typeof agent.progress === "number" ? ` ${agent.progress}%` : "";
  return {
    tag: { value: `${statusTitle(agent.agent_status)}${progress}`, color: statusColor(agent.agent_status) },
    tooltip:
      agent.agent_status === "blocked"
        ? [statusTitle("blocked"), blockedReason(agent.blocked_kind)].filter(Boolean).join(" · ")
        : statusTitle(agent.agent_status),
  };
}

export async function runAction(
  title: string,
  action: () => Promise<void | string>,
  options: { success?: string; onSuccess?: () => void | Promise<void> } = {},
): Promise<boolean> {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    const message = await action();
    await options.onSuccess?.();
    toast.style = Toast.Style.Success;
    toast.title = options.success || title.replace(/^\w+ing\b/, "Done");
    if (typeof message === "string") toast.message = message;
    return true;
  } catch (error) {
    const formatted = formatRexError(error);
    toast.style = Toast.Style.Failure;
    toast.title = formatted.title;
    toast.message = formatted.message;
    return false;
  }
}

export function openHosts() {
  return launchCommand({ name: "hosts", type: LaunchType.UserInitiated });
}

export function ManageHostsAction({ title = "Manage Hosts…" }: { title?: string }) {
  return <Action title={title} icon={Icon.Network} shortcut={shortcuts.manageHosts} onAction={openHosts} />;
}

export function UtilityActions({ onRefresh }: { onRefresh?: () => void | Promise<void> }) {
  return (
    <ActionPanel.Section>
      {onRefresh ? (
        <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={shortcuts.refresh} onAction={onRefresh} />
      ) : null}
      <ManageHostsAction />
      <Action title="Open Extension Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
      <Action.OpenInBrowser title="Open Rex Documentation" url={REX_DOCS_URL} />
    </ActionPanel.Section>
  );
}

function HostUnreachableView({ host, detail, onRetry }: { host: string; detail?: string; onRetry?: () => void }) {
  return (
    <Detail
      markdown={`# Host “${serverDisplayName(host)}” is unreachable\n\n${detail ?? ""}\n\nRaycast keeps controlling this host until you choose another one.`}
      actions={
        <ActionPanel>
          <ManageHostsAction title="Choose Another Host" />
          {onRetry ? (
            <Action title="Try Again" icon={Icon.ArrowClockwise} shortcut={shortcuts.refresh} onAction={onRetry} />
          ) : null}
          <Action title="Open Extension Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
        </ActionPanel>
      }
    />
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const host = unreachableHostOf(error);
  if (host) return <HostUnreachableView host={host} detail={(error as RexError).detail} onRetry={onRetry} />;
  const formatted = formatRexError(error);
  const notRunning = error instanceof RexError && error.code === "server_not_running";
  const markdown = `# ${formatted.title}\n\n${formatted.message || "Make sure Rex is installed and its server is running."}`;
  return (
    <Detail
      markdown={markdown}
      actions={
        <ActionPanel>
          {onRetry ? <Action title="Try Again" icon={Icon.ArrowClockwise} onAction={onRetry} /> : null}
          {notRunning ? (
            <Action
              title="Open Rex"
              icon={Icon.Terminal}
              onAction={() => launchCommand({ name: "open-rex", type: LaunchType.UserInitiated })}
            />
          ) : null}
          <ManageHostsAction />
          <Action title="Open Extension Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
          <Action.OpenInBrowser title="Open Rex Documentation" url={REX_DOCS_URL} />
        </ActionPanel>
      }
    />
  );
}
