import { beforeEach, describe, expect, it, vi } from "vitest";

const executables = new Set<string>();
const execFile = vi.fn();

vi.mock("@raycast/api", () => import("./helpers/raycast-api"));
vi.mock("node:os", async (original) => ({ ...(await original<typeof import("node:os")>()), homedir: () => "/Users/user" }));
vi.mock("node:fs/promises", () => ({
  access: vi.fn(async (path: string) => {
    if (!executables.has(path)) throw new Error("ENOENT");
  }),
}));
vi.mock("node:child_process", () => ({ execFile: (...args: unknown[]) => execFile(...args) }));

const { preferences, resetRaycast, storage } = await import("./helpers/raycast-api");
const rex = await import("../src/lib/rex");
const { releaseServerPin } = await import("../src/lib/server-selection");

const APP_BINARY = "/Users/user/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex";

type Callback = (error: Error | null, stdout: string, stderr: string) => void;

function respond(stdout: string, stderr = "", error: Error | null = null) {
  const stdin = { end: vi.fn() };
  execFile.mockImplementationOnce((_file: string, _args: string[], _options: unknown, callback: Callback) => {
    queueMicrotask(() => callback(error, stdout, stderr));
    return { stdin };
  });
  return stdin;
}

function failure(code: number | string, extra: Record<string, unknown> = {}) {
  return Object.assign(new Error(`Command failed with ${code}`), { code, ...extra });
}

beforeEach(() => {
  resetRaycast();
  releaseServerPin();
  rex.resetBinaryCache();
  executables.clear();
  execFile.mockReset();
  process.env.PATH = "/usr/bin:/bin";
});

describe("binary lookup", () => {
  it("expands ~ and $HOME in the Rex Binary preference", async () => {
    executables.add("/Users/user/bin/rex");
    preferences.rexPath = "~/bin/rex";
    await expect(rex.resolveRexBinary()).resolves.toBe("/Users/user/bin/rex");
    preferences.rexPath = "$HOME/bin/rex";
    await expect(rex.resolveRexBinary()).resolves.toBe("/Users/user/bin/rex");
  });

  it("refuses a configured binary that is not executable instead of searching", async () => {
    executables.add(APP_BINARY);
    preferences.rexPath = "~/missing/rex";
    await expect(rex.resolveRexBinary()).rejects.toMatchObject({ code: "binary_not_found" });
  });

  it("searches PATH before the app bundle and the fixed locations", () => {
    expect(rex.binaryCandidates("/custom/bin:/usr/bin")).toEqual([
      "/custom/bin/rex",
      "/usr/bin/rex",
      APP_BINARY,
      "/Users/user/.local/bin/rex",
      "/opt/homebrew/bin/rex",
      "/usr/local/bin/rex",
    ]);
  });

  it("finds the binary inside the Rex app bundle when PATH has none", async () => {
    executables.add(APP_BINARY);
    executables.add("/opt/homebrew/bin/rex");
    await expect(rex.resolveRexBinary()).resolves.toBe(APP_BINARY);
  });

  it("prefers a rex on PATH", async () => {
    executables.add("/usr/bin/rex");
    executables.add(APP_BINARY);
    await expect(rex.resolveRexBinary()).resolves.toBe("/usr/bin/rex");
  });

  it("reports binary_not_found when nothing is executable", async () => {
    await expect(rex.resolveRexBinary()).rejects.toMatchObject({
      code: "binary_not_found",
      message: "Rex is not installed or could not be found",
    });
  });
});

