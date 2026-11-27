#!/usr/bin/env node
import { execFile } from "node:child_process";
import { accessSync, constants, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "..", "..");
const APP_BINARY = join(
  homedir(),
  "Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex",
);

function findBinary() {
  const candidates = [
    process.env.REX_SMOKE_BINARY,
    ...(process.env.PATH || "").split(delimiter).filter(Boolean).map((directory) => join(directory, "rex")),
    APP_BINARY,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("rex binary not found");
}

const binary = findBinary();
const environment = { ...process.env };
for (const key of ["REX_SERVER", "REX_BLOCK", "REX_SESSION", "REX_CONFIG", "REX_CLIENT"]) delete environment[key];

function rex(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      ["--color", "never", "--autostart=false", ...args],
      { env: environment, timeout: 30_000, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`rex ${args.join(" ")} failed: ${stderr.trim() || error.message}`));
        else resolve(stdout);
      },
    );
    child.stdin.end(input ?? "");
  });
}

const rexJson = async (args, input) => JSON.parse(await rex(args, input));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function snapshotScript() {
  const source = readFileSync(join(root, "src/lib/snapshot.ts"), "utf8");
  const match = source.match(/SNAPSHOT_SCRIPT = `([\s\S]*?)`;/);
  if (!match) throw new Error("SNAPSHOT_SCRIPT not found in src/lib/snapshot.ts");
  return match[1].replaceAll("${TERMINAL_CREATOR}", "com.superlogical.terminal");
}

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function waitFor(name, probe, timeoutMs = 10_000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = await probe();
    if (last) return last;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${name}`);
}

const blocksOf = (view) => (view.windows || []).flatMap((window) => window.layers.flatMap((layer) => layer.blocks || []));

const label = `zz-raycast-smoke-${process.pid}-${Date.now().toString(36)}`;
const directory = mkdtempSync(join(tmpdir(), "rex-smoke-"));
let sessionId;

async function main() {
  const before = await rexJson(["ls", "--json"]);
  if ((before.sessions || []).some((session) => session.label === label)) throw new Error("label collision");

  const created = await rexJson([
    "new",
    label,
    "-c",
    directory,
    "--json",
    "--",
    "/usr/bin/env",
    "REX_SMOKE_VAR=wrapped",
    process.env.SHELL || "/bin/zsh",
    "-l",
  ]);
  sessionId = created.session_id;
  const firstBlock = created.initial_windows?.[0]?.block_ids?.[0];
  const firstWindow = created.initial_windows?.[0]?.window_id;
  check("create session", sessionId && firstBlock && firstWindow, sessionId);
  const owned = (id) => id === sessionId;

  const snapshot = await rexJson(["do", "-", "--json"], snapshotScript());
  const mine = snapshot.sessions.find((session) => owned(session.session_id));
  check("snapshot lists the session", mine && mine.label === label);
  check("snapshot reads block methods", mine && mine.blocks[firstBlock] && "process" in mine.blocks[firstBlock]);
  check("snapshot reports the API revision", snapshot.version?.api_revision >= 14, `rev ${snapshot.version?.api_revision}`);

  await rex(["session", "rename", sessionId, `${label}-renamed`]);
  await rex(["window", "rename", "-s", sessionId, firstWindow, "smoke-tab"]);
  await rex(["block", "rename", "-s", sessionId, firstBlock, "smoke-pane"]);
  const renamed = await rexJson(["api", "call", "-s", sessionId, "session.view"]);
  check(
    "rename session, tab and pane",
    renamed.label === `${label}-renamed` &&
      renamed.windows[0].label === "smoke-tab" &&
      blocksOf(renamed).some((block) => block.block_id === firstBlock && block.label === "smoke-pane"),
  );

  const split = await rexJson([
    "split",
    "-s",
    sessionId,
    "-b",
    firstBlock,
    "--split=right",
    "--ratio",
    "33",
    "-c",
    directory,
    "--focus=false",
    "--json",
  ]);
  const secondBlock = split.block_ids?.[0];
  const afterSplit = await rexJson(["api", "call", "-s", sessionId, "session.view"]);
  check("split pane", secondBlock && blocksOf(afterSplit).length === 2);

  await rex(["focus", "-s", sessionId, secondBlock]);
  const focused = await rexJson(["api", "call", "-s", sessionId, "session.view"]);
  check("focus pane", focused.windows[0].focused_block_id === secondBlock);

  await rex(["zoom", "-s", sessionId, "-b", secondBlock]);
  const zoomed = await rexJson(["api", "call", "-s", sessionId, "session.view"]);
  check("zoom is visible in session.view", (zoomed.windows[0].zoomed_block_id ?? zoomed.windows[0].tiled_zoomed_block_id) === secondBlock);
  await rex(["zoom", "-s", sessionId, "-b", secondBlock, "--off"]);

  await sleep(1_500);
  await rex(["send", "-s", sessionId, "-b", firstBlock, "--", "--dash-marker"]);
  const dashed = await waitFor("leading dash", async () =>
    (await rex(["capture", "-s", sessionId, "-b", firstBlock, "--trim"])).includes("--dash-marker") || undefined,
  );
  check("send text that starts with a dash", dashed);
  await rex(["send-key", "-s", sessionId, "-b", firstBlock, "ctrl+u"]);
  await rex(["send", "-s", sessionId, "-b", firstBlock, "--", 'echo "smoke-env=$REX_SMOKE_VAR"']);
  await rex(["send-key", "-s", sessionId, "-b", firstBlock, "enter"]);
  const paste = `return rex.call("block.event", { session_id = [[\n${sessionId}]], block_id = [[\n${firstBlock}]], event = { type = "paste", payload = { text = [[\necho smoke-line-1\necho smoke-line-2]] } } })`;
  await rex(["do", "-", "-s", sessionId], paste);
  await sleep(150);
  await rex(["send-key", "-s", sessionId, "-b", firstBlock, "enter"]);
  check("send text, keys and a bracketed paste", true);

  const captured = await waitFor("capture", async () => {
    const text = await rex(["capture", "-s", sessionId, "-b", firstBlock, "--trim", "--unwrap"]);
    return /smoke-env=wrapped/.test(text) && /^smoke-line-2$/m.test(text) ? text : undefined;
  });
  check("capture shows the environment wrapper and both pasted lines", Boolean(captured));

  await rex(["block", "close", "-s", sessionId, secondBlock]);
  const afterClose = await rexJson(["api", "call", "-s", sessionId, "session.view"]);
  check("close pane", blocksOf(afterClose).length === 1);
}

let failure;
try {
  await main();
} catch (error) {
  failure = error;
  check("smoke run", false, error.message);
} finally {
  if (sessionId) {
    try {
      await rex(["session", "kill", sessionId]);
      const after = await rexJson(["ls", "--json"]);
      check("close session", !(after.sessions || []).some((session) => session.session_id === sessionId));
    } catch (error) {
      check("close session", false, error.message);
    }
  }
  rmSync(directory, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failure || failed.length ? 1 : 0);
