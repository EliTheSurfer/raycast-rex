# Rex for Raycast

Control [Rex](https://www.superlogical.com/rex) sessions, tabs, panes and coding agents from Raycast: start and prompt agents, watch their status in the menu bar, manage sessions, hosts and Git worktrees.

Local extension, not published to the Raycast Store.

## Requirements

- macOS with Raycast
- The Rex app. The extension finds the `rex` binary on `PATH`, inside the Rex app bundle, or in `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. Set **Rex Binary** in the preferences to override.
- Rex control API revision 14 or newer on every host you control.

## Install

```sh
npm install
npm run dev
```

`npm run dev` builds the extension and adds it to Raycast. Stop it with Ctrl-C; the extension stays installed.

## Commands

| Command | What it does |
|---|---|
| Dashboard | Every session, tab, pane and agent on the selected host, with actions for each |
| Manage Agents | Agents with status, blocked reason, progress and subagents (⌘I) |
| Prompt Agent | Send a prompt to a live agent, with history |
| Start Agent | Start one of 22 agents in an idle pane, a new tab, a new session or a split, with an optional first prompt; save the setup as a Quicklink |
| Create Session / Manage Sessions | Create, focus, rename, reorder and close sessions |
| Create Git Worktree / Manage Git Worktrees | Check out a branch into a linked worktree with its own session; remove it again |
| Manage Hosts | Choose which Rex server Raycast controls; add and remove hosts; start and stop this Mac's server |
| Manage Actions | Invoke `init.lua` and block actions; reload or check the configuration |
| Manage Agent Integrations | Install, update, preview and remove Rex's skill and hooks per agent |
| Agent Status in Menu Bar | Agents needing attention, done, working and idle, refreshed every minute |
| Open Rex, Focus Agent Needing Attention | Quick commands |
| New Tab, Split Pane Right/Down, Toggle Pane Zoom, Focus Pane Left/Right/Above/Down | Disabled by default; assign hotkeys. They act on what the Rex app shows |

## How it talks to Rex

- Every call runs the `rex` binary directly (no shell), with `--color never`, `-S HOST` for a remote host, and `--autostart=false` except for explicit create actions and Start Server. Background refreshes never start a server.
- `REX_SERVER`, `REX_BLOCK`, `REX_SESSION`, `REX_CONFIG` and `REX_CLIENT` are removed from the child environment.
- One refresh is one process: a Lua script on `rex do -` returns every session, window, pane, status record, working directory and foreground process.
- Agents are recognized from Rex's program status records (Claude Code, Codex), else from the foreground process, with status Unknown.
- Focusing uses `rex focus`, then asks the Rex app client to show the session and brings the app forward.
- No API reports which session the Rex app shows, so the quick commands and the split destinations of Start Agent run the app's own pane actions.

See `docs/PRD.md` for the full specification and `docs/spikes.md` for what was measured against a real server.

## Development

```sh
npm run check             # build, typecheck, unit tests, lint
npm test                  # unit tests only (Vitest, fixtures from a real Rex server)
npm run smoke             # real rex binary against the local server, inside a throwaway session
npm run test:integration  # extension code against the local server: snapshot, Git worktree round trip
REX_INTEGRATION_AGENT=1 npm run test:integration   # also start Codex and prompt it (uses a few tokens)
REX_INTEGRATION_HOST="studio" npm run test:integration   # also read a remote host
```

The smoke script and the integration tests only touch sessions they create, and kill them when they finish.

## Credits

This extension stands on the shoulders of the wonderful [Herdr Raycast extension](https://github.com/raycast/extensions/tree/main/extensions/herdr) by Vlad (`vlades`) and its contributors. Its thoughtful design — the dashboard, the agent workflows, the care put into every shortcut, toast and empty state — set the bar this project tries to meet, and its clear, well-tested code made it a joy to learn from. The agent icons and several helpers are adapted from it under the MIT License. Thank you for building it and sharing it so generously.

## License

[MIT](LICENSE). Parts adapted from the Herdr extension keep their original MIT notice in [NOTICE](NOTICE).
