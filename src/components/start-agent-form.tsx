import { Action, ActionPanel, Form, Icon, closeMainWindow, useNavigation } from "@raycast/api";
import { createDeeplink } from "@raycast/utils";
import { homedir } from "node:os";
import { useEffect, useState } from "react";
import { useRexSnapshot } from "../hooks/use-rex-snapshot";
import { agentIcon } from "../lib/agent-appearance";
import { startAgent } from "../lib/agent-launch";
import { AGENT_NAME_PATTERN, agentTitle, defaultAgentName, type AgentDestination } from "../lib/agents";
import { focusResource } from "../lib/operations";
import { parseEnvironment, parseShellWords } from "../lib/parsers";
import { paneDisplayName } from "../lib/snapshot";
import { quicklinkPreset, type StartAgentPreset } from "../lib/start-agent-preset";
import { AGENT_KINDS, type AgentKind, type RexSnapshot } from "../lib/types";
import { ErrorView, runAction } from "../lib/ui";

function availablePanes(snapshot?: RexSnapshot) {
  if (!snapshot) return [];
  const agentBlocks = new Set(snapshot.agents.map((agent) => agent.block_id));
  return snapshot.panes.filter((pane) => !agentBlocks.has(pane.block_id) && pane.is_shell);
}

function destinationTitle(destination: AgentDestination, snapshot?: RexSnapshot): string {
  if (destination === "new-session") return "New Session";
  if (destination === "split-right") return "Split Right";
  if (destination === "split-down") return "Split Down";
  if (destination.startsWith("tab:")) {
    const session = snapshot?.sessions.find((item) => item.session_id === destination.slice(4));
    return `New Tab in ${session?.label || "Session"}`;
  }
  const pane = snapshot?.panes.find((item) => item.block_id === destination.slice(5));
  return pane ? paneDisplayName(pane) : "Selected Pane";
}

