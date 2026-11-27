# PRD: Rex for Raycast

Local Raycast extension that controls Rex (the Superlogical terminal multiplexer) sessions, tabs, panes and coding agents, at feature parity with the Herdr Raycast extension.

- **Reference:** `raycast/extensions` @ `dccfc8877dd0e658295cb4b6d29b4a0a1b79baf8`, `extensions/herdr/` (MIT, author `vlades`)
- **Target Rex:** `0.1.0-preview.25`, control API revision 14 or newer (spike 2: the snapshot works unchanged on revision 14)
- **Distribution:** local only (`npm run dev`), not published to the Raycast Store
- **Status:** draft, written 2026-11-27

## 1. Goal

Every command of the Herdr extension has a Rex counterpart with the same behaviour, wording and shortcuts, except where Rex has no matching concept (section 9). A user who knows the Herdr extension should find every action in the same place.

Done means:

- All 22 commands in section 5 work against the local Rex server.
- The same commands work against a remote host selected in Manage Hosts.
- `npm run check` (build, typecheck, tests, lint) passes.

## 2. Vocabulary mapping

Herdr and Rex nest differently. This mapping is used everywhere below.

| Herdr | Rex | Notes |
|---|---|---|
| Session (one server instance, own socket) | Server / host (`rex -S HOST`) | Local server, or a host from `rex hosts` |
| Workspace | Session | `session:<uuid>`, has a label |
| Tab | Window | Rex's CLI says "window"; the UI and this extension say "tab" |
| Pane | Block | Only `com.superlogical.terminal.shell` blocks are shown as panes |
| Agent | Terminal block running a known agent program | Detected from `program_status`, see section 4.3 |
| Plugin action | Action (`rex actions`, `rex do`) | Defined in `init.lua` or provided by a block type |
| Agent integration | Rex skill and hook (`rex skill`) | Per agent harness |
| Worktree workspace | Session whose directory is a linked Git worktree | Implemented by the extension, see section 5.8 |

User-facing strings use Rex's words: "session", "tab", "pane", "host".

## 3. Verified facts and open risks

Checked on the target machine on 2026-11-27:

| Fact | Evidence |
|---|---|
| The `rex` binary is not on a default `PATH` | It lives in `~/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex` |
| Session, tab and pane tree is available as JSON | `rex api call -s SESSION session.view` returns windows, layers, layout and blocks |
| Agent status is reported natively | `com.superlogical.terminal.program_status` returned `state: "working"`, `app: "claude-code"` for a live Claude Code pane, plus one child record per subagent |
| Status values | `idle`, `working`, `done`, `blocked`, `error`; `kind` is `permission`, `question` or `auth` when blocked; optional `msg`, `title`, `progress` |
| Working directory and foreground process are available | `com.superlogical.terminal.pwd` and `com.superlogical.terminal.process` (`foreground.argv0` was `claude`) |
| Integrations report is JSON | `rex skill status --json` lists harnesses (`claude`, `codex`, `opencode`, `pi`) with per-item `state` |
| Hosts are JSON | `rex hosts --json` |
| The Rex app is a client that can be told to show a session | `rex client ls --json` has `info.kind: "app"`; `rex -C CLIENT do session.select session_id=…` |
| A Lua script can run against the server in one call | `rex do -` reads a script from stdin, with the same API as `init.lua` and access to hosts through `rex.server(LABEL)` |

Answered in milestone 0 (details and evidence in `docs/spikes.md`):

1. **Status for agents other than Claude Code.** Codex reports natively (`app: "codex"`). Cursor and GitHub Copilot report nothing before login and show as Unknown. Others are unverified.
2. **One-call snapshot.** Works: one `rex do -` Lua script returns the whole server (~35 ms locally). The script must `rex.session.attach` each session before `session.view`.
3. **Environment variables.** `/usr/bin/env K=V CMD…` works for agents and for a plain shell (`env K=V $SHELL -l`). `rex split` without `-c` starts in the CLI's own directory, so `-c` is always passed.
4. **Zoom state.** Exposed as `zoomed_block_id` / `tiled_zoomed_block_id` per window.
5. **Raycast sandbox.** Works from `npm run dev`: Raycast's Node finds the binary, pipes the script on stdin and reaches the socket.
6. **Shown session.** Not exposed by any API. Sessions carry no "Focused" tag; anything that must act on what the Rex app shows goes through the app client's own actions (`rex -C APP do pane.…`).

