# opencode-copilot-usage

Shows how much of your GitHub Copilot **AI credits** (formerly premium requests) you have used, directly inside OpenCode, without spending any model requests to look it up.

A private, standalone derivative of [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage), updated for OpenCode V2 (tested against `v2.1.1`). GitHub does not allow a private fork of a public repository, so this repository is a private copy rather than a fork-network member.

## What you get

| Where | What it does | When it runs |
| --- | --- | --- |
| **Terminal UI (TUI)**: sidebar | Shows a "Copilot AI Credits" block in the side panel with the progress bar and `used/total • left`, colored by consumption. Visible with any model. | Loaded when the TUI opens, then refreshed after every Copilot response and with `/copilot-usage-refresh`. |
| **Terminal UI (TUI)**: model costs | Shows the current model's cost in the sidebar, and `/copilot-usage-models` lists every Copilot model with its cost and lets you switch the session model and thinking effort. | Sidebar: always, for the selected model. List: on demand, with `/copilot-usage-models`. |
| **Terminal UI (TUI)**: footer | Keeps a one-line summary next to the model and cost in the prompt footer, only while a `github-copilot` model is selected. | Loaded when the TUI opens, then refreshed after every Copilot response and with `/copilot-usage-refresh`. |
| **Desktop app**: chat message | Posts a one-line summary in the session as an "Atualizações" entry; expand it for the full progress bar. | Only on demand, with `/copilot-usage-chat`. |

None of these calls the model, so checking your usage never consumes AI credits itself.

![Footer indicator in the TUI](./resources/image-tui.png)

### Terminal UI: sidebar

![Sidebar block in the TUI](./resources/image-sidebar.png)

The sidebar block shows the title `Copilot AI Credits`, the progress bar with the percentage, and `used/total • left`. The title and bar change color with consumption: blue below 75%, orange from 75% and red from 90%. Unlike the footer, it is visible with any selected model, because the quota belongs to your account. It shows `Waiting for usage...` until the first quota request completes. If the last successful snapshot is more than ten minutes old, it stays visible and is marked stale with its last-update age. Below the usage, the current model is shown on one line and its cost on the next (`in 200 • out 1000 • cache 10`), when the model is a Copilot model with a known cost.

### Terminal UI: footer

![Footer line in the TUI](./resources/image-footer.png)

The footer line (`Copilot 86.5% • 13155/15200 • 2045 left`) sits next to the model, token and cost information. It is fetched when the TUI starts and updated after every Copilot response and with `/copilot-usage-refresh`, so it reflects the quota as of the last Copilot response. It is only visible while the selected model comes from the `github-copilot` provider and is hidden for any other provider. When the last successful snapshot is more than ten minutes old, the footer keeps showing the value with a `stale` marker.

### Comparing model costs and switching models

![Model cost list in the TUI](./resources/image-models-cost.png)

Run `/copilot-usage-models` (or pick **TUI: compare GitHub Copilot model costs** from the command palette, `ctrl+p`) to open a searchable list of the Copilot models available to you, cheapest first (sorted by output cost). Each row shows `in`, `out` and `cache` costs in **AI credits per 1 million tokens** (1 AI credit = US$ 0.01). The current model is highlighted.

Selecting a model different from the current one switches the model of the session open in the TUI:

1. Pick the model in the cost list.
2. If the model has thinking effort levels, a second list asks for the effort: **Model default** or one of the levels the model offers (for example `low` to `max`).
3. The session switches to that model and effort, and a toast confirms it. Closing either list without choosing cancels the switch.

Selecting the model already in use does nothing, so this command cannot change only the effort of the current model. The command needs a session open in the TUI to switch the model; without one it shows a warning.

The costs come from the model data provided by OpenCode, not from a fixed table in this plugin. They match GitHub's published prices for the default pricing tier. Models that charge more above a long-context threshold, and cache-write prices, are not shown. See [Models and pricing for GitHub Copilot](https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing) for the full tables.

### Choosing where usage is shown in the TUI

By default the usage appears in both the footer and the sidebar. Run `/copilot-usage-display` (or pick **TUI: change where Copilot usage is shown** from the command palette, `ctrl+p`) to cycle through the modes:

