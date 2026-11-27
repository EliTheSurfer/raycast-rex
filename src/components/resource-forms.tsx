import { Action, ActionPanel, Form, Icon, useNavigation } from "@raycast/api";
import { useState } from "react";
import {
  createTab,
  renameResource,
  runCommandInPane,
  splitPane,
  ratioPercent,
  type ResourceKind,
} from "../lib/operations";
import { parseEnvironment, withEnvironment } from "../lib/parsers";
import { runAction } from "../lib/ui";

interface DoneProps {
  onDone?: () => void | Promise<void>;
}

function capitalize(value: string): string {
  return `${value[0].toUpperCase()}${value.slice(1)}`;
}

function shellWithEnvironment(environment: string[]): string[] | undefined {
  if (environment.length === 0) return undefined;
  return withEnvironment(environment, [process.env.SHELL || "/bin/zsh", "-l"]);
}

export function RenameForm({
  kind,
  noun = kind,
  sessionId,
  id,
  currentName,
  onDone,
}: DoneProps & { kind: ResourceKind; noun?: string; sessionId: string; id: string; currentName: string }) {
  const { pop } = useNavigation();
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string>();

  async function submit() {
    const value = name.trim();
    if (!value) {
      setError("Enter a name.");
      return;
    }
    const success = await runAction(`Renaming ${noun}`, () => renameResource(kind, sessionId, id, value), {
      success: `${capitalize(noun)} Renamed`,
      onSuccess: onDone,
    });
    if (success) pop();
  }

  return (
    <Form
      navigationTitle={`Rename ${capitalize(noun)}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Rename" icon={Icon.Pencil} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="name"
        title="Name"
        value={name}
        onChange={(value) => {
          setName(value);
          setError(undefined);
        }}
        error={error}
        autoFocus
      />
    </Form>
  );
}

export function CreateTabForm({
  sessionId,
  defaultCwd,
  onDone,
}: DoneProps & { sessionId: string; defaultCwd?: string }) {
  const { pop } = useNavigation();
  const [label, setLabel] = useState("");
  const [cwd, setCwd] = useState<string[]>(defaultCwd ? [defaultCwd] : []);
  const [environment, setEnvironment] = useState("");
  const [environmentError, setEnvironmentError] = useState<string>();
  const [focus, setFocus] = useState(true);

  async function submit() {
    let values: string[];
    try {
      values = parseEnvironment(environment);
    } catch (error) {
      setEnvironmentError(error instanceof Error ? error.message : String(error));
      return;
    }
    const success = await runAction(
      "Creating tab",
      async () => {
        await createTab(sessionId, { label, cwd: cwd[0], focus, command: shellWithEnvironment(values) });
      },
      { success: "Tab Created", onSuccess: onDone },
    );
    if (success) pop();
  }

  return (
    <Form
      navigationTitle="Create Tab"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Tab" icon={Icon.Plus} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="label"
        title="Label"
        placeholder="agents, logs, review…"
        value={label}
        onChange={setLabel}
        autoFocus
      />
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
        placeholder={"ROLE=review\nPORT=3000"}
        value={environment}
        onChange={(value) => {
          setEnvironment(value);
          setEnvironmentError(undefined);
        }}
        error={environmentError}
      />
      <Form.Checkbox id="focus" label="Focus the new tab" value={focus} onChange={setFocus} />
    </Form>
  );
}

export function SplitPaneForm({
  sessionId,
  blockId,
  defaultCwd,
  onDone,
}: DoneProps & { sessionId: string; blockId: string; defaultCwd?: string }) {
  const { pop } = useNavigation();
  const [direction, setDirection] = useState("right");
  const [ratio, setRatio] = useState("0.5");
  const [cwd, setCwd] = useState<string[]>(defaultCwd ? [defaultCwd] : []);
  const [environment, setEnvironment] = useState("");
  const [environmentError, setEnvironmentError] = useState<string>();
  const [focus, setFocus] = useState(true);

  async function submit() {
    let values: string[];
    try {
      values = parseEnvironment(environment);
    } catch (error) {
      setEnvironmentError(error instanceof Error ? error.message : String(error));
      return;
    }
    const success = await runAction(
      "Splitting pane",
      async () => {
        await splitPane(sessionId, blockId, {
          direction: direction === "down" ? "down" : "right",
          ratio: ratioPercent(ratio),
          cwd: cwd[0],
          focus,
          command: shellWithEnvironment(values),
        });
      },
      { success: "Pane Split", onSuccess: onDone },
    );
    if (success) pop();
  }

  return (
    <Form
      navigationTitle="Split Pane"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Split Pane" icon={Icon.Sidebar} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="direction" title="Direction" value={direction} onChange={setDirection}>
        <Form.Dropdown.Item value="right" title="Right" icon={Icon.ArrowRight} />
        <Form.Dropdown.Item value="down" title="Down" icon={Icon.ArrowDown} />
      </Form.Dropdown>
      <Form.Dropdown id="ratio" title="New Pane Size" value={ratio} onChange={setRatio}>
        <Form.Dropdown.Item value="0.333" title="One Third" />
        <Form.Dropdown.Item value="0.5" title="One Half" />
        <Form.Dropdown.Item value="0.667" title="Two Thirds" />
      </Form.Dropdown>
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
        placeholder={"ROLE=tests\nPORT=3001"}
        value={environment}
        onChange={(value) => {
          setEnvironment(value);
          setEnvironmentError(undefined);
        }}
        error={environmentError}
      />
      <Form.Checkbox id="focus" label="Focus the new pane" value={focus} onChange={setFocus} />
    </Form>
  );
}

export function RunCommandForm({ sessionId, blockId, onDone }: DoneProps & { sessionId: string; blockId: string }) {
  const { pop } = useNavigation();
  const [command, setCommand] = useState("");
  const [error, setError] = useState<string>();

  async function submit() {
    const value = command.trim();
    if (!value) {
      setError("Enter a command.");
      return;
    }
    const success = await runAction("Running command", () => runCommandInPane(sessionId, blockId, value), {
      success: "Command Sent",
      onSuccess: onDone,
    });
    if (success) pop();
  }

  return (
    <Form
      navigationTitle="Run Command"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Run Command" icon={Icon.Terminal} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.TextArea
        id="command"
        title="Command"
        placeholder="npm test"
        value={command}
        onChange={(value) => {
          setCommand(value);
          setError(undefined);
        }}
        error={error}
        autoFocus
      />
      <Form.Description text="Rex types this into the pane, then presses Enter. Multi-line text is sent as one paste." />
    </Form>
  );
}