## 4. Architecture

### 4.1 Stack

Same as the reference, so its structure can be followed file by file.

- `@raycast/api`, `@raycast/utils`, React, TypeScript (strict, `noUnusedLocals`, `noUnusedParameters`)
- Vitest for tests, `@raycast/eslint-config`, Prettier (`printWidth: 120`, double quotes)
- Scripts: `dev` (`ray develop`), `build` (`ray build -e dist`), `typecheck`, `test`, `lint`, `fix-lint`, `check` (all four)
- No `publish` script

Layout:

```
src/
  <command>.tsx | <command>.ts      one file per command
  components/                       forms, action panels, pane output
  hooks/use-rex-snapshot.ts
  lib/
    rex.ts                          run the binary, typed wrappers
    snapshot.ts                     build the snapshot
    agents.ts                       detection, status, launch table
    agent-appearance.ts             names, titles, icons
    server-selection.ts             selected host, pinning
    worktrees.ts                    git worktree operations
    reveal.ts                       show a resource in the Rex app
    preferences.ts, shortcuts.ts, prompt-history.ts,
    start-agent-preset.ts, parsers.ts, types.ts, ui.tsx
tests/
assets/agents/
```

### 4.2 Running Rex (`lib/rex.ts`)

- `execFile(binary, [...globalArgs, ...args])`, never a shell. `maxBuffer` 16 MiB, default timeout 30 s, optional `AbortSignal`.
- **Binary lookup**, memoized:
  1. `rexPath` preference, with `~` and `$HOME` expanded. Must be executable, else error `binary_not_found`.
  2. Each `$PATH` directory.
  3. `~/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex`
  4. `~/.local/bin/rex`, `/opt/homebrew/bin/rex`, `/usr/local/bin/rex`
- **Global arguments on every call:**
  - `--color never`
  - `-S <host>` when the selected server is not the local one
  - `--autostart=false` for every read and for the menu bar, so a background refresh never starts a server. Only Open Rex and explicit create actions may autostart.
- **Environment:** strip `REX_SERVER`, `REX_BLOCK`, `REX_SESSION` and `REX_CONFIG` from the child environment so an inherited value never redirects a call.
- **Errors** become `RexError(message, code, detail)`:

| Code | When | Message |
|---|---|---|
| `binary_not_found` | No executable found | "Rex is not installed or could not be found" |
| `server_not_running` | Local server unreachable with `--autostart=false` | "The Rex server is not running" |
| `host_unreachable` | A selected host cannot be reached | "Host “X” is unreachable" |
| `timeout` | Process killed by the timeout | "The Rex command timed out" |
| `invalid_json` | Output did not parse | "Rex returned an unexpected response" |
| `command_failed` | Anything else | "Unable to run the Rex command", detail from stderr |

### 4.3 Snapshot (`lib/snapshot.ts`)

One `RexSnapshot` per refresh, for the selected server:

```ts
type AgentStatus = "working" | "blocked" | "error" | "done" | "idle" | "unknown";

interface SessionInfo { session_id; label; focused; tab_count; pane_count; agent_status?; worktree?: WorktreeInfo }
interface TabInfo     { window_id; session_id; label; number; focused; pane_count; agent_status?; zoomed_block_id? }
interface PaneInfo    { block_id; window_id; session_id; label; focused; cwd?; title?; foreground?: { name; argv0; pid } }
interface AgentInfo extends PaneInfo {
  kind: string;              // normalized agent kind, e.g. "claude"
  agent_status: AgentStatus;
  blocked_kind?: "permission" | "question" | "auth";
  message?: string;          // program_status msg
  progress?: number;
  tasks: { id; title?; state }[];   // child records, e.g. subagents
  updated_at?: string;
}
interface WorktreeInfo { repo_name; repo_root; checkout_path; is_linked_worktree }
interface RexSnapshot  { server; version; api_revision; focused_session_id?; sessions; tabs; panes; agents }
```

Building it:

1. `server.version` for version and API revision. Refuse API revision below 14 with a clear error.
2. `session.list`, then `session.view` per session.
3. For each terminal block: `program_status`, `pwd`, `title`, `process`.
4. Git worktree facts per distinct `cwd`, cached by path (section 5.8).

Implementation is a single Lua script sent to `rex do -` that attaches each session, reads `session.view`, and calls `program_status`, `pwd`, `title` and `process` on every terminal block through `block.method` (spike 2). The CLI fallback was not needed. Git worktree facts are only gathered for this Mac, because the paths of a remote host are not on this machine.

