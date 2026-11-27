import { Action, ActionPanel, Detail, Form, Icon, List, Toast, showToast, useNavigation } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useState } from "react";
import { markdownCode } from "./lib/parsers";
import {
  actionArguments,
  actionSourceTag,
  coerceArguments,
  invokeArgs,
  listedActions,
  type RexAction,
} from "./lib/rex-actions";
import { formatRexError, RexError, runRex, runRexJson } from "./lib/rex";
import { LOCAL_SERVER, serverDisplayName } from "./lib/server-selection";
import { useSelectedServer } from "./hooks/use-rex-snapshot";
import { ErrorView, REX_DOCS_URL, runAction, shortcuts } from "./lib/ui";

async function loadActions(server: string | undefined) {
  const result = await runRexJson<{ actions?: RexAction[] | null }>(["actions", "--json"], { server });
  return listedActions(result.actions ?? []);
}

async function loadConfigPath(): Promise<string | undefined> {
  const result = await runRexJson<{ path?: string }>(["config", "check", "--json"], { server: LOCAL_SERVER }).catch(
    () => undefined,
  );
  return result?.path;
}

async function invoke(action: RexAction, args: Record<string, unknown>, server?: string): Promise<boolean> {
  const title = action.title || action.name;
  const toast = await showToast({ style: Toast.Style.Animated, title: `Running ${title}` });
  const timer = setTimeout(() => {
    toast.message = "Answer in Rex";
  }, 2_000);
  try {
    const output = await runRex([...invokeArgs(action.name, args), "--json"], { server, timeout: 600_000 });
    toast.style = Toast.Style.Success;
    toast.title = `${title} Finished`;
    toast.message = output.trim() && output.trim() !== "null" ? output.trim().slice(0, 200) : undefined;
    return true;
  } catch (error) {
    const formatted = formatRexError(error);
    toast.style = Toast.Style.Failure;
    toast.title = formatted.title;
    toast.message = formatted.message;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function ActionArgumentsForm({ action, server }: { action: RexAction; server?: string }) {
  const { pop } = useNavigation();
  const [error, setError] = useState<string>();
  const fields = actionArguments(action);

  async function submit(values: Form.Values) {
    let args: Record<string, unknown>;
    try {
      args = coerceArguments(action, values as Record<string, string | boolean>);
      setError(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return;
    }
    if (await invoke(action, args, server)) pop();
  }

  return (
    <Form
      navigationTitle={action.title || action.name}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Invoke Action" icon={Icon.Play} onSubmit={submit} />
        </ActionPanel>
      }
    >
      {fields.map(({ name, schema, required }) => {
        const type = Array.isArray(schema.type) ? schema.type.find((item) => item !== "null") : schema.type;
        if (type === "boolean") return <Form.Checkbox key={name} id={name} label={name} info={schema.description} />;
        if (schema.enum?.length) {
          return (
            <Form.Dropdown key={name} id={name} title={name} info={schema.description}>
              {schema.enum.map((value) => (
                <Form.Dropdown.Item key={String(value)} value={String(value)} title={String(value)} />
              ))}
            </Form.Dropdown>
          );
        }
        return (
          <Form.TextField
            key={name}
            id={name}
            title={required ? `${name} *` : name}
            info={schema.description}
            placeholder={type === "integer" || type === "number" ? "Number" : type === "object" ? "JSON" : undefined}
          />
        );
      })}
      {error ? <Form.Description text={error} /> : null}
    </Form>
  );
}

function ConfigCheckView() {
  const result = useCachedPromise(async () => {
    try {
      return await runRex(["config", "check"], { server: LOCAL_SERVER });
    } catch (error) {
      if (error instanceof RexError && error.detail) return error.detail;
      throw error;
    }
  });
  if (result.error) return <ErrorView error={result.error} onRetry={result.revalidate} />;
  return (
    <Detail
      navigationTitle="Check Configuration"
      isLoading={result.isLoading}
      markdown={`# Configuration Check\n\n${markdownCode(result.data?.trim() || "…")}`}
      actions={
        <ActionPanel>
          <Action
            title="Check Again"
            icon={Icon.ArrowClockwise}
            shortcut={shortcuts.refresh}
            onAction={result.revalidate}
          />
          <Action.CopyToClipboard title="Copy Output" content={result.data || ""} shortcut={shortcuts.copyId} />
        </ActionPanel>
      }
    />
  );
}

export default function Command() {
  const selected = useSelectedServer();
  const server = selected.data;
  const actions = useCachedPromise(loadActions, [server], { keepPreviousData: true, execute: server !== undefined });
  const configPath = useCachedPromise(loadConfigPath, [], { keepPreviousData: true });
  if (actions.error && !actions.data) return <ErrorView error={actions.error} onRetry={actions.revalidate} />;

  const refresh = (
    <Action title="Refresh" icon={Icon.ArrowClockwise} shortcut={shortcuts.refresh} onAction={actions.revalidate} />
  );

  return (
    <List
      isLoading={actions.isLoading || selected.isLoading}
      searchBarPlaceholder={`Search actions on ${serverDisplayName(server)}…`}
    >
      <List.EmptyView icon={Icon.Bolt} title="No Actions" description="Define actions in init.lua with rex.action." />
      <List.Section title="Actions" subtitle={`${actions.data?.length ?? 0}`}>
        {(actions.data || []).map((action) => (
          <List.Item
            key={action.name}
            icon={Icon.Bolt}
            title={action.title || action.name}
            subtitle={action.name}
            keywords={[action.name, action.keywords || "", action.category || ""]}
            accessories={[{ tag: actionSourceTag(action) }]}
            actions={
              <ActionPanel>
                {actionArguments(action).length ? (
                  <Action.Push
                    title="Invoke Action"
                    icon={Icon.Play}
                    target={<ActionArgumentsForm action={action} server={server} />}
                  />
                ) : (
                  <Action title="Invoke Action" icon={Icon.Play} onAction={() => void invoke(action, {}, server)} />
                )}
                <Action.CopyToClipboard title="Copy Action Name" content={action.name} shortcut={shortcuts.copyId} />
                {refresh}
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
      <List.Section title="Configuration">
        <List.Item
          icon={Icon.ArrowClockwise}
          title="Reload Configuration"
          subtitle="rex config reload"
          actions={
            <ActionPanel>
              <Action
                title="Reload Configuration"
                icon={Icon.ArrowClockwise}
                onAction={() =>
                  runAction(
                    "Reloading configuration",
                    () => runRex(["config", "reload"], { server: LOCAL_SERVER }).then(() => undefined),
                    {
                      success: "Configuration Reloaded",
                      onSuccess: actions.revalidate,
                    },
                  )
                }
              />
              {refresh}
            </ActionPanel>
          }
        />
        <List.Item
          icon={Icon.CheckCircle}
          title="Check Configuration"
          subtitle="rex config check"
          actions={
            <ActionPanel>
              <Action.Push title="Check Configuration" icon={Icon.CheckCircle} target={<ConfigCheckView />} />
            </ActionPanel>
          }
        />
        {configPath.data ? (
          <List.Item
            icon={Icon.Document}
            title="Open init.lua"
            subtitle={configPath.data}
            actions={
              <ActionPanel>
                <Action.Open title="Open Init.lua" target={configPath.data} />
                <Action.ShowInFinder path={configPath.data} shortcut={shortcuts.copyPath} />
                <Action.OpenInBrowser title="Open Rex Documentation" url={`${REX_DOCS_URL}/customize/actions`} />
              </ActionPanel>
            }
          />
        ) : null}
      </List.Section>
    </List>
  );
}
