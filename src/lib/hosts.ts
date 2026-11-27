import { runRex, runRexJson } from "./rex";
import { LOCAL_SERVER } from "./server-selection";

export interface RexHost {
  label: string;
  id?: string;
  endpoints: string[];
  icon?: string;
  from?: string;
}

export interface HostCheck {
  label: string;
  status: string;
  endpoint?: string;
  detail?: string;
}

export interface HostRow {
  server: string;
  title: string;
  endpoint?: string;
  local: boolean;
  reachable?: boolean;
  detail?: string;
  sessionCount?: number;
}

interface HostsListResponse {
  home?: { endpoint?: string; this_machine?: boolean };
  hosts?: { host?: { label?: string; id?: string; endpoints?: string[]; icon?: string }; from?: string }[] | null;
}

export function parseHosts(response: HostsListResponse): { localEndpoint?: string; hosts: RexHost[] } {
  return {
    localEndpoint: response.home?.this_machine ? response.home.endpoint : undefined,
    hosts: (response.hosts ?? [])
      .filter((entry) => entry.host?.label)
      .map((entry) => ({
        label: entry.host?.label as string,
        id: entry.host?.id,
        endpoints: entry.host?.endpoints ?? [],
        icon: entry.host?.icon,
        from: entry.from,
      })),
  };
}

export function parseHostChecks(response: { hosts?: HostCheck[] | null }): Map<string, HostCheck> {
  return new Map((response.hosts ?? []).map((check) => [check.label.toLowerCase(), check]));
}

async function sessionCount(server: string): Promise<number | undefined> {
  try {
    const result = await runRexJson<{ sessions?: unknown[] | null }>(["ls", "--json"], { server, timeout: 10_000 });
    return (result.sessions ?? []).length;
  } catch {
    return undefined;
  }
}

export async function loadHostRows(): Promise<HostRow[]> {
  const [list, checks] = await Promise.all([
    runRexJson<HostsListResponse>(["hosts", "--json"], { server: LOCAL_SERVER }),
    runRexJson<{ hosts?: HostCheck[] | null }>(["hosts", "check", "--json"], { server: LOCAL_SERVER, timeout: 20_000 })
      .then(parseHostChecks)
      .catch(() => new Map<string, HostCheck>()),
  ]);
  const { localEndpoint, hosts } = parseHosts(list);
  const localCount = await sessionCount(LOCAL_SERVER);
  const rows: HostRow[] = [
    {
      server: LOCAL_SERVER,
      title: "This Mac",
      endpoint: localEndpoint,
      local: true,
      reachable: localCount !== undefined,
      sessionCount: localCount,
    },
  ];
  const remote = await Promise.all(
    hosts.map(async (host) => {
      const check = checks.get(host.label.toLowerCase());
      const reachable = check ? check.status === "reachable" : undefined;
      return {
        server: host.label,
        title: host.label,
        endpoint: check?.endpoint ?? host.endpoints[0],
        local: false,
        reachable,
        detail: check?.detail,
        sessionCount: reachable ? await sessionCount(host.label) : undefined,
      } satisfies HostRow;
    }),
  );
  return [...rows, ...remote];
}

export async function addHost(label: string, endpoint: string) {
  await runRex(["hosts", "add", label, endpoint], { server: LOCAL_SERVER });
}

export async function removeHost(label: string) {
  await runRex(["hosts", "remove", label], { server: LOCAL_SERVER });
}

export async function startLocalServer() {
  await runRex(["server", "start"], { server: LOCAL_SERVER, autostart: true, timeout: 60_000 });
}

export async function stopLocalServer() {
  await runRex(["server", "stop"], { server: LOCAL_SERVER });
}