export function StartAgentForm({
  initialPaneId,
  initialValues = {},
  onDone,
}: {
  initialPaneId?: string;
  initialValues?: StartAgentPreset;
  onDone?: () => void | Promise<void>;
}) {
  const snapshot = useRexSnapshot();
  const { pop } = useNavigation();
  const [destination, setDestination] = useState<AgentDestination>(
    initialPaneId ? `pane:${initialPaneId}` : (initialValues.destination ?? "new-session"),
  );
  const [name, setName] = useState(initialValues.name ?? "");
  const [kind, setKind] = useState<AgentKind>(initialValues.kind ?? "claude");
  const [cwd, setCwd] = useState<string[]>(initialValues.cwd ? [initialValues.cwd] : []);
  const [environment, setEnvironment] = useState("");
  const [argumentsText, setArgumentsText] = useState(initialValues.arguments ?? "");
  const [prompt, setPrompt] = useState(initialValues.prompt ?? "");
  const [focusAfter, setFocusAfter] = useState(initialValues.focusAfter ?? true);
  const [nameError, setNameError] = useState<string>();
  const [environmentError, setEnvironmentError] = useState<string>();
  const [argumentsError, setArgumentsError] = useState<string>();

  const data = snapshot.data;
  const panes = availablePanes(data);
  const createsDestination = !destination.startsWith("pane:");
  const preset = quicklinkPreset({
    kind,
    name: name.trim() || undefined,
    destination,
    cwd: createsDestination ? cwd[0] : undefined,
    arguments: argumentsText || undefined,
    prompt: prompt || undefined,
    focusAfter,
  });
  const quicklinkName = `Start ${name.trim() || agentTitle(kind)} in ${destinationTitle(destination, data)}`;
  const quicklink = createDeeplink({ command: "start-agent", context: preset });

  useEffect(() => {
    if (!data) return;
    const available = destination.startsWith("pane:")
      ? availablePanes(data).some((pane) => pane.block_id === destination.slice(5))
      : destination.startsWith("tab:")
        ? data.sessions.some((session) => session.session_id === destination.slice(4))
        : true;
    if (!available) setDestination("new-session");
  }, [data, destination]);

  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;

  async function submit(values: Form.Values) {
    if (!data) return;
    const submittedKind = (values.kind as AgentKind | undefined) ?? kind;
    const submittedFocusAfter = (values.focusAfter as boolean | undefined) ?? focusAfter;
    const agentName = name.trim() || defaultAgentName(submittedKind, data.agents);
    if (!AGENT_NAME_PATTERN.test(agentName)) {
      setNameError("Use 1–32 lowercase letters, numbers, underscores, or hyphens; start with a letter.");
      return;
    }
    let environmentValues: string[];
    let extraArguments: string[];
    try {
      environmentValues = createsDestination ? parseEnvironment(environment) : [];
      setEnvironmentError(undefined);
    } catch (error) {
      setEnvironmentError(error instanceof Error ? error.message : String(error));
      return;
    }
    try {
      extraArguments = parseShellWords(argumentsText);
      setArgumentsError(undefined);
    } catch (error) {
      setArgumentsError(error instanceof Error ? error.message : String(error));
      return;
    }

    let started: { sessionId: string; blockId: string; windowId?: string } | undefined;
    const success = await runAction(
      `Starting ${agentTitle(submittedKind)}`,
      async () => {
        started = await startAgent({
          destination,
          snapshot: data,
          explicitCwd: Boolean(cwd[0]),
          prompt,
          request: {
            kind: submittedKind,
            name: agentName,
            cwd: (createsDestination && cwd[0]) || homedir(),
            arguments: extraArguments,
            environment: environmentValues,
          },
        });
      },
      { success: `${agentName} Started` },
    );
    if (!success) return;

    let shouldClose = false;
    if (submittedFocusAfter && started) {
      try {
        shouldClose = await focusResource(started.sessionId, started.blockId, { windowId: started.windowId });
      } catch {
        shouldClose = false;
      }
    }
    if (shouldClose) {
      void onDone?.();
      await closeMainWindow({ clearRootSearch: true });
    } else {
      await onDone?.();
      pop();
    }
  }

  return (
    <Form
      navigationTitle="Start Agent"
      isLoading={snapshot.isLoading}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Start Agent" icon={Icon.Play} onSubmit={submit} />
          <Action.CreateQuicklink
            title={environment.trim() ? "Create Quicklink Without Environment" : "Create Quicklink"}
            icon={Icon.Link}
            quicklink={{ name: quicklinkName, link: quicklink, icon: Icon.Terminal }}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown
        id="kind"
        title="Agent"
        defaultValue={kind}
        onChange={(value) => setKind(value as AgentKind)}
        storeValue={initialValues.kind === undefined}
      >
        {AGENT_KINDS.map((agentKind) => (
          <Form.Dropdown.Item
            key={agentKind}
            value={agentKind}
            title={agentTitle(agentKind)}
            icon={agentIcon(agentKind)}
          />
        ))}
      </Form.Dropdown>
      <Form.TextField
        id="name"
        title="Name"
        placeholder={`Defaults to ${data ? defaultAgentName(kind, data.agents) : kind}`}
        value={name}
        onChange={(value) => {
          setName(value);
          setNameError(undefined);
        }}
        error={nameError}
        autoFocus
      />
      <Form.Dropdown
        id="destination"
        title="Destination"
        value={destination}
        onChange={(value) => setDestination(value as AgentDestination)}
      >
        {panes.length ? (
          <Form.Dropdown.Section title="Available Panes">
            {panes.map((pane) => (
              <Form.Dropdown.Item
                key={pane.block_id}
                value={`pane:${pane.block_id}`}
                title={paneDisplayName(pane)}
                icon={Icon.Terminal}
              />
            ))}
          </Form.Dropdown.Section>
        ) : null}
        <Form.Dropdown.Section title="Create">
          {(data?.sessions || []).map((session) => (
            <Form.Dropdown.Item
              key={session.session_id}
              value={`tab:${session.session_id}`}
              title={`New Tab in ${session.label}`}
              icon={Icon.Plus}
            />
          ))}
          <Form.Dropdown.Item value="new-session" title="New Session" icon={Icon.NewDocument} />
          <Form.Dropdown.Item value="split-right" title="Split Focused Pane Right" icon={Icon.ArrowRight} />
          <Form.Dropdown.Item value="split-down" title="Split Focused Pane Down" icon={Icon.ArrowDown} />
        </Form.Dropdown.Section>
      </Form.Dropdown>
      {createsDestination ? (
        <>
          <Form.FilePicker
            id="cwd"
            title="Working Directory"
            value={cwd}
            onChange={setCwd}
            allowMultipleSelection={false}
            canChooseDirectories
            canChooseFiles={false}
          />
          <Form.TextArea
            id="environment"
            title="Environment"
            placeholder={"ROLE=development\nPORT=3000"}
            value={environment}
            onChange={(value) => {
              setEnvironment(value);
              setEnvironmentError(undefined);
            }}
            error={environmentError}
          />
        </>
      ) : null}
      <Form.TextField
        id="arguments"
        title="Arguments"
        placeholder="Optional agent arguments"
        value={argumentsText}
        onChange={(value) => {
          setArgumentsText(value);
          setArgumentsError(undefined);
        }}
        error={argumentsError}
      />
      <Form.TextArea
        id="prompt"
        title="Initial Prompt"
        placeholder="Sent after the agent is ready"
        value={prompt}
        onChange={setPrompt}
      />
      <Form.Checkbox
        id="focusAfter"
        label="Focus after starting"
        defaultValue={focusAfter}
        onChange={setFocusAfter}
        storeValue={initialValues.focusAfter === undefined}
      />
      <Form.Description text="Split destinations act on the pane the Rex app shows. The initial prompt is sent once the agent reports a status, or once its screen settles." />
    </Form>
  );
}
