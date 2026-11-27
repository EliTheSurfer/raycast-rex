import { execFile } from "node:child_process";
import { hostname } from "node:os";
import { opensRexAfterFocus } from "./preferences";
import { RexError, runRex, runRexJson } from "./rex";

export const REX_BUNDLE_ID = "com.superlogical.rex";

export interface RexClient {
  client_id: string;
  info?: { kind?: string; platform?: string; name?: string; label?: string };
  principal?: { kind?: string; transport?: string };
  connection_state?: string;
  session_ids?: string[];
}

function normalizeHost(value?: string): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/\.local$/, "")
    .trim();
}

export function chooseAppClient(clients: RexClient[], machine = hostname()): RexClient | undefined {
  const apps = clients.filter(
    (client) => client.info?.kind === "app" && (client.connection_state ?? "connected") === "connected",
  );
  const here = normalizeHost(machine);
  return (
    apps.find((client) => client.info?.label && normalizeHost(client.info.label) === here) ??
    apps.find((client) => client.principal?.kind === "peer") ??
    apps[0]
  );
}

export async function findAppClient(server?: string): Promise<RexClient | undefined> {
  const result = await runRexJson<{ clients?: RexClient[] | null }>(["client", "ls", "--json"], { server });
  return chooseAppClient(result.clients ?? []);
}

export function openRexApp(): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile("open", ["-b", REX_BUNDLE_ID], { timeout: 10_000 }, (error, _stdout, stderr) => {
      if (error) return reject(new RexError("Unable to open Rex", "command_failed", String(stderr || error.message)));
      resolve();
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function requireAppClient(server?: string, launch = true): Promise<RexClient> {
  const existing = await findAppClient(server);
  if (existing) return existing;
  if (launch) {
    await openRexApp();
    for (let waited = 0; waited < 5_000; waited += 500) {
      await sleep(500);
      const client = await findAppClient(server);
      if (client) return client;
    }
  }
  throw new RexError(
    "The Rex app is not connected",
    "app_not_running",
    "Open Rex and connect it to this server, then try again.",
    server,
  );
}

export function appActionArgs(clientId: string, action: string, args: Record<string, string> = {}): string[] {
  return ["-C", clientId, "do", action, ...Object.entries(args).map(([key, value]) => `${key}=${value}`)];
}

export async function performAppAction(
  action: string,
  args: Record<string, string> = {},
  options: { server?: string; launch?: boolean } = {},
): Promise<void> {
  const client = await requireAppClient(options.server, options.launch ?? true);
  await runRex(["do", action, ...Object.entries(args).map(([key, value]) => `${key}=${value}`)], {
    server: options.server,
    client: client.client_id,
  });
}

export async function showSessionInApp(
  sessionId: string,
  options: { server?: string; windowId?: string } = {},
): Promise<void> {
  const args: Record<string, string> = { session_id: sessionId };
  if (options.windowId) args.window_id = options.windowId;
  await performAppAction("session.select", args, { server: options.server });
  await openRexApp();
}

export async function revealInRex(sessionId: string, options: { server?: string; windowId?: string } = {}) {
  if (!opensRexAfterFocus()) return false;
  await showSessionInApp(sessionId, options);
  return true;
}
