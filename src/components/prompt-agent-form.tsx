import {
  Action,
  ActionPanel,
  Alert,
  Clipboard,
  Form,
  Icon,
  List,
  Toast,
  closeMainWindow,
  confirmAlert,
  showToast,
  useNavigation,
} from "@raycast/api";
import { useEffect, useMemo, useState } from "react";
import { agentIcon } from "../lib/agent-appearance";
import { agentName } from "../lib/agents";
import { sendPrompt } from "../lib/operations";
import { getRexPreferences } from "../lib/preferences";
import { addPromptHistory, clearPromptHistory, getPromptHistory } from "../lib/prompt-history";
import type { AgentInfo, PromptHistoryItem } from "../lib/types";
import { runAction, shortcuts, statusTitle } from "../lib/ui";

interface PromptAgentFormProps {
  agents: AgentInfo[];
  initialAgentId?: string;
  initialPrompt?: string;
  onSent?: () => void | Promise<void>;
}

function PromptHistory({ onUse }: { onUse: (text: string) => void }) {
  const [history, setHistory] = useState<PromptHistoryItem[]>([]);
  const { pop } = useNavigation();

  useEffect(() => {
    void getPromptHistory().then(setHistory);
  }, []);

  return (
    <List navigationTitle="Prompt History" searchBarPlaceholder="Search previous prompts…">
      <List.EmptyView
        icon={Icon.Clock}
        title="No Prompt History"
        description="Prompts you send from Raycast will appear here."
      />
      {history.map((item) => (
        <List.Item
          key={item.id}
          icon={agentIcon(item.kind || item.agent)}
          title={item.text.split("\n")[0] || "Prompt"}
          subtitle={item.agent}
          accessories={[{ date: new Date(item.createdAt) }]}
          keywords={[item.text, item.target, item.agent]}
          actions={
            <ActionPanel>
              <Action
                title="Use Prompt"
                icon={Icon.ArrowLeft}
                onAction={() => {
                  onUse(item.text);
                  pop();
                }}
              />
              <Action.CopyToClipboard title="Copy Prompt" content={item.text} shortcut={shortcuts.copyId} />
              <Action
                title="Clear Prompt History"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={shortcuts.delete}
                onAction={async () => {
                  if (
                    await confirmAlert({
                      title: "Clear Prompt History?",
                      message: "This removes all prompts saved by the Rex extension.",
                      primaryAction: { title: "Clear History", style: Alert.ActionStyle.Destructive },
                    })
                  ) {
                    await clearPromptHistory();
                    setHistory([]);
                  }
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export function PromptAgentForm({ agents, initialAgentId, initialPrompt = "", onSent }: PromptAgentFormProps) {
  const initial = useMemo(
    () => agents.find((agent) => agent.block_id === initialAgentId)?.block_id || agents[0]?.block_id || "",
    [agents, initialAgentId],
  );
  const [selected, setSelected] = useState<string>();
  const target = selected && agents.some((agent) => agent.block_id === selected) ? selected : initial;
  const [prompt, setPrompt] = useState(initialPrompt);
  const [error, setError] = useState<string>();
  const { pop } = useNavigation();

  async function submit() {
    const text = prompt.trim();
    if (!text) {
      setError("Enter a prompt to send.");
      return;
    }
    const agent = agents.find((candidate) => candidate.block_id === target);
    if (!agent) {
      await showToast({ style: Toast.Style.Failure, title: "Choose a live agent" });
      return;
    }
    const sent = await runAction(
      `Prompting ${agentName(agent)}`,
      () => sendPrompt(agent.session_id, agent.block_id, text),
      {
        success: "Prompt Sent",
        onSuccess: onSent,
      },
    );
    if (!sent) return;
    await addPromptHistory(agent, agent.block_id, text).catch(() => undefined);
    if (getRexPreferences().closeAfterPrompt !== false) {
      await closeMainWindow({ clearRootSearch: true });
    } else {
      pop();
    }
  }

  if (agents.length === 0) {
    return (
      <List>
        <List.EmptyView
          icon={Icon.Person}
          title="No Live Agents"
          description="Start an agent in Rex, or use the Start Agent command."
        />
      </List>
    );
  }

  return (
    <Form
      navigationTitle="Prompt Agent"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Send Prompt" icon={Icon.Message} onSubmit={submit} />
          <Action.Push
            title="Use Previous Prompt"
            icon={Icon.Clock}
            shortcut={shortcuts.prompt}
            target={
              <PromptHistory
                onUse={(text) => {
                  setPrompt(text);
                  setError(undefined);
                }}
              />
            }
          />
          <Action
            title="Paste Clipboard"
            icon={Icon.Clipboard}
            shortcut={shortcuts.pastePrompt}
            onAction={async () => {
              const text = await Clipboard.readText();
              if (text) setPrompt(text);
            }}
          />
        </ActionPanel>
      }
    >
      <Form.Dropdown id="agent" title="Agent" value={target} onChange={setSelected}>
        {agents.map((agent) => (
          <Form.Dropdown.Item
            key={agent.block_id}
            value={agent.block_id}
            title={`${agentName(agent)} — ${statusTitle(agent.agent_status)}`}
            icon={agentIcon(agent.kind)}
          />
        ))}
      </Form.Dropdown>
      <Form.TextArea
        id="prompt"
        title="Prompt"
        placeholder="What should the agent do?"
        value={prompt}
        onChange={(value) => {
          setPrompt(value);
          setError(undefined);
        }}
        error={error}
        enableMarkdown
        autoFocus
      />
      <Form.Description text="⌘↵ sends · ⌘⇧P opens history · ⌘⇧V pastes the clipboard" />
    </Form>
  );
}
