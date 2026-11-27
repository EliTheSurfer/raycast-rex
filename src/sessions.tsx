import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { SessionActions } from "./components/resource-actions";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { moveSessionArgs } from "./lib/operations";
import { runRex } from "./lib/rex";
import { serverDisplayName } from "./lib/server-selection";
import type { SessionInfo } from "./lib/types";
import {
  ErrorView,
  ManageHostsAction,
  abbreviatePath,
  plural,
  runAction,
  shortcuts,
  statusIcon,
  statusTitle,
} from "./lib/ui";

export default function Command() {
  const snapshot = useRexSnapshot();
  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;
  const sessions = snapshot.data?.sessions || [];

  function move(session: SessionInfo, direction: "up" | "down") {
    return runAction(
      `Moving session ${direction}`,
      () => runRex(moveSessionArgs(session, direction)).then(() => undefined),
      {
        success: direction === "up" ? "Session Moved Up" : "Session Moved Down",
        onSuccess: snapshot.revalidate,
      },
    );
  }

  return (
    <List
      isLoading={snapshot.isLoading}
      searchBarPlaceholder={`Search sessions on ${serverDisplayName(snapshot.server)}…`}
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
    >
      <List.EmptyView icon={Icon.Terminal} title="No Sessions" description="Create a session to get started." />
      {sessions.map((session, index) => (
        <List.Item
          key={session.session_id}
          icon={session.worktree?.is_linked_worktree ? Icon.Hammer : Icon.Folder}
          title={session.label}
          subtitle={[plural(session.tab_count, "tab"), plural(session.pane_count, "pane"), abbreviatePath(session.cwd)]
            .filter(Boolean)
            .join(" · ")}
          keywords={[session.session_id, session.cwd || ""]}
          accessories={[
            ...(session.agent_status
              ? [{ icon: statusIcon(session.agent_status), tooltip: statusTitle(session.agent_status) }]
              : []),
            ...(session.focused ? [{ tag: "Focused" }] : []),
          ]}
          actions={
            <SessionActions
              session={session}
              onDone={snapshot.revalidate}
              extra={
                <>
                  {index > 0 ? (
                    <Action
                      title="Move up"
                      icon={Icon.ArrowUp}
                      shortcut={shortcuts.moveUp}
                      onAction={() => move(session, "up")}
                    />
                  ) : null}
                  {index < sessions.length - 1 ? (
                    <Action
                      title="Move Down"
                      icon={Icon.ArrowDown}
                      shortcut={shortcuts.moveDown}
                      onAction={() => move(session, "down")}
                    />
                  ) : null}
                </>
              }
            />
          }
        />
      ))}
    </List>
  );
}
