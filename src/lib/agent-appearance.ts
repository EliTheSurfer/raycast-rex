import { Icon, type Image } from "@raycast/api";
import { normalizeAgentKind } from "./agents";
import type { AgentKind } from "./types";

const AGENT_ICONS: Partial<Record<AgentKind, Image.ImageLike>> = {
  claude: asset("agents/claude.png"),
  codex: asset("agents/codex.png"),
  gemini: asset("agents/gemini.png"),
  cursor: themedAsset("cursor"),
  pi: themedAsset("pi", "svg"),
  opencode: themedAsset("opencode"),
  copilot: themedAsset("copilot"),
  kimi: asset("agents/kimi.png"),
  amp: asset("agents/amp.png"),
  grok: themedAsset("grok"),
  hermes: themedAsset("hermes"),
  kilo: themedAsset("kilo"),
  cline: themedAsset("cline"),
  mastracode: themedAsset("mastracode"),
  qodercli: asset("agents/qodercli.png"),
};

function asset(source: Image.Source): Image.ImageLike {
  return { source, fallback: Icon.Person };
}

function themedAsset(name: string, extension = "png"): Image.ImageLike {
  return asset({ light: `agents/${name}-light.${extension}`, dark: `agents/${name}-dark.${extension}` });
}

export function agentIcon(value?: string): Image.ImageLike {
  const kind = normalizeAgentKind(value);
  return (kind && AGENT_ICONS[kind]) || Icon.Person;
}