`SessionInfo.focused` is always false: no API reports which session the app shows. A tab is focused when it is its session's active window; a pane when it is that window's focused block.

**Agent detection**, per terminal block:

1. Root `program_status` record with `effective_app` → normalize → known kind. This is the primary path.
2. Otherwise the basename of `process.foreground.argv0`, `invoked_path`, `script` or `name` matches a known agent binary → agent with status `unknown`. `argv0` alone is not enough: Codex reports an absolute path, Cursor's `name` is `node`, Claude Code's `name` is its version.

A status record whose `owner.pid` is not the foreground process while the foreground is a shell again is stale and ignored. An empty `records` list may arrive as `{}`.
3. Otherwise the pane is a plain pane.

**Status mapping:** Rex states map one to one, plus `unknown` for path 2 and for any unrecognized state on a detected agent. `error` is new compared to Herdr and is treated as needing attention.

| Status | Label | Colour | Icon | Needs attention |
|---|---|---|---|---|
| `blocked` | "Needs Attention" | Red | `ExclamationMark` | yes |
| `error` | "Error" | Orange | `XMarkCircle` | yes |
| `done` | "Done" | Green | `CircleFilled` | yes |
| `working` | "Working" | Blue | `Bolt` | no |
| `unknown` | "Unknown" | Yellow | `CircleFilled` | no |
| `idle` | "Idle" | SecondaryText | `CircleFilled` | no |

When blocked, the tag tooltip adds the reason: "Waiting for permission", "Waiting for an answer" or "Waiting for credentials".

Session and tab `agent_status` is the highest-priority status among their agents, in the table's order.

**Agent name:** block label if it is not the default `shell`; else the terminal title unless it is just the product name; else the basename of `cwd` unless that is the home directory; else the agent's title.

### 4.4 Refresh hook (`hooks/use-rex-snapshot.ts`)

- `useCachedPromise` keyed by server, `keepPreviousData: true`, abortable.
- Revalidates every `refreshInterval` seconds while a view is mounted. An in-flight snapshot is aborted on revalidate.
- Cached data read for a different server is discarded, so one host's resources never show under another's name.
- Views show the error view only when there is an error and no data.
- Used by Dashboard, Manage Agents, Prompt Agent, Start Agent, Create Git Worktree, Manage Git Worktrees, Manage Sessions and the menu bar. Hosts, Actions and Integrations refresh manually.

### 4.5 Selected server (`lib/server-selection.ts`)

Resolution order for every call:

1. Explicit argument
2. In-memory pin held by the view on screen
3. Stored selection (`LocalStorage` key `selectedServer`)
4. `defaultServer` preference
5. The local server

An unreachable selected host is never silently replaced. It shows a dedicated view with "Choose Another Host", "Try Again" and "Open Extension Preferences…".

### 4.6 Showing a resource in Rex (`lib/reveal.ts`)

Replaces the reference's terminal focus and launch code, which is not needed because Rex is its own app.

1. Focus inside Rex: `rex focus -s SESSION BLOCK|WINDOW`.
2. If `focusBehavior` is `open`:
   - Find the connected client with `info.kind == "app"` on this machine (`rex client ls --json`): the one whose `info.label` is this Mac's host name, else a `peer` principal, else the first.
   - `rex -C CLIENT do session.select session_id=SESSION [window_id=WINDOW]`.
   - `open -b com.superlogical.rex` (bundle ID verified).
   - Close the Raycast window.
3. If no app client is connected, launch the app with `open -b com.superlogical.rex` and retry step 2 for up to 5 s.
4. If `focusBehavior` is `none`, only step 1 runs and Raycast stays open.

### 4.7 Agent launch table (`lib/agents.ts`)

Herdr maps an agent kind to an executable itself. Rex does not, so the extension owns this table.

| Kind | Title | Command | `program_status` app |
|---|---|---|---|
| `claude` | Claude Code | `claude` | `claude-code` |
| `codex` | Codex | `codex` | to confirm |
| `opencode` | OpenCode | `opencode` | to confirm |
| `gemini` | Gemini CLI | `gemini` | to confirm |
| `cursor` | Cursor | `cursor-agent` | to confirm |
| `pi` | Pi | `pi` | to confirm |
| `copilot` | GitHub Copilot | `copilot` | to confirm |

