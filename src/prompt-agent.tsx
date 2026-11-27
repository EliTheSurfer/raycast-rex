import type { LaunchProps } from "@raycast/api";
import { PromptAgentForm } from "./components/prompt-agent-form";
import { useRexSnapshot } from "./hooks/use-rex-snapshot";
import { ErrorView } from "./lib/ui";

type Props = LaunchProps<{ arguments: Arguments.PromptAgent; launchContext: { blockId?: string } }>;

export default function Command(props: Props) {
  const snapshot = useRexSnapshot();
  if (snapshot.error && !snapshot.data) return <ErrorView error={snapshot.error} onRetry={snapshot.revalidate} />;
  return (
    <PromptAgentForm
      agents={snapshot.data?.agents || []}
      initialAgentId={props.launchContext?.blockId}
      initialPrompt={props.arguments.prompt || ""}
      onSent={snapshot.revalidate}
    />
  );
}
