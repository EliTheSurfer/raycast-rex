import { Action, ActionPanel, Form, Icon, List, Toast, closeMainWindow, showToast, useNavigation } from "@raycast/api";
import { useState } from "react";
import { useRexSnapshot } from "../hooks/use-rex-snapshot";
import { createSession } from "../lib/operations";
import { getWorktreeDirectoryTemplate } from "../lib/preferences";
import { expandHome, RexError } from "../lib/rex";
import { revealInRex } from "../lib/reveal";
import { abbreviatePath, ErrorView, runAction } from "../lib/ui";
import { addWorktree, worktreePath } from "../lib/worktrees";

export function CreateWorktreeForm({
  initialSessionId,
  onDone,
}: {
  initialSessionId?: string;
  onDone?: () => void | Promise<void>;
}) {
  const snapshot = useRexSnapshot();
  const { pop } = useNavigation();
  const [sessionId, setSessionId] = useState(initialSessionId || "");
  const [branch, setBranch] = useState("");
  const [base, setBase] = useState("");
  const [path, setPath] = useState("");
  const [label, setLabel] = useState("");
  const [focus, setFocus] = useState(true);
  const [branchError, setBranchError] = useState<string>();

  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;
  const sources = (snapshot.data?.sessions || []).filter((session) => session.worktree);
  const selected =
    sources.find((session) => session.session_id === sessionId) ??
    sources.find((session) => session.session_id === initialSessionId) ??
    sources[0];
  const repo = selected?.worktree;
  const defaultPath = repo && branch.trim() ? worktreePath(getWorktreeDirectoryTemplate(), repo.repo_name, branch) : "";

  async function submit() {
    const branchName = branch.trim();
    if (!branchName) {
      setBranchError("Enter a branch name.");
      return;
    }
    if (!repo) {
      await showToast({ style: Toast.Style.Failure, title: "Choose a source session" });
      return;
    }
    const checkout = path.trim() ? expandHome(path.trim()) : defaultPath;
    let shouldClose = false;
    const success = await runAction(
      "Creating worktree",
      async () => {
        await addWorktree({ repoRoot: repo.repo_root, branch: branchName, path: checkout, base });
        try {
          const created = await createSession({ label: label.trim() || branchName, cwd: checkout });
          if (focus) shouldClose = await revealInRex(created.session_id).catch(() => false);
        } catch (error) {
          throw new RexError(
            "Worktree created, but its session could not be opened",
            "command_failed",
            `The worktree is at ${checkout}. ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
      { success: "Worktree Created", onSuccess: onDone },
    );
    if (!success) return;
    if (shouldClose) await closeMainWindow({ clearRootSearch: true });
    else pop();
  }

  if (!snapshot.isLoading && sources.length === 0) {
    return (
      <List>
        <List.EmptyView
          icon={Icon.Folder}
          title="No Source Session"
          description="Create a session for a Git repository first."
        />
      </List>
    );
  }

  return (
    <Form
      navigationTitle="Create Git Worktree"
      isLoading={snapshot.isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Worktree" icon={Icon.Hammer} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="session" title="Source Session" value={selected?.session_id ?? ""} onChange={setSessionId}>
        {sources.map((session) => (
          <Form.Dropdown.Item
            key={session.session_id}
            value={session.session_id}
            title={`${session.label} — ${session.worktree?.repo_name}`}
          />
        ))}
      </Form.Dropdown>
      <Form.TextField
        id="branch"
        title="Branch"
        placeholder="feature/raycast"
        value={branch}
        onChange={(value) => {
          setBranch(value);
          setBranchError(undefined);
        }}
        error={branchError}
        autoFocus
      />
      <Form.TextField id="base" title="Base Ref" placeholder="HEAD (default)" value={base} onChange={setBase} />
      <Form.TextField
        id="path"
        title="Checkout Path"
        placeholder={abbreviatePath(defaultPath) || getWorktreeDirectoryTemplate()}
        value={path}
        onChange={setPath}
      />
      <Form.TextField
        id="label"
        title="Session Label"
        placeholder="Defaults to the branch"
        value={label}
        onChange={setLabel}
      />
      <Form.Checkbox id="focus" label="Focus the new worktree session" value={focus} onChange={setFocus} />
      <Form.Description text="An existing local branch is checked out; otherwise the branch is created from Base Ref or HEAD." />
    </Form>
  );
}
