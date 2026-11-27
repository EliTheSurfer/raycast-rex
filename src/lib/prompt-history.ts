import { LocalStorage } from "@raycast/api";
import { agentName } from "./agents";
import type { AgentInfo, PromptHistoryItem } from "./types";

export const PROMPT_HISTORY_KEY = "prompt-history-v1";
export const MAX_PROMPT_HISTORY = 30;

function isHistoryItem(value: unknown): value is PromptHistoryItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.text === "string" && typeof item.target === "string" && typeof item.id === "string";
}

export async function getPromptHistory(): Promise<PromptHistoryItem[]> {
  const value = await LocalStorage.getItem<string>(PROMPT_HISTORY_KEY);
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(isHistoryItem) : [];
  } catch {
    return [];
  }
}

export async function addPromptHistory(agent: AgentInfo, target: string, text: string): Promise<void> {
  const history = await getPromptHistory();
  const item: PromptHistoryItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text,
    target,
    agent: agentName(agent),
    kind: agent.kind,
    createdAt: new Date().toISOString(),
  };
  const deduplicated = history.filter((entry) => entry.text !== text || entry.target !== target);
  await LocalStorage.setItem(PROMPT_HISTORY_KEY, JSON.stringify([item, ...deduplicated].slice(0, MAX_PROMPT_HISTORY)));
}

export async function clearPromptHistory(): Promise<void> {
  await LocalStorage.removeItem(PROMPT_HISTORY_KEY);
}
