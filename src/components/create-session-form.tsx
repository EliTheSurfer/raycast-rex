import { Action, ActionPanel, Form, Icon, closeMainWindow, useNavigation } from "@raycast/api";
import { useState } from "react";
import { createSession } from "../lib/operations";
import { basename, parseEnvironment, withEnvironment } from "../lib/parsers";
import { revealInRex } from "../lib/reveal";
import { runAction } from "../lib/ui";

export function CreateSessionForm({ onDone }: { onDone?: () => void | Promise<void> }) {
  const { pop } = useNavigation();
  const [cwd, setCwd] = useState<string[]>([]);
  const [label, setLabel] = useState("");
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
    let shouldClose = false;
    const success = await runAction(
      "Creating session",
      async () => {
        const created = await createSession({
          label: label.trim() || basename(cwd[0]),
          cwd: cwd[0],
          command: values.length ? withEnvironment(values, [process.env.SHELL || "/bin/zsh", "-l"]) : undefined,
        });
        if (focus) shouldClose = await revealInRex(created.session_id).catch(() => false);
      },
      { success: "Session Created", onSuccess: onDone },
    );
    if (!success) return;
    if (shouldClose) await closeMainWindow({ clearRootSearch: true });
    else pop();
  }

  return (
    <Form
      navigationTitle="Create Session"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Session" icon={Icon.Plus} onSubmit={submit} />
        </ActionPanel>
      }
    >
      <Form.FilePicker
        id="cwd"
        title="Project Directory"
        value={cwd}
        onChange={setCwd}
        allowMultipleSelection={false}
        canChooseDirectories
        canChooseFiles={false}
        autoFocus
      />
      <Form.TextField
        id="label"
        title="Label"
        placeholder="Defaults to the folder name"
        value={label}
        onChange={setLabel}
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
      <Form.Checkbox id="focus" label="Focus the new session" value={focus} onChange={setFocus} />
      <Form.Description text="Creating a session also creates its first tab and pane. Without a directory it starts in your home folder." />
    </Form>
  );
}