The full list matches the reference's 22 kinds (claude, antigravity, codex, gemini, cursor, pi, opencode, copilot, devin, droid, kimi, amp, grok, hermes, kilo, kiro, cline, omp, mastracode, qodercli, maki, agy), with the same alias normalization and the same bundled icons. Commands and status app names for the remaining kinds are filled in during milestone 3. A kind whose command is not on the login `PATH` is still listed; the launch fails with the shell's own error.

Agents are started with `--interactive` so `~/.zshrc` additions to `PATH` apply.

## 5. Commands

All commands have subtitle "Rex". Shared behaviour, identical to the reference:

- **Shortcuts:** refresh ⌘⇧R, prompt ⌘⇧P, output ⌘O, rename ⌘R, create ⌘N, create session ⌘⇧N, start agent ⌘⇧A, copy ID ⌘C, copy path ⌘⇧C, delete ⌃X, select ⌘S, manage hosts ⌘⇧S.
- **`runAction`:** animated toast, then success or failure toast. Failure title is the error message, body is the detail.
- **Utility actions** at the end of every panel: "Refresh", "Manage Hosts…", "Open Extension Preferences…", "Open Rex Documentation".
- **Destructive actions** always confirm with an alert.
- **Rules kept from the reference's contract tests:** no shortcut collides with a Raycast-reserved one, `List.EmptyView` never has actions, submenu titles end with "…".

| # | Name | Title | Mode | Default |
|---|---|---|---|---|
| 1 | `dashboard` | Dashboard | view | on |
| 2 | `agents` | Manage Agents | view | on |
| 3 | `prompt-agent` | Prompt Agent | view | on |
| 4 | `start-agent` | Start Agent | view | on |
| 5 | `create-session` | Create Session | view | on |
| 6 | `sessions` | Manage Sessions | view | on |
| 7 | `create-worktree` | Create Git Worktree | view | on |
| 8 | `worktrees` | Manage Git Worktrees | view | on |
| 9 | `hosts` | Manage Hosts | view | on |
| 10 | `actions` | Manage Actions | view | on |
| 11 | `integrations` | Manage Agent Integrations | view | on |
| 12 | `menu-bar` | Agent Status in Menu Bar | menu-bar, 1 m | on |
| 13 | `open-rex` | Open Rex | no-view | on |
| 14 | `focus-attention` | Focus Agent Needing Attention | no-view | on |
| 15 | `new-tab` | New Tab | no-view | off |
| 16 | `split-right` | Split Pane Right | no-view | off |
| 17 | `split-down` | Split Pane Down | no-view | off |
| 18 | `toggle-zoom` | Toggle Pane Zoom | no-view | off |
| 19–22 | `focus-left`, `focus-right`, `focus-up`, `focus-down` | Focus Pane Left / Right / Above / Down | no-view | off |

Herdr has 21 commands. The extra one is Manage Sessions: Herdr's "Manage Sessions" becomes Manage Hosts, and Rex sessions get their own list because they are the unit users switch between most.

### 5.1 Dashboard

- Search placeholder: "Search sessions, tabs, panes, agents, paths on {server}…"
- Filter dropdown: Everything (default), Needs Attention, Sessions, Tabs, Panes, Agents.
- Sections in order, each with a count:
  1. **Needs Attention:** agents with status `blocked`, `error` or `done`. Only shown when non-empty.
  2. **Sessions:** title is the label; subtitle "N tabs · N panes"; accessories: repository tag when it is a worktree, status icon, "Focused" tag.
  3. **Tabs:** title is the label or "Tab N"; subtitle "{session} · N panes".
  4. **Panes:** non-agent panes; subtitle "{session} › {tab}".
  5. **Agents:** agents not already listed in Needs Attention; subtitle is the abbreviated cwd; status tag. A working agent with `progress` shows it as "42%".
  6. **Quick Start**, when there are no panes: "Create Your First Session", "Start an Agent".
- Empty views match the reference, with "Rex" in place of "Herdr".

Actions per item:

