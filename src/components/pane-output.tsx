import { Action, ActionPanel, Detail, Icon } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useEffect } from "react";
import { capturePane } from "../lib/operations";
import { markdownCode } from "../lib/parsers";
import { getOutputLines, getRefreshIntervalMs } from "../lib/preferences";
import { ErrorView, shortcuts } from "../lib/ui";

export function PaneOutput({ sessionId, blockId, title }: { sessionId: string; blockId: string; title: string }) {
  const lines = getOutputLines();
  const result = useCachedPromise(capturePane, [sessionId, blockId, lines], { keepPreviousData: true });

  useEffect(() => {
    const timer = setInterval(() => void result.revalidate(), getRefreshIntervalMs());
    return () => clearInterval(timer);
  }, [result.revalidate]);

  if (result.error && !result.data) return <ErrorView error={result.error} onRetry={result.revalidate} />;
  const output = result.data?.replace(/\s+$/, "") || "No terminal output yet.";

  return (
    <Detail
      navigationTitle={title}
      isLoading={result.isLoading}
      markdown={`# ${title}\n\n${markdownCode(output)}`}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Pane" text={blockId} />
          <Detail.Metadata.Label title="Source" text={`Unwrapped · last ${lines} lines`} />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <Action
            title="Refresh Output"
            icon={Icon.ArrowClockwise}
            shortcut={shortcuts.refresh}
            onAction={result.revalidate}
          />
          <Action.CopyToClipboard title="Copy Output" content={output} shortcut={shortcuts.copyId} />
        </ActionPanel>
      }
    />
  );
}