| Mode | Footer | Sidebar |
| --- | --- | --- |
| `both` (default) | yes | yes |
| `footer` | yes | no |
| `sidebar` | no | yes |

The change applies immediately and a toast confirms the mode. The choice is saved and survives restarts. The command only exists in the terminal UI and does not appear in the desktop app.

### Desktop app: chat message

![Usage message in the desktop app](./resources/image-tool.png)

The desktop app has no toasts or plugin-controlled header, so the usage is posted into the conversation. Run `/copilot-usage-chat` in a session and an **Atualizações** entry appears with the one-line summary; expand it to see the full progress bar.

The message is a synthetic message posted with `resume: false`, so the model does not reply and no AI credits are spent. Because it is part of the session history, it adds a few input tokens to later turns.

## Commands

| Command | Environment | What happens | Model request? |
| --- | --- | --- | --- |
| `/copilot-usage-refresh` | TUI | Fetches your quota now and refreshes the footer and sidebar. A warning toast appears only if the request fails. | No |
| `/copilot-usage-models` | TUI | Lists Copilot models with their cost in AI credits per 1M tokens, cheapest first. Selecting another model switches the session model and asks for the thinking effort. | No |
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
- `tui.ts` loads the terminal UI part, which provides the footer, the sidebar block, `/copilot-usage-refresh`, `/copilot-usage-models` and `/copilot-usage-display`.

Both files re-export the compiled `dist/` output, so run `npm run build` again after changing the source.

Restart the OpenCode service outside an active session (restarting from inside a session ends it), then reopen the app:

```sh
opencode service restart
opencode plugin list
```

`opencode plugin list` should show `copilot-usage` with the `local` source.

Adding the clone to `plugins` in `opencode.json` or `opencode.jsonc` was tested and did not load the plugin, so use the directory method above.

## How it works

- Resolves the active GitHub Copilot OAuth credential through OpenCode's integration API; it does not read `auth.json`. Non-OAuth credentials are reported as unsupported rather than as a missing sign-in.
- Requests the premium-interaction quota from `https://api.github.com/copilot_internal/user`.
- Sends the token only to that GitHub endpoint; it is never written to this repository, the OpenCode configuration, or the shared cache. Error logs omit raw error objects and credential details.
- The server stores only usage data in `${XDG_STATE_HOME:-~/.local/state}/opencode-copilot-usage/usage.json`. Snapshot updates use a private temporary file followed by an atomic rename; a short-lived lock coordinates writers from multiple OpenCode instances. The TUI requests server-side refreshes through a separate short-lived file signal and never accesses credentials.
- The last successful usage snapshot is retained during transient refresh/API failures. It remains visible when stale, with an explicit stale indicator; logging out clears it from the display.
- To keep the TUI and the desktop app from both reacting to the same session, the TUI writes a short-lived marker (valid for about 30 seconds, refreshed every 10 seconds) for the session it has open under `${XDG_STATE_HOME:-~/.local/state}/opencode-copilot-usage/`. The desktop command checks for that marker and does nothing when it exists.

## Requirements

- OpenCode V2, authenticated with GitHub Copilot.
- A Copilot plan that reports an AI credits quota. Plans with unlimited usage show nothing, because there is no quota to display.

## Troubleshooting

- If `/copilot-usage-chat` or `/copilot-usage-refresh` is not recognized, check that `opencode plugin list` shows `copilot-usage` and that both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/`, then restart the service.
- The footer and sidebar refresh automatically after assistant messages from the `github-copilot` provider, periodically, and with `/copilot-usage-refresh`. The TUI sends refresh requests to the server, which resolves the credential and fetches the quota. If a refresh fails, the last successful value is kept and marked stale when appropriate.
- If the footer or sidebar does not show the Copilot usage, run `/copilot-usage-display` to check the current mode, and check the OpenCode log for `Footer indicator unavailable`.
- If the quota request fails, re-authenticate GitHub Copilot in OpenCode. The plugin does not refresh or store credentials itself.

## Upstream and license

Derived from [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage). Licensed under MIT; see [`LICENSE`](./LICENSE).