| Item | Actions |
|---|---|
| Agent | Focus Agent · Prompt Agent ⌘⇧P · View Live Output ⌘O · Interrupt Agent ⌃C · Send Escape ⌘. · Send Key… (Enter, Tab, Shift Tab, arrows) · Rename Agent ⌘R · Copy Pane ID ⌘C · Show in Finder ⌘⇧C · Close Pane ⌃X |
| Session | Focus Session · Create Tab ⌘N · Create Session ⌘⇧N · Create Git Worktree ⌘⇧W · Rename Session ⌘R · Copy Session ID ⌘C · Show in Finder ⌘⇧C · Close Session ⌃X |
| Tab | Focus Tab · Rename Tab ⌘R · Copy Tab ID ⌘C · Close Tab ⌃X |
| Pane | Focus Pane · View Live Output ⌘O · Run Command ⌘E · Start Agent ⌘⇧A · Split Pane ⌘D · Toggle Zoom ⌘⇧↵ · Send Key… · Rename Pane ⌘R · Copy Pane ID ⌘C · Show in Finder ⌘⇧C · Close Pane ⌃X |

Herdr's "Attach in Terminal" is dropped: focusing already shows the pane in the Rex app.

Sub-forms, same fields and validation as the reference:

- **Rename:** "Name", required.
- **Create Tab:** Label, Working Directory, Environment, "Focus the new tab".
- **Split Pane:** Direction (Right, Down), New Pane Size (One Third, One Half, Two Thirds), Working Directory, Environment, "Focus the new pane".
- **Run Command:** "Command", required. Sent as text followed by Enter.
- **View Live Output:** last `outputLines` lines, unwrapped and trimmed, in a code block. Auto-refreshes. Actions: Refresh Output, Copy Output.

Rex calls:

| Operation | Call |
|---|---|
| Focus | `rex focus -s S TARGET`, then reveal (4.6) |
| Rename | `rex session rename`, `rex window rename`, `rex block rename` |
| Close | `rex session kill`, `rex window close`, `rex block close` |
| Create tab | `rex window new -s S [LABEL] [-c DIR] [--focus=false] --json` |
| Split | `rex split -s S -b B --split=right\|below --ratio PCT [-c DIR] [--focus=false] --json` |
| Zoom | `rex zoom -s S -b B` |
| Keys | `rex send-key -s S -b B KEY…` |
| Run command | `rex send -s S -b B TEXT`, then `rex send-key … enter` |
| Output | `rex capture -s S -b B --trim --unwrap`, keeping the last N lines |

Close confirmations: "Close session “X”?" with "All of its tabs, panes, and running processes will be stopped."; tabs and panes use "Its running processes will be stopped."

### 5.2 Manage Agents

- Search placeholder: "Search agents, names, projects, paths on {server}…"
- Filter: All Agents, Needs Attention, Error, Done, Working, Idle, Unknown.
- One row per agent: icon, name, subtitle "{session} › {tab}", status tag, "Focused" tag. Agent actions as in 5.1.
- A detail side panel (toggle ⌘I) shows the status message, the blocked reason, progress and the task list. This is new compared to the reference and uses data only Rex provides.
- Trailing item "Start Another Agent" or "Start Your First Agent".

### 5.3 Prompt Agent

- Argument: `prompt` (optional text). Launch context: `blockId`.
- Form: "Agent" dropdown ("{name} — {Status}"), "Prompt" text area (required, markdown enabled).
- Actions: Send Prompt, Use Previous Prompt ⌘⇧P, Paste Clipboard ⌘⇧V.
- Sending: `rex send -s S -b B TEXT`, then `rex send-key … enter` after 150 ms. Multi-line prompts are sent as one bracketed paste: a `rex do -` script calls `block.event` with `{ type = "paste", payload = { text } }` (spike 2; `terminal.write` has no paste mode).
- If the agent is gone at submit time: failure toast "Choose a live agent".
- Closes Raycast when `closeAfterPrompt` is on, otherwise pops.
- **Prompt history:** `LocalStorage` key `prompt-history-v1`, 30 entries, newest first, deduplicated on text and target. List with Use Prompt, Copy Prompt ⌘C, Clear Prompt History ⌃X (confirmed).

### 5.4 Start Agent

- Arguments: `kind` (dropdown), `destination` (New Session, Split Focused Pane Right, Split Focused Pane Down), `prompt`.
- Form:
  - **Agent** (stored, default `claude`)
  - **Name** (default is the kind, or `{kind}-2`, `{kind}-3`… when taken; validated against `^[a-z][a-z0-9_-]{0,31}$`)
  - **Destination:** "Available Panes" (terminal panes with no agent, whose foreground process is a shell), then "New Tab in {session}" per session, "New Session", "Split Focused Pane Right", "Split Focused Pane Down"
  - **Working Directory** and **Environment**, only when the destination creates something
  - **Arguments** (shell-word parsed)
  - **Initial Prompt**
  - **Focus after starting** (stored, default on)
