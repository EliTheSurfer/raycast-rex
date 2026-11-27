import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { getRexPreferences } from "./preferences";
import { isLocalServer, resolveServer, serverDisplayName } from "./server-selection";

export type RexErrorCode =
  | "binary_not_found"
  | "server_not_running"
  | "host_unreachable"
  | "timeout"
  | "invalid_json"
  | "command_failed"
  | "unsupported_version"
  | "app_not_running"
  | "not_found"
  | "no_attention_agent"
  | "agent_not_ready";

export class RexError extends Error {
  constructor(
    message: string,
    readonly code: RexErrorCode,
    readonly detail?: string,
    readonly server?: string,
  ) {
    super(message);
    this.name = "RexError";
  }
}

export interface RunOptions {
  server?: string;
  autostart?: boolean;
  timeout?: number;
  signal?: AbortSignal;
  input?: string;
  client?: string;
}

export const REX_APP_BINARY = join(
  "Library",
  "Application Support",
  "com.superlogical.rex",
  "RexServer",
  "Versions",
  "Current",
  "Rex Server.app",
  "Contents",
  "MacOS",
  "rex",
);

const STRIPPED_ENVIRONMENT = ["REX_SERVER", "REX_BLOCK", "REX_SESSION", "REX_CONFIG", "REX_CLIENT"];

let resolvedBinary: string | undefined;

export function resetBinaryCache(): void {
  resolvedBinary = undefined;
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function expandHome(path: string): string {
  if (path === "~" || path === "$HOME") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  if (path.startsWith("$HOME/")) return join(homedir(), path.slice("$HOME/".length));
  return path;
}

export function binaryCandidates(pathVariable = process.env.PATH || ""): string[] {
  const home = homedir();
  return [
    ...new Set([
      ...pathVariable
        .split(delimiter)
        .filter(Boolean)
        .map((directory) => join(directory, "rex")),
      join(home, REX_APP_BINARY),
      join(home, ".local", "bin", "rex"),
      "/opt/homebrew/bin/rex",
      "/usr/local/bin/rex",
    ]),
  ];
}

export async function resolveRexBinary(): Promise<string> {
  const preference = getRexPreferences().rexPath?.trim();
  if (preference) {
    const configured = expandHome(preference);
    if (await isExecutable(configured)) return configured;
    throw new RexError(
      "Rex is not installed or could not be found",
      "binary_not_found",
      `Check the Rex Binary preference: ${configured}`,
    );
  }
  if (resolvedBinary && (await isExecutable(resolvedBinary))) return resolvedBinary;
  for (const candidate of binaryCandidates()) {
    if (await isExecutable(candidate)) {
      resolvedBinary = candidate;
      return candidate;
    }
  }
  throw new RexError(
    "Rex is not installed or could not be found",
    "binary_not_found",
    "Install the Rex app, or set the Rex Binary preference.",
  );
}

export function childEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const environment = { ...source };
  for (const key of STRIPPED_ENVIRONMENT) delete environment[key];
  return environment;
}

export function globalArguments(server: string, options: Pick<RunOptions, "autostart" | "client">): string[] {
  const args = ["--color", "never"];
  if (!isLocalServer(server)) args.push("-S", server);
  if (options.client) args.push("-C", options.client);
  if (!options.autostart) args.push("--autostart=false");
  return args;
}

function cleanDetail(text: string): string {
  return text.trim().replace(/^Error:\s*/, "");
}

export function classifyFailure(
  server: string,
  failure: { stderr: string; stdout: string; message: string; killed?: boolean; code?: number | string | null },
): RexError {
  const detail = cleanDetail(failure.stderr) || failure.stdout.trim() || failure.message;
  if (failure.code === "ENOENT" || failure.code === "EACCES") {
    return new RexError("Rex is not installed or could not be found", "binary_not_found", detail);
  }
  if (failure.killed || failure.code === "ETIMEDOUT") {
    return new RexError("The Rex command timed out", "timeout", detail, server);
  }
  const text = failure.stderr;
  if (isLocalServer(server) && /no Rex server is running|autostart is disabled/i.test(text)) {
    return new RexError("The Rex server is not running", "server_not_running", detail, server);
  }
  if (
    !isLocalServer(server) &&
    /could not be reached|connecting to Rex server|no such host|timed out|connection refused/i.test(text)
  ) {
    return new RexError(`Host “${serverDisplayName(server)}” is unreachable`, "host_unreachable", detail, server);
  }
  if (/\bnot found\b/i.test(text) && failure.code === 3) {
    return new RexError("Rex could not find that resource", "not_found", detail, server);
  }
  return new RexError("Unable to run the Rex command", "command_failed", detail, server);
}

export async function runRex(args: string[], options: RunOptions = {}): Promise<string> {
  const binary = await resolveRexBinary();
  const server = await resolveServer(options.server);
  const argv = [...globalArguments(server, options), ...args];

  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      binary,
      argv,
      {
        timeout: options.timeout ?? 30_000,
        maxBuffer: 16 * 1024 * 1024,
        encoding: "utf8",
        signal: options.signal,
        env: childEnvironment(),
      },
      (error, stdout, stderr) => {
        if (error) {
          const failure = error as NodeJS.ErrnoException & { killed?: boolean; code?: number | string | null };
          if (failure.name === "AbortError") return reject(error);
          return reject(
            classifyFailure(server, {
              stderr: String(stderr ?? ""),
              stdout: String(stdout ?? ""),
              message: failure.message,
              killed: failure.killed,
              code: failure.code,
            }),
          );
        }
        resolve(String(stdout ?? ""));
      },
    );
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
  });
}

export function parseJson<T>(output: string, server?: string): T {
  try {
    return JSON.parse(output) as T;
  } catch {
    throw new RexError("Rex returned an unexpected response", "invalid_json", output.slice(0, 2_000), server);
  }
}

export async function runRexJson<T>(args: string[], options: RunOptions = {}): Promise<T> {
  const output = await runRex(args, options);
  return parseJson<T>(output, options.server);
}

export function formatRexError(error: unknown): { title: string; message?: string } {
  if (error instanceof RexError) return { title: error.message, message: error.detail };
  if (error instanceof Error) return { title: error.message };
  return { title: "Unexpected Rex error", message: String(error) };
}

export function unreachableHostOf(error: unknown): string | undefined {
  return error instanceof RexError && error.code === "host_unreachable" ? error.server : undefined;
}
