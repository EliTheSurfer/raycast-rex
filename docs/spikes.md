# Milestone 0 spikes

Run on 2026-11-27 against the local Rex server (`rex 0.1.0-preview.25`, API revision 24) and one remote host (`0.1.0-preview.19`, API revision 14). Every write happened inside a throwaway session created for the spikes; no existing session was renamed, sent input, split or killed.

## 1. Status for agents other than Claude Code

**Answer: Codex reports natively; Cursor and GitHub Copilot report nothing (at least until they are logged in and past their first prompt). OpenCode, Gemini CLI, Pi and Amp are not installed here and remain unverified.**

| Agent | `program_status` | Foreground process (`process.foreground`) |
|---|---|---|
| Claude Code | `app: "claude-code"`, states `working` / `done` / `idle`, `msg` carries the current tool, one child record per subagent | `argv0: "claude"`, `name: "2.1.332"` (the version, not the program) |
| Codex | `app: "codex"`, `working` while loading, then `idle` (seconds after the update prompt was dismissed) | `argv0` is the absolute path of the vendored binary, `name: "codex"` |
| Cursor (`cursor-agent`) | no records (stuck at its login screen) | `argv0: ~/.local/bin/cursor-agent`, `name: "node"` |
| GitHub Copilot | no records (stuck at its folder-trust prompt) | `argv0: "copilot"`, `name: "copilot"` |

Consequences:

- Detection must look at `basename(argv0)`, `basename(invoked_path)`, `basename(script)` and `name`; no single field identifies every agent.
- The launch table records `claude-code` and `codex` as confirmed status app names. The others stay "to confirm" and are detected by process, with status **Unknown** (PRD 10.4 default).
- A status record can outlive its program. A record is ignored when its `owner.pid` differs from the foreground pid and the foreground is a shell again.
- `records` is encoded as `{}` (an empty Lua table) rather than `[]` when empty; the parser accepts both.

## 2. One-call snapshot

**Answer: yes.** A Lua script sent to `rex do - --json` returns the whole server in one process: ~35 ms locally for 3 sessions / 9 panes, ~0.9 s against a remote host over Tailscale.

Findings:

- `session.view` from a script fails with `409 conflict: stream is not attached to session` unless the script first calls `rex.session.attach{ session_id = … }`. Attaching each session in turn works; `--all` is not needed.
- Block methods are reachable as `rex.call("block.method", { session_id, block_id, method })`. A failed call returns `nil, err` instead of raising, so the script wraps every call and returns `{ error = … }`.
- `pwd.pwd` is a `file://HOST/path` URL; it is empty for panes whose program never reported OSC 7 (Claude Code's pane had none), so `process.foreground.cwd` is the fallback.
- `rex -S HOST do -` runs the script against that host: remote snapshots need no extra code.
- Multi-line prompts: `block.event` with `{ type = "paste", payload = { text } }` delivers a bracketed paste. Verified: two lines arrived as one paste and both ran after a single Enter. The script is built with Lua long-bracket strings, so no escaping is needed.

The CLI fallback from PRD 4.3 is not needed and was not built.

## 3. Environment variables

**Answer: wrapping works.** `rex new L -c DIR -- /usr/bin/env K=V /bin/zsh -l` gives a normal interactive login shell with `K=V` set (`echo $SPIKE_FOO` printed `bar1`). The same holds for `rex window new … -- env …` and `rex split … -- env …`.

Side findings:

- `rex split` without `-c` starts in **the rex CLI's own working directory**, not the anchor pane's. Raycast's working directory is not meaningful, so every create call now passes `-c` explicitly (the anchor's cwd, or the home folder).
- A wrapped shell's `argv0` is `/bin/zsh` instead of `-zsh`; shell detection uses the basename and ignores the leading dash.

## 4. Zoom state

**Answer: exposed.** Each window in `session.view` carries `zoomed_block_id` (the focused block when zoomed) and `tiled_zoomed_block_id`. Verified by zooming a pane in the throwaway session: both fields named the block, and both cleared on `rex zoom --off`. `rex zoom -s S -b B` toggles.

## 5. Raycast sandbox

**Answer: works.** With `npm run dev` running, the Dashboard was opened through `raycast://extensions/EliTheSurfer/rex/dashboard`. `rex events --json` on the server then showed three short-lived CLI clients (pids 40245, 40870, 41440) about five seconds apart, which is the Dashboard's refresh interval. Each one attached to every session in turn, which only the snapshot script does. So, from Raycast's Node process:

- binary lookup found `rex` (Raycast's `PATH` does not include it; the lookup falls through to the app-bundle path),
- the script reached `rex do -` on stdin,
- the Unix socket under `~/Library/Application Support/rex/` is reachable without extra entitlements.

The child environment is stripped of `REX_SERVER`, `REX_BLOCK`, `REX_SESSION`, `REX_CONFIG` and `REX_CLIENT`; nothing else is needed.

## Other findings that change the PRD

- **Which session the Rex app shows is not exposed.** `client inspect`, `client.list`, `session.list_clients` and events have no "selected session" for a client. Consequences:
  - Sessions never carry a "Focused" tag (tabs and panes still do: a tab is focused when it is its session's active window, a pane when it is that window's focused block).
  - The eight quick commands use the Rex app's own client actions through `rex -C APP do …`, which act on whatever the app shows: `pane.split direction=right|down`, `pane.zoom`, `pane.focus.left|right|up|down`. Verified on the throwaway session.
  - New Tab is `pane.split` followed by `pane.move_to_new_tab`. The app's own `client.tab.new` **created a new session** rather than a tab, so it is not used. Verified on the throwaway session.
  - Start Agent's "Split Focused Pane" destinations split through the app, find the new pane by diffing two snapshots, then type the agent command into it.
- **Reveal:** `rex -C APP do session.select session_id=S [window_id=W]` then `open -b com.superlogical.rex` (bundle ID verified from `~/Applications/Rex.app`).
- **API revision:** the remote host speaks revision 14 and the one-call snapshot works there unchanged. The minimum is lowered from 24 to 14.
- **Error output:** connection failures exit with status 4 (`no Rex server is running at …, and autostart is disabled` locally; `host "X" could not be reached` remotely), unknown targets exit with 3, everything else with 1.
- **Configuration commands** (`rex config reload`) refuse remote callers, so Manage Actions always runs them against this Mac.