- Actions: Start Agent, Create Quicklink ("Create Quicklink Without Environment" when the environment field is filled).

Submit:

1. Prepare the destination:
   - Existing pane: `rex send` the command line, then Enter.
   - New tab: `rex window new -s S NAME -c DIR --interactive --focus=false --json -- [/usr/bin/env K=V…] CMD ARGS`
   - New session: `rex new NAME -c DIR --interactive --json -- [/usr/bin/env K=V…] CMD ARGS`
   - Split: the app client splits the pane it shows (`rex -C APP do pane.split direction=right|down`), the new pane is found by diffing two snapshots, and the command line is typed into it (with `cd DIR &&` when a directory was chosen). No API names the app's focused pane, so `rex split -b FOCUSED` cannot be used.
2. Set the block label to the name (`rex block rename`).
3. Only when there is an initial prompt: wait until the pane reports a `program_status` record for the agent in a state other than `working` (Codex reports `working` while it loads), up to 60 s, polling every 500 ms. If the agent never reports (spike 1: Cursor, Copilot), fall back to waiting until the foreground process is the agent and the screen has been stable for 1 s, and at least 2 s have passed.
4. Send the initial prompt, if any.
5. Focus and reveal when "Focus after starting" is on.

Quicklinks serialize kind, name, destination, cwd, arguments, prompt and focus. Environment variables are never serialized.

### 5.5 Create Session

Replaces Create Workspace.

- Form: Project Directory, Label (defaults to the folder name), Environment, "Focus the new session".
- `rex new LABEL -c DIR --json`, then reveal when focus is on.
- No field is required. Without a directory the session starts in the home directory.

### 5.6 Manage Sessions

New list, no direct Herdr equivalent.

- Rows in server order: label, subtitle "N tabs · N panes · {cwd}", status icon, "Focused" tag.
- Actions: Focus Session, Create Tab ⌘N, Create Session ⌘⇧N, Rename Session ⌘R, Move Up ⌘⌥↑ / Move Down ⌘⌥↓ (`rex session move`), Copy Session ID ⌘C, Show in Finder ⌘⇧C, Close Session ⌃X.

### 5.7 Create Git Worktree

- **Source Session** dropdown: sessions whose directory is inside a Git repository. Empty view when there are none: "No Source Session" / "Create a session for a Git repository first."
- Fields: Branch (required), Base Ref (placeholder "HEAD (default)"), Checkout Path (placeholder shows the resolved default), Session Label (defaults to the branch), "Focus the new worktree session".
- Submit:
  1. `git -C REPO worktree add [-b BRANCH] PATH [BASE]`. An existing local branch is checked out; otherwise the branch is created from Base Ref or HEAD. Timeout 120 s.
  2. `rex new LABEL -c PATH --json`.
  3. Reveal when focus is on.
- If step 2 fails, the worktree is left in place and the toast says so with its path.

### 5.8 Manage Git Worktrees

- Lists sessions whose directory is a linked worktree.
- Detection per distinct cwd, cached: `git -C DIR rev-parse --show-toplevel --git-dir --git-common-dir`. Linked when the two git directories differ. Repository name is the basename of the main checkout.
- Row: label, subtitle is the checkout path, repository tag, "Focused" tag.
- Actions: Focus Worktree, Create Another Worktree, Show in Finder ⌘⇧C, Copy Repository Root ⌘C, Remove Worktree ⌃X, Force Remove Worktree, Refresh.
- Remove: confirm, `rex session kill SESSION`, then `git -C REPO worktree remove [--force] PATH`. The branch is never deleted. Without `--force`, Git refuses when there are uncommitted changes and the toast shows Git's message; the session is only killed after Git succeeds.

### 5.9 Manage Hosts

Replaces Herdr's Manage Sessions.

- Rows: "This Mac" first, then each host from `rex hosts --json`. Accessories: "Reachable" / "Unreachable" (`rex hosts check`), "Selected", session count when reachable.
- Actions:
  - Select Host ⏎: stores the selection. No app action.
  - Open in Rex ⌘⇧T: selects, then opens the Rex app.
  - Copy Endpoint ⌘C
  - Add Host… ⌘N: form with Label and Endpoint (`rex hosts add LABEL ENDPOINT`)
  - Remove Host ⌃X, confirmed (`rex hosts remove`). Clears the stored selection if it was this host.
  - Refresh ⌘⇧R
