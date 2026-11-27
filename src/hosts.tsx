import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  List,
  confirmAlert,
  openExtensionPreferences,
  useNavigation,
} from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useState } from "react";
import { useSelectedServer } from "./hooks/use-rex-snapshot";
import { addHost, loadHostRows, removeHost, startLocalServer, stopLocalServer, type HostRow } from "./lib/hosts";
import { openRexApp } from "./lib/reveal";
import { clearSelectedServerIf, setSelectedServer } from "./lib/server-selection";
import { ErrorView, REX_DOCS_URL, runAction, shortcuts } from "./lib/ui";

function AddHostForm({ onDone }: { onDone: () => void | Promise<void> }) {
  const { pop } = useNavigation();
  const [label, setLabel] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [labelError, setLabelError] = useState<string>();
  const [endpointError, setEndpointError] = useState<string>();

  async function submit() {
    if (!label.trim()) return setLabelError("Enter a label.");
    if (!endpoint.trim()) return setEndpointError("Enter an endpoint.");
    const success = await runAction("Adding host", () => addHost(label.trim(), endpoint.trim()), {
      success: "Host Added",
      onSuccess: onDone,
    });
    if (success) pop();
  }

  return (
    <Form
      navigationTitle="Add Host"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Add Host" icon={Icon.Plus} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="label"
        title="Label"
        placeholder="studio"
        value={label}
        onChange={(value) => {
          setLabel(value);
          setLabelError(undefined);
        }}
        error={labelError}
        autoFocus
      />
      <Form.TextField
        id="endpoint"
        title="Endpoint"
        placeholder="https://studio.example.ts.net"
        value={endpoint}
        onChange={(value) => {
          setEndpoint(value);
          setEndpointError(undefined);
        }}
        error={endpointError}
      />
      <Form.Description text="The host is added to your Rex home, so every device that follows the same home sees it." />
    </Form>
  );
}

function reachability(row: HostRow): List.Item.Accessory[] {
  if (row.reachable === undefined) return [];
  return [
    {
      tag: { value: row.reachable ? "Reachable" : "Unreachable", color: row.reachable ? Color.Green : Color.Red },
      tooltip: row.detail,
    },
  ];
}

export default function Command() {
  const rows = useCachedPromise(loadHostRows, [], { keepPreviousData: true });
  const selected = useSelectedServer();
  if (rows.error && !rows.data) return <ErrorView error={rows.error} onRetry={rows.revalidate} />;

  async function refresh() {
    await Promise.all([rows.revalidate(), selected.revalidate()]);
  }

  async function select(row: HostRow, open = false) {
    await runAction(
      "Selecting host",
      async () => {
        await setSelectedServer(row.server);
        if (open) await openRexApp();
      },
      { success: open ? "Rex Opened" : `Controlling ${row.title}`, onSuccess: selected.revalidate },
    );
  }

  async function remove(row: HostRow) {
    if (
      !(await confirmAlert({
        title: `Remove host “${row.title}”?`,
        message: "Rex forgets this host on every device that follows your home. The server itself keeps running.",
        primaryAction: { title: "Remove Host", style: Alert.ActionStyle.Destructive },
      }))
    )
      return;
    await runAction(
      "Removing host",
      async () => {
        await removeHost(row.server);
        await clearSelectedServerIf(row.server);
      },
      { success: "Host Removed", onSuccess: refresh },
    );
  }

  async function stop() {
    if (
      !(await confirmAlert({
        title: "Stop the Rex server on this Mac?",
        message: "Every session, pane, agent, and running process on this server will stop.",
        primaryAction: { title: "Stop Server", style: Alert.ActionStyle.Destructive },
      }))
    )
      return;
    await runAction("Stopping server", stopLocalServer, { success: "Server Stopped", onSuccess: refresh });
  }

  return (
    <List isLoading={rows.isLoading || selected.isLoading} searchBarPlaceholder="Search hosts…">
      <List.EmptyView icon={Icon.Network} title="No Hosts" description="Add a host to control another Rex server." />
      {(rows.data || []).map((row) => (
        <List.Item
          key={row.server || "local"}
          icon={row.local ? Icon.Desktop : Icon.Network}
          title={row.title}
          subtitle={row.endpoint}
          keywords={[row.server, row.endpoint || ""]}
          accessories={[
            ...(row.sessionCount !== undefined
              ? [{ text: `${row.sessionCount} session${row.sessionCount === 1 ? "" : "s"}` }]
              : []),
            ...reachability(row),
            ...(selected.data === row.server ? [{ tag: { value: "Selected", color: Color.Blue } }] : []),
          ]}
          actions={
            <ActionPanel>
              <Action title="Select Host" icon={Icon.Checkmark} onAction={() => select(row)} />
              <Action
                title="Open in Rex"
                icon={Icon.Terminal}
                shortcut={shortcuts.openInRex}
                onAction={() => select(row, true)}
              />
              {row.endpoint ? (
                <Action.CopyToClipboard title="Copy Endpoint" content={row.endpoint} shortcut={shortcuts.copyId} />
              ) : null}
              <Action.Push
                title="Add Host…"
                icon={Icon.Plus}
                shortcut={shortcuts.create}
                target={<AddHostForm onDone={refresh} />}
              />
              {row.local ? (
                <ActionPanel.Section title="Server">
                  <Action
                    title="Start Server"
                    icon={Icon.Play}
                    onAction={() =>
                      runAction("Starting server", startLocalServer, { success: "Server Started", onSuccess: refresh })
                    }
                  />
                  <Action title="Stop Server" icon={Icon.Stop} style={Action.Style.Destructive} onAction={stop} />
                </ActionPanel.Section>
              ) : (
                <Action
                  title="Remove Host"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={shortcuts.delete}
                  onAction={() => remove(row)}
                />
              )}
              <ActionPanel.Section>
                <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={shortcuts.refresh} onAction={refresh} />
                <Action title="Open Extension Preferences…" icon={Icon.Gear} onAction={openExtensionPreferences} />
                <Action.OpenInBrowser title="Open Rex Documentation" url={REX_DOCS_URL} />
              </ActionPanel.Section>
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