describe("runRex", () => {
  beforeEach(() => executables.add(APP_BINARY));

  it("runs the binary directly with --color never and --autostart=false for reads", async () => {
    respond("{}");
    await rex.runRex(["ls", "--json"]);
    const [file, args, options] = execFile.mock.calls[0];
    expect(file).toBe(APP_BINARY);
    expect(args).toEqual(["--color", "never", "--autostart=false", "ls", "--json"]);
    expect(options).toMatchObject({ maxBuffer: 16 * 1024 * 1024, timeout: 30_000 });
  });

  it("lets explicit create actions autostart the server", async () => {
    respond("{}");
    await rex.runRex(["new", "x"], { autostart: true });
    expect(execFile.mock.calls[0][1]).toEqual(["--color", "never", "new", "x"]);
  });

  it("adds -S for a remote host and -C for a client", async () => {
    respond("");
    await rex.runRex(["do", "pane.zoom"], { server: "studio", client: "client:1" });
    expect(execFile.mock.calls[0][1]).toEqual([
      "--color",
      "never",
      "-S",
      "studio",
      "-C",
      "client:1",
      "--autostart=false",
      "do",
      "pane.zoom",
    ]);
  });

  it("targets the stored selection when no server is given", async () => {
    storage.set("selectedServer", "studio");
    respond("");
    await rex.runRex(["ls"]);
    expect(execFile.mock.calls[0][1]).toContain("studio");
  });

  it("strips inherited Rex variables from the child environment", async () => {
    process.env.REX_SERVER = "unix:///tmp/other.sock";
    process.env.REX_BLOCK = "block:1";
    process.env.REX_SESSION = "session:1";
    process.env.REX_CONFIG = "/tmp/init.lua";
    respond("");
    await rex.runRex(["ls"]);
    const env = execFile.mock.calls[0][2].env as NodeJS.ProcessEnv;
    expect(env.REX_SERVER).toBeUndefined();
    expect(env.REX_BLOCK).toBeUndefined();
    expect(env.REX_SESSION).toBeUndefined();
    expect(env.REX_CONFIG).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin:/bin");
    delete process.env.REX_SERVER;
    delete process.env.REX_BLOCK;
    delete process.env.REX_SESSION;
    delete process.env.REX_CONFIG;
  });

  it("writes input to stdin", async () => {
    const stdin = respond("{}");
    await rex.runRex(["do", "-"], { input: "return 1" });
    expect(stdin.end).toHaveBeenCalledWith("return 1");
  });

  it("parses JSON output", async () => {
    respond('{"sessions":[]}');
    await expect(rex.runRexJson(["ls", "--json"])).resolves.toEqual({ sessions: [] });
  });

  it("reports invalid_json for output that does not parse", async () => {
    respond("not json");
    await expect(rex.runRexJson(["ls", "--json"])).rejects.toMatchObject({
      code: "invalid_json",
      message: "Rex returned an unexpected response",
    });
  });

  it("reports server_not_running for a local server with autostart disabled", async () => {
    respond("", "Error: no Rex server is running at /tmp/rex.sock, and autostart is disabled\n", failure(4));
    await expect(rex.runRex(["ls"])).rejects.toMatchObject({
      code: "server_not_running",
      message: "The Rex server is not running",
    });
  });

  it("reports host_unreachable for a remote host", async () => {
    respond(
      "",
      'Error: host "nas" could not be reached:\n  https://nas.tailnet1.ts.net:7297: timed out\n',
      failure(4),
    );
    await expect(rex.runRex(["ls"], { server: "nas" })).rejects.toMatchObject({
      code: "host_unreachable",
      message: "Host “nas” is unreachable",
      server: "nas",
    });
  });

  it("reports a timeout when the process is killed", async () => {
    respond("", "", failure("SIGTERM", { killed: true }));
    await expect(rex.runRex(["ls"])).rejects.toMatchObject({ code: "timeout", message: "The Rex command timed out" });
  });

  it("reports binary_not_found when the binary vanished", async () => {
    respond("", "", failure("ENOENT"));
    await expect(rex.runRex(["ls"])).rejects.toMatchObject({ code: "binary_not_found" });
  });

  it("reports command_failed with stderr as the detail", async () => {
    respond("", "Error: unknown flag: --nope\n", failure(1));
    await expect(rex.runRex(["ls", "--nope"])).rejects.toMatchObject({
      code: "command_failed",
      message: "Unable to run the Rex command",
      detail: "unknown flag: --nope",
    });
  });

  it("reports not_found for unknown targets", async () => {
    respond("", 'Error: session target "session:0" not found\n', failure(3));
    await expect(rex.runRex(["api", "call", "-s", "session:0", "session.view"])).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("formatRexError", () => {
  it("uses the message as title and the detail as body", () => {
    expect(rex.formatRexError(new rex.RexError("A", "command_failed", "B"))).toEqual({ title: "A", message: "B" });
    expect(rex.formatRexError(new Error("plain"))).toEqual({ title: "plain" });
  });
});
