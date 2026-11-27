import { Action, ActionPanel, Alert, Detail, Icon, List, confirmAlert } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { agentIcon } from "./lib/agent-appearance";
import { agentTitle } from "./lib/agents";
import {
  combinedState,
  integrationStateColor,
  integrationStateTitle,
  loadIntegrations,
  previewIntegration,
  removeIntegration,
  setupIntegration,
  sharedSkillHarnesses,
  skillPath,
  type Harness,
} from "./lib/integrations";
import { markdownCode } from "./lib/parsers";
import { ErrorView, REX_DOCS_URL, abbreviatePath, runAction, shortcuts } from "./lib/ui";

function PreviewView({ harness }: { harness: Harness }) {
  const result = useCachedPromise(previewIntegration, [harness.id]);
  if (result.error) return <ErrorView error={result.error} onRetry={result.revalidate} />;
  return (
    <Detail
      navigationTitle={`Preview ${agentTitle(harness.id)}`}
      isLoading={result.isLoading}
      markdown={`# ${agentTitle(harness.id)} Integration\n\nWhat \`rex skill setup\` would change:\n\n${markdownCode(result.data?.trim() || "…")}`}
    />
  );
}

export default function Command() {
  const integrations = useCachedPromise(loadIntegrations, [], { keepPreviousData: true });
  if (integrations.error && !integrations.data) {
    return <ErrorView error={integrations.error} onRetry={integrations.revalidate} />;
  }

  async function install(harness: Harness, title: string, force = false) {
    const name = agentTitle(harness.id);
    if (
      force &&
      combinedState(harness) === "foreign" &&
      !(await confirmAlert({
        title: `Replace the ${name} skill?`,
        message: "A skill named rex that Rex did not install will be replaced.",
        primaryAction: { title: "Replace Skill", style: Alert.ActionStyle.Destructive },
      }))
    )
      return;
    const verb = force ? "Reinstall" : title.startsWith("Update") ? "Update" : "Install";
    await runAction(`${verb.replace(/e$/, "")}ing ${name}`, () => setupIntegration(harness.id, force), {
      success: `${name} Integration ${verb === "Update" ? "Updated" : `${verb}ed`}`,
      onSuccess: integrations.revalidate,
    });
  }

  async function uninstall(harness: Harness) {
    const name = agentTitle(harness.id);
    const shared = sharedSkillHarnesses(harness, integrations.data || []);
    const sharedNote = shared.length
      ? ` The skill folder is shared with ${shared.map(agentTitle).join(", ")}, which will lose the skill too.`
      : "";
    if (
      !(await confirmAlert({
        title: `Uninstall ${name} integration?`,
        message: `Rex removes its skill and hooks from this agent. The agent will no longer know which Rex pane it runs in.${sharedNote}`,
        primaryAction: { title: "Uninstall Integration", style: Alert.ActionStyle.Destructive },
      }))
    )
      return;
    await runAction(`Uninstalling ${name}`, () => removeIntegration(harness.id), {
      success: `${name} Integration Removed`,
      onSuccess: integrations.revalidate,
    });
  }

  return (
    <List isLoading={integrations.isLoading} searchBarPlaceholder="Search agent integrations…">
      <List.EmptyView
        icon={Icon.Link}
        title="No Integrations Reported"
        description="Update Rex to report integrations."
      />
      {(integrations.data || []).map((harness) => {
        const state = combinedState(harness);
        const installed = state === "current" || state === "outdated" || state === "foreign";
        return (
          <List.Item
            key={harness.id}
            icon={agentIcon(harness.id)}
            title={agentTitle(harness.id)}
            subtitle={abbreviatePath(skillPath(harness))}
            keywords={[harness.id]}
            accessories={[{ tag: { value: integrationStateTitle(state), color: integrationStateColor(state) } }]}
            actions={
              <ActionPanel>
                {state !== "current" ? (
                  <Action
                    title={state === "outdated" ? "Update Integration" : "Install Integration"}
                    icon={Icon.Download}
                    onAction={() =>
                      install(harness, state === "outdated" ? "Update Integration" : "Install Integration")
                    }
                  />
                ) : null}
                {installed ? (
                  <Action
                    title="Reinstall Integration"
                    icon={Icon.ArrowClockwise}
                    onAction={() => install(harness, "Reinstall Integration", true)}
                  />
                ) : null}
                <Action.Push title="Preview Changes" icon={Icon.Eye} target={<PreviewView harness={harness} />} />
                {installed ? (
                  <Action
                    title="Uninstall Integration"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={shortcuts.delete}
                    onAction={() => uninstall(harness)}
                  />
                ) : null}
                <Action
                  title="Refresh"
                  icon={Icon.ArrowClockwise}
                  shortcut={shortcuts.refresh}
                  onAction={integrations.revalidate}
                />
                <Action.OpenInBrowser title="Open Integration Documentation" url={`${REX_DOCS_URL}/agents`} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
