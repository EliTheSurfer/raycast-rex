import { Action, ActionPanel, Alert, Icon, List, confirmAlert } from "@raycast/api";
import { CreateWorktreeForm } from "./components/create-worktree-form";
import { focusAndReveal } from "./components/resource-actions";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { closeResource } from "./lib/operations";
import type { SessionInfo } from "./lib/types";
import { ErrorView, UtilityActions, runAction, shortcuts } from "./lib/ui";
import { removeWorktree } from "./lib/worktrees";

export default function Command() {
  const snapshot = useRexSnapshot();
  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;
  const worktrees = (snapshot.data?.sessions || []).filter((session) => session.worktree?.is_linked_worktree);

  async function remove(session: SessionInfo, force: boolean) {
    const worktree = session.worktree;
    if (!worktree) return;
    if (
      !(await confirmAlert({
        title: `${force ? "Force remove" : "Remove"} worktree “${session.label}”?`,
        message: force
          ? "This removes the checkout even if Git reports uncommitted changes, then closes its session. The branch is not deleted."
          : "Git removes the checkout, then its session is closed. The branch is not deleted.",
        primaryAction: {
          title: force ? "Force Remove Worktree" : "Remove Worktree",
          style: Alert.ActionStyle.Destructive,
        },
      }))
    )
      return;
    await runAction(
      "Removing worktree",
      () =>
        removeWorktree({
          repoRoot: worktree.repo_root,
          path: worktree.checkout_path,
          force,
          killSession: () => closeResource("session", session.session_id, session.session_id),
        }),
      { success: "Worktree Removed", onSuccess: snapshot.revalidate },
    );
  }

  return (
    <List isLoading={snapshot.isLoading} searchBarPlaceholder="Search branches and worktree paths…">
      <List.EmptyView
        icon={Icon.Hammer}
        title="No Open Worktrees"
        description="Create a worktree from any Rex session backed by a Git repository."
      />
      {worktrees.map((session) => (
        <List.Item
          key={session.session_id}
          icon={Icon.Hammer}
          title={session.label}
          subtitle={session.worktree?.checkout_path}
          keywords={[
            session.session_id,
            session.worktree?.repo_name || "",
            session.worktree?.repo_root || "",
            session.worktree?.checkout_path || "",
          ]}
          accessories={[
            ...(session.worktree?.repo_name ? [{ tag: session.worktree.repo_name }] : []),
            ...(session.focused ? [{ tag: "Focused" }] : []),
          ]}
          actions={
            <ActionPanel>
              <Action
                title="Focus Worktree"
                icon={Icon.BullsEye}
                onAction={() =>
                  focusAndReveal(
                    "worktree",
                    session.session_id,
                    undefined,
                    session.active_window_id,
                    snapshot.revalidate,
                  )
                }
              />
              <Action.Push
                title="Create Another Worktree"
                icon={Icon.Plus}
                shortcut={shortcuts.create}
                target={<CreateWorktreeForm initialSessionId={session.session_id} onDone={snapshot.revalidate} />}
              />
              {session.worktree?.checkout_path ? (
                <Action.ShowInFinder path={session.worktree.checkout_path} shortcut={shortcuts.copyPath} />
              ) : null}
              {session.worktree?.repo_root ? (
                <Action.CopyToClipboard
                  title="Copy Repository Root"
                  content={session.worktree.repo_root}
                  shortcut={shortcuts.copyId}
                />
              ) : null}
              <Action
                title="Remove Worktree"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={shortcuts.delete}
                onAction={() => remove(session, false)}
              />
              <Action
                title="Force Remove Worktree"
                icon={Icon.ExclamationMark}
                style={Action.Style.Destructive}
                onAction={() => remove(session, true)}
              />
              <UtilityActions onRefresh={snapshot.revalidate} />
            </ActionPanel>
          }
        />
      ))}
      {!snapshot.isLoading && worktrees.length === 0 ? (
        <List.Section title="Get Started">
          <List.Item
            icon={Icon.Plus}
            title="Create Your First Worktree"
            actions={
              <ActionPanel>
                <Action.Push
                  title="Create Worktree"
                  icon={Icon.Plus}
                  target={<CreateWorktreeForm onDone={snapshot.revalidate} />}
                />
              </ActionPanel>
            }
          />
        </List.Section>
      ) : null}
    </List>
  );
}