- For "This Mac" only: Start Server and Stop Server (`rex server start`, `rex server stop`). Stop confirms with "Every session, pane, agent, and running process on this server will stop."

### 5.10 Manage Actions

Replaces Manage Plugins. Rex has no installable plugins, so the install, enable, disable and uninstall parts have no counterpart.

- **Section "Actions":** entries from `rex actions --json` that have a title. Subtitle is the action name; a tag shows "init.lua" or the block type that provides it.
  - Invoke Action ⏎: `rex do NAME`. Actions that declare arguments open a form generated from the schema first.
  - Copy Action Name ⌘C
- **Section "Configuration":**
  - Reload Configuration (`rex config reload`)
  - Check Configuration: shows `rex config check` output in a detail view
  - Open init.lua in the default editor, Show in Finder

An action that asks a question through `rex.ui.pick` or `rex.ui.input` shows it in the Rex app, not in Raycast. The invoke toast says "Answer in Rex" after 2 s without a result.

### 5.11 Manage Agent Integrations

- Rows from `rex skill status --json`: one per harness, with the agent icon. Subtitle is the skill path. Accessory is the combined state: Current (green), Outdated (orange), Missing, Foreign, Not Detected.
- Actions:
  - Install Integration or Update Integration: `rex skill setup --agent ID --json`
  - Reinstall Integration: same with `--force`, after confirmation when a foreign file would be replaced
  - Uninstall Integration ⌃X, confirmed: `rex skill remove --agent ID`
  - Preview Changes: `rex skill setup --agent ID --dry-run`, shown in a detail view
  - Refresh, Open Integration Documentation

### 5.12 Agent Status in Menu Bar

- Hidden when `showIdleInMenuBar` is off and no agent is blocked, in error, done, working or unknown.
- Icon is the status icon of the leading group, in the order blocked, error, done, working, unknown. Title is that group's count.
- Tooltip: "Rex · {server} · N need attention · N done · N working · N idle".
- Sections "{Status} (N)" in the same order; idle agents in a submenu "Idle (N)…". Clicking an agent focuses and reveals it.
- Footer: Dashboard, Start Agent, Prompt Agent, Open Rex, Refresh, Manage Hosts…, Preferences….
- Failures use `showHUD`, not toasts.
- When the server is unreachable: a first item "Rex Unavailable — Open Rex" or "Host “X” Unreachable — Manage Hosts…".
- Background refresh every minute, plus the normal interval while the menu is open. Never autostarts a server.

### 5.13 No-view commands

| Command | Call | Toast |
|---|---|---|
| Open Rex | `open -b com.superlogical.rex` | "Rex Opened" |
| Focus Agent Needing Attention | first `blocked`, else `error`, else `done`; focus and reveal | "Agent Focused", or failure "No agent currently needs attention" |
| New Tab | `rex -C APP do pane.split direction=right`, then `pane.move_to_new_tab` | "Tab Created" |
| Split Pane Right / Down | `rex -C APP do pane.split direction=right\|down` | "Pane Split Right" / "Pane Split Down" |
| Toggle Pane Zoom | `rex -C APP do pane.zoom` | "Pane Zoom Toggled" |
| Focus Pane Left / Right / Above / Down | `rex -C APP do pane.focus.left\|right\|up\|down` | "Focused Left" … |

The eight quick commands act on the session the Rex app currently shows. No API reports that session, so they run the app client's own actions, which apply to what it shows (spike 6). The app's `client.tab.new` creates a session rather than a tab, so New Tab splits and moves the new pane to its own tab instead. When no app client is connected the command fails with "The Rex app is not connected".

## 6. Preferences

| Name | Type | Title | Default | Notes |
|---|---|---|---|---|
| `rexPath` | textfield | Rex Binary | empty | Auto-detected when empty |
| `defaultServer` | textfield | Default Host | empty | Host label; empty means this Mac |
| `refreshInterval` | dropdown | Refresh Interval | 5 s | 2, 5, 10, 30 seconds |
| `outputLines` | dropdown | Output History | 150 | 80, 150, 300, 600 lines |
| `focusBehavior` | dropdown | After Focusing | Open in Rex | "Open in Rex" or "Keep Raycast Open" |
| `closeAfterPrompt` | checkbox | Prompt Behavior | on | "Close Raycast after sending a prompt" |
| `showIdleInMenuBar` | checkbox | Menu Bar | on | "Show while all agents are idle" |
| `worktreeDirectory` | textfield | Worktree Directory | `~/.rex/worktrees/{repo}/{branch}` | Template; `{repo}` and `{branch}` are replaced, with `/` in the branch turned into `-` |

