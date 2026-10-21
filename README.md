# opencode-copilot-usage-toast

Shows how much of your GitHub Copilot **premium requests** quota you have used, directly inside OpenCode, without spending any model requests to look it up.

A private, standalone derivative of [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage), updated for OpenCode V2 (tested against `v2.1.1`). GitHub does not allow a private fork of a public repository, so this repository is a private copy rather than a fork-network member.

## What you get

| Where | What it does | When it runs |
| --- | --- | --- |
| **Terminal UI (TUI)**: toast | Pops up a toast with a progress bar, percentage, used/total and remaining requests. | Automatically, when a session using the `github-copilot` provider becomes idle. Also on demand with `/copilot-usage-toast`. |
| **Terminal UI (TUI)**: sidebar | Shows a "Copilot Premium Requests" block in the side panel with the progress bar and `used/total • left`, colored by consumption. Visible with any model. | Loaded when the TUI opens, then refreshed every time the toast is shown. |
| **Terminal UI (TUI)**: footer | Keeps a one-line summary next to the model and cost in the prompt footer, only while a `github-copilot` model is selected. | Loaded when the TUI opens, then refreshed every time the toast is shown. |
| **Desktop app**: chat message | Posts a one-line summary in the session as an "Atualizações" entry; expand it for the full progress bar. | Only on demand, with `/copilot-usage-chat`. |

None of these calls the model, so checking your usage never consumes premium requests itself.

### Terminal UI: toast

![Toast in the TUI](./resources/image-toast.png)

The toast shows a progress bar, the percentage used, `used/total` and how many requests are left. Its color changes with consumption: informational below 75%, warning from 75% and error from 90%.

It appears on its own after a Copilot response finishes, but only for the session you currently have open in the TUI. Sessions running in other clients do not trigger it. Run `/copilot-usage-toast` (or pick **TUI: show GitHub Copilot usage as a toast** from the command palette, `ctrl+p`) to see it at any moment.

### Terminal UI: footer

![Footer indicator in the TUI](./resources/image-tui.png)

The footer line (`Copilot 83.1% • 12627/15200 • 2573 left`) sits next to the model, token and cost information. It is fetched when the TUI starts and updated whenever the toast is shown, so it reflects the quota as of the last Copilot response. It is only visible while the selected model comes from the `github-copilot` provider and is hidden for any other provider.

### Terminal UI: sidebar

The sidebar block shows the title `Copilot Premium Requests`, the progress bar with the percentage, and `used/total • left`. The title and bar change color with consumption: blue below 75%, orange from 75% and red from 90%. Unlike the footer, it is visible with any selected model, because the quota belongs to your account. It shows `Waiting for usage...` until the first quota request completes.

### Choosing where usage is shown in the TUI

By default the usage appears in both the footer and the sidebar. Run `/copilot-usage-display` (or pick **TUI: change where Copilot usage is shown** from the command palette, `ctrl+p`) to cycle through the modes:

| Mode | Footer | Sidebar |
| --- | --- | --- |
| `both` (default) | yes | yes |
| `footer` | yes | no |
| `sidebar` | no | yes |

The change applies immediately and a toast confirms the mode. The choice is saved and survives restarts. It does not affect the toast. The command only exists in the terminal UI and does not appear in the desktop app.

### Desktop app: chat message

![Usage message in the desktop app](./resources/image-tool.png)

The desktop app has no toasts or plugin-controlled header, so the usage is posted into the conversation. Run `/copilot-usage-chat` in a session and an **Atualizações** entry appears with the one-line summary; expand it to see the full progress bar.

The message is a synthetic message posted with `resume: false`, so the model does not reply and no premium request is spent. Because it is part of the session history, it adds a few input tokens to later turns.

## Commands

| Command | Environment | What happens | Model request? |
| --- | --- | --- | --- |
| `/copilot-usage-toast` | TUI | Fetches your quota, shows the toast and refreshes the footer and sidebar. | No |
| `/copilot-usage-display` | TUI | Cycles where the usage is shown: `both` (default), `footer` or `sidebar`. A toast confirms the new mode. The choice is saved and survives restarts. | No |
| `/copilot-usage-chat` | Desktop app | Fetches your quota and posts it as a message in the current session. | No |

`/copilot-usage-chat` is deliberately inert in a session that is open in the TUI, and the TUI only reacts to its own session. This keeps each environment showing a single, non-duplicated indicator.

## Install from this private repository

Clone the repository, install dependencies, and build:

```sh
git clone https://github.com/jvgirard/opencode-copilot-usage.git
cd opencode-copilot-usage
npm install
npm run build
```

Create a local plugin directory in OpenCode's global plugins folder. OpenCode loads every directory in `~/.config/opencode/plugins/` automatically, so no change to `opencode.json` or `opencode.jsonc` is needed. Replace `/absolute/path/to/opencode-copilot-usage` with the path to your clone:

```sh
mkdir -p ~/.config/opencode/plugins/copilot-usage
cat > ~/.config/opencode/plugins/copilot-usage/index.ts <<'EOF'
export { default } from "/absolute/path/to/opencode-copilot-usage/dist/index.js";
EOF
cat > ~/.config/opencode/plugins/copilot-usage/tui.ts <<'EOF'
export { default } from "/absolute/path/to/opencode-copilot-usage/dist/tui.js";
EOF
```

- `index.ts` loads the server part, which provides `/copilot-usage-chat` for the desktop app.
- `tui.ts` loads the terminal UI part, which provides the toast, the footer, the sidebar block, `/copilot-usage-toast` and `/copilot-usage-display`.

Both files re-export the compiled `dist/` output, so run `npm run build` again after changing the source.

Restart the OpenCode service outside an active session (restarting from inside a session ends it), then reopen the app:

```sh
opencode service restart
opencode plugin list
```

`opencode plugin list` should show `copilot-usage` with the `local` source.

Adding the clone to `plugins` in `opencode.json` or `opencode.jsonc` was tested and did not load the plugin, so use the directory method above.

## How it works

- Reads the GitHub Copilot refresh token from OpenCode's local `auth.json`.
- Requests the premium-interaction quota from `https://api.github.com/copilot_internal/user`.
- Sends the token only to that GitHub endpoint; it is not written to this repository or the OpenCode configuration.
- To keep the TUI and the desktop app from both reacting to the same session, the TUI writes a short-lived marker (valid for about 30 seconds, refreshed every 10 seconds) for the session it has open under `~/.local/state/opencode-copilot-usage/`. The desktop command checks for that marker and does nothing when it exists.

## Requirements

- OpenCode V2, authenticated with GitHub Copilot.
- A Copilot plan that reports a premium-requests quota. Plans with unlimited premium requests show nothing, because there is no quota to display.

## Troubleshooting

- If `/copilot-usage-chat` or `/copilot-usage-toast` is not recognized, check that `opencode plugin list` shows `copilot-usage` and that both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/`, then restart the service.
- The automatic toast only appears for assistant messages using the `github-copilot` provider, and only for the session open in the TUI.
- If the footer or sidebar does not show the Copilot usage, run `/copilot-usage-display` to check the current mode, and check the OpenCode log for `Footer indicator unavailable`.
- If the quota request fails, re-authenticate GitHub Copilot in OpenCode. The plugin does not refresh or store credentials itself.

## Upstream and license

Derived from [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage). Licensed under MIT; see [`LICENSE`](./LICENSE).