Dropped from the reference: Terminal Application, Custom Terminal Launcher and Attaching a Session, because Rex is its own app.

## 7. Tests

Vitest, logic only, no React rendering. `@raycast/api` is mocked per test file; `node:child_process` is mocked to capture argv.

Required coverage:

- **`rex.ts`:** binary lookup order and `~` expansion; global arguments (`-S`, `--autostart=false` on reads, `--color never`); environment stripping; every error code.
- **`snapshot.ts`:** tree building from recorded `session.view` fixtures; agent detection by status record and by foreground process; status mapping including unknown states; session and tab status roll-up; agent naming priority.
- **`server-selection.ts`:** resolution order, pinning, clearing on host removal, discarding another server's cached snapshot.
- **`worktrees.ts`:** linked-worktree detection, default path templating, branch-exists versus create, remove ordering (Git first, then kill).
- **`agents.ts`:** kind normalization and aliases, default name collision, launch argv per destination.
- **`start-agent-preset.ts`:** merge order, validation, environment never serialized.
- **`prompt-history.ts`:** cap, dedupe, corrupt value reads as empty.
- **`parsers.ts`:** environment text (`K=V` lines), shell-word parsing of arguments.
- **UI contracts:** the three rules listed in section 5.

Fixtures are real JSON captured from Rex 0.1.0-preview.25, stored under `tests/fixtures/` with host names, user names and paths replaced.

## 8. Milestones

| # | Scope | Exit criteria |
|---|---|---|
| 0 | Spikes 1–5 from section 3 | Each has a written answer in `docs/spikes.md`; sections 4.3, 5.3 and 5.4 updated accordingly |
| 1 | Scaffold, `rex.ts`, snapshot, refresh hook, Dashboard read-only, Open Rex | Dashboard lists real sessions, tabs, panes and agents with correct status |
| 2 | All Dashboard actions and sub-forms, Manage Sessions, Create Session, the 8 quick commands | Every action in 5.1 works; quick commands work from a global hotkey |
| 3 | Manage Agents, Prompt Agent with history, Start Agent with Quicklinks, Focus Agent Needing Attention, launch table completed | An agent can be started, prompted and focused without touching Rex |
| 4 | Menu bar | Counts match the Dashboard; background refresh never starts a server |
| 5 | Create and Manage Git Worktrees | Round trip: create, focus, remove, force remove |
| 6 | Manage Hosts, remote host support across all commands | Dashboard works against a remote host |
| 7 | Manage Actions, Manage Agent Integrations | Actions invoke; integrations install and uninstall |
| 8 | README, icons, full `npm run check` | Section 1's definition of done |

## 9. Non-goals and gaps

- **No Raycast Store publication.** Local extension only.
- **No plugin install, enable, disable or uninstall.** Rex has no plugin system; Manage Actions covers invoking actions.
- **No terminal picker, custom launcher or "switch session in place".** These exist in Herdr only because it runs inside another terminal.
- **No per-session running or stopped state.** Rex sessions are always live while the server runs. The equivalent state is host reachability.
- **No non-terminal blocks.** Filesystem, tunnel and onboarding blocks are hidden.
- **macOS only.**

## 10. Open questions

Resolved for this implementation with the defaults stated here: worktrees use the `worktreeDirectory` template from section 6; the block label is the agent name; the Dashboard shows every session; agents that report nothing show as Unknown.


1. **Worktree location.** The default in section 6 is a new directory. Existing worktrees on the target machine live under `~/.herdr/worktrees/<repo>/<branch>` and there are `worktree_picker_popup` and `jira_worktree_popup` actions in `init.lua`. Should the extension default to that location, or call those actions instead of running Git itself?
2. **Agent names.** Using the block label as the agent name means renaming an agent renames the pane. Acceptable, or should names be stored by the extension?
3. **Scope of the snapshot.** The Dashboard shows every session on the server. With many sessions, should it default to the session the app is showing, with a filter for the rest?
4. **Agents without status.** If spike 1 shows that some agents never report status, is "Unknown" acceptable for them, or should the extension infer working and idle from screen activity?
5. **Extension name.** `raycast-rex` for the repository and "Rex" as the title; the title may clash if an official Rex extension appears.
