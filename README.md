# opencode-copilot-usage

Shows how much of your GitHub Copilot **AI credits** (formerly premium requests) you have used, directly inside OpenCode, without spending any model requests to look it up.

A private, standalone derivative of [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage), updated for OpenCode V2 (tested against `v2.7.0`). GitHub does not allow a private fork of a public repository, so this repository is a private copy rather than a fork-network member.

## What you can do

| Feature | Terminal UI | Desktop app (experimental plugin) |
| --- | --- | --- |
| See usage and credits left | Footer and sidebar | Pill above the message box and sidebar block |
| Hide the one-line summary with other providers | Footer | Pill |
| Refresh after a Copilot response | Yes | Yes |
| Refresh by hand | `/copilot-usage-refresh` | `/copilot-usage-refresh` or **Refresh** |
| Compare model costs and switch model and effort | `/copilot-usage-models` | `/copilot-usage-models` or **Models** |
| Current model's cost always visible | Sidebar | No |
| Notification above 75% and 90% | No | Yes |
| Choose where the usage is shown | `/copilot-usage-display` | No |

The desktop app can also post the usage in the conversation with `/copilot-usage-chat`, which works without the GUI plugin. The web app has not been tested.

## What you get

| Where | What it does | When it runs |
| --- | --- | --- |
| **Terminal UI (TUI)**: sidebar | Shows a "Copilot AI Credits" block in the side panel with the progress bar and `used/total • left`, colored by consumption. Visible with any model. | Loaded when the TUI opens, then refreshed after every Copilot response (see [How it works](#how-it-works)) and with `/copilot-usage-refresh`. |
| **Terminal UI (TUI)**: model costs | Shows the current model's cost in the sidebar, and `/copilot-usage-models` lists every Copilot model with its cost and lets you switch the session model and thinking effort. | Sidebar: always, for the selected model. List: on demand, with `/copilot-usage-models`. |
| **Terminal UI (TUI)**: footer | Keeps a one-line summary next to the model and cost in the prompt footer, only while a `github-copilot` model is selected. | Loaded when the TUI opens, then refreshed after every Copilot response (see [How it works](#how-it-works)) and with `/copilot-usage-refresh`. |
| **Desktop app (experimental)**: pill, sidebar block and model costs | Shows the usage above the message box and at the bottom of the sidebar, lists model costs and switches the model. Requires OpenCode 2.6.4 or later (see [Desktop app: experimental GUI plugin](#desktop-app-experimental-gui-plugin)). | When it appears, after Copilot responses and on demand. |
| **Desktop app**: chat message | Posts a one-line summary in the session as an "Atualizações" entry; expand it for the full progress bar. | Only on demand, with `/copilot-usage-chat`. |

None of these calls the model, so checking your usage never consumes AI credits itself.

![Footer indicator in the TUI](./resources/image-tui.png)

### Terminal UI: sidebar

![Sidebar block in the TUI](./resources/image-sidebar.png)

The sidebar block shows the title `Copilot AI Credits`, the progress bar with the percentage, and `used/total • left`. The title and bar change color with consumption: blue below 75%, orange from 75% and red from 90%. Unlike the footer, it is visible with any selected model, because the quota belongs to your account. It shows `Waiting for usage...` until the first quota request completes. The value stays visible however old it is, because it is still the last real quota. It is marked `stale`, with its age, only when the latest refresh failed. Below the usage, the current model is shown on one line and its cost on the next (`in 200 • out 1000 • cache 10`), when the model is a Copilot model with a known cost.

### Terminal UI: footer

![Footer line in the TUI](./resources/image-footer.png)

The footer line (`Copilot 86.5% • 13155/15200 • 2045 left`) sits next to the model, token and cost information. It is fetched when the TUI starts and updated after every Copilot response and with `/copilot-usage-refresh`, so it reflects the quota as of the last Copilot response. It is only visible while the selected model comes from the `github-copilot` provider and is hidden for any other provider. If the latest refresh fails, the footer keeps showing the last value with a `stale` marker until a refresh succeeds.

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
| `/copilot-usage-refresh` | TUI and desktop app (GUI plugin) | Fetches your quota now and refreshes the footer and sidebar. In the TUI it shows no toast when it works; a warning toast appears only if the refresh fails or does not finish (see [Messages you may see](#messages-you-may-see)), after waiting up to 12 seconds. In the desktop app it updates the pill and the sidebar block. | No |
| `/copilot-usage-models` | TUI and desktop app (GUI plugin) | Lists Copilot models with their cost in AI credits per 1M tokens, cheapest first. Selecting a model switches to it and asks for the thinking effort. | No |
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

- `index.ts` loads the server part. It reads your GitHub Copilot credential and fetches the quota, and it provides `/copilot-usage-chat` for the desktop app. **The terminal UI needs it too**: without `index.ts` the footer and sidebar stay empty.
- `tui.ts` loads the terminal UI part, which provides the footer, the sidebar block, `/copilot-usage-refresh`, `/copilot-usage-models` and `/copilot-usage-display`.

Install both files, even if you only use the terminal UI.

Both files re-export the compiled `dist/` output, so run `npm run build` again after changing the source.

Restart the OpenCode service outside an active session (restarting from inside a session ends it), then reopen the app:

```sh
opencode service restart
opencode plugin list
```

`opencode plugin list` should show `copilot-usage` with the `local` source.

Adding the clone to `plugins` in `opencode.json` or `opencode.jsonc` was tested and did not load the plugin, so use the directory method above.

## Desktop app: experimental GUI plugin

> **Experimental.** It is built on OpenCode's `gui-experimental` plugin API, which may change between releases and stop this plugin from loading or working.
>
> **Minimum version: OpenCode 2.6.4**, the first release with GUI plugin contract `1.22`, which this plugin targets. It has only been tested with `2.7.0`. The terminal UI and the chat message do not depend on it.

![Desktop app with the usage pill and the sidebar block](./resources/image-desktop.png)

### Install

The `gui` folder is the desktop plugin. It needs the server part (`index.ts`) installed as described in [Install](#install-from-this-private-repository). Link the folder into the plugins directory:

```sh
ln -s /absolute/path/to/opencode-copilot-usage/gui ~/.config/opencode/plugins/copilot-usage-gui
```

Restart the desktop app. It asks you to enable the plugin on first run; it requests only `server-rpc`, to ask the server part for the numbers, and never sees your credential. It asks again whenever the files in `gui` change. You can turn it off in **Settings > Extensions > Plugins**.

### Usage pill

![Usage pill with its menu open](./resources/image-desktop-pill.png)

The pill above the message box shows the percentage used and the credits left, and appears only while a `github-copilot` model is selected. Click it for the progress bar, `used/total`, **Refresh** and **Models**.

### Sidebar block

![Usage block in the desktop sidebar](./resources/image-desktop-sidebar.png)

> **The block is only visible with the Sidebar layout.** In **Settings → Preferences → Navigation**, choose **Sidebar** instead of **Tabs**. With tabs there is no sidebar footer to show it in.

It sits at the bottom of the sidebar, with the same content as the pill's menu, and is shown with any selected model.

### Model costs and switching

![Model cost list in the desktop app](./resources/image-desktop-model-switch.png)

**Models**, or `/copilot-usage-models`, lists the Copilot models with their cost in AI credits per 1 million tokens, cheapest output first. Pick a model, then a thinking effort if the model has levels, to switch the composer's model. It needs an open composer.

### Refresh and notifications

The usage is refreshed when the plugin first appears, after a Copilot response (retrying while GitHub's counter has not changed yet), with **Refresh** and with `/copilot-usage-refresh`. A notification appears when usage passes 75% and 90%.

## Upgrading to 4.0

Version 4.0 changes how the plugin authenticates, and it is a breaking change:

- **Authentication.** Before 4.0 the plugin read the GitHub Copilot token from OpenCode's `auth.json`. It now uses the account you connected in OpenCode with `/connect`, through the OpenCode V2 credential system. Nothing to configure, but the connection must be an OAuth sign-in. If you connected differently, reconnect with `/connect`.
- **Server part required.** OpenCode V2 exposes credentials only to server plugins, so the terminal UI no longer fetches the quota itself. It asks the server part, so `index.ts` must be installed next to `tui.ts` even if you only use the terminal UI. Without it the footer and sidebar stay empty.
- **Refresh only on demand.** There is no periodic timer. The quota is fetched when the TUI opens, after each completed Copilot response and with `/copilot-usage-refresh`.
- **New behavior.** A value that fails to refresh is kept and marked `stale` with its age, and `/copilot-usage-refresh` shows a toast only on failure.

To upgrade: pull the repository, run `npm install` and `npm run build`, make sure both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/` (see [Install](#install-from-this-private-repository)), then restart the OpenCode service.

## How it works

- The plugin uses the GitHub Copilot account you connected in OpenCode (`/connect`). It does not read OpenCode's `auth.json`, and you do not need to configure a token.
- The quota comes from `https://api.github.com/copilot_internal/user`. Your credential is sent only to that GitHub endpoint and is never written to the repository, the OpenCode configuration or the files the plugin creates. Error logs never include credential details.
- The quota is not polled periodically. It is fetched when the TUI opens or the desktop plugin first appears, after each completed Copilot response, on `/copilot-usage-refresh` or **Refresh**, and on `/copilot-usage-chat`. GitHub's counter lags behind the response, so if the value has not changed after a response, the TUI and the desktop plugin ask again about 5, 15, 30, 60 and 120 seconds after the first refresh and stops as soon as it changes. OpenCode V2 exposes credentials only to server plugins, so the TUI asks the server part (`index.ts`) to fetch the quota; the terminal UI never handles your credential. The desktop plugin asks the same server part through the `copilot-usage` RPC, which returns only the usage numbers.
- The server saves only the usage numbers to `${XDG_STATE_HOME:-~/.local/state}/opencode-copilot-usage/usage.json`, readable only by you, so the TUI can display them. Several OpenCode windows can run at the same time without corrupting this file.
- The last successful value stays on screen as long as you want it; being old does not make it wrong. If a refresh fails, the value is kept and marked `stale` with its age until the next refresh succeeds. If you disconnect GitHub Copilot, the value is cleared.
- To keep the TUI and the desktop app from both reacting to the same session, the TUI writes a short-lived marker (valid for about 30 seconds, refreshed every 10 seconds) for the session it has open under `${XDG_STATE_HOME:-~/.local/state}/opencode-copilot-usage/`. The desktop command checks for that marker and does nothing when it exists.

## Requirements

- OpenCode V2 (tested with 2.7.0; the experimental desktop GUI plugin needs 2.6.4 or later), with GitHub Copilot connected through `/connect` (OAuth sign-in).
- Both plugin files installed, `index.ts` (server) and `tui.ts` (terminal UI); see [Install](#install-from-this-private-repository). The desktop pill and sidebar block also need the `gui` folder (see [Desktop app: experimental GUI plugin](#desktop-app-experimental-gui-plugin)).
- A Copilot plan that reports an AI credits quota. Plans with unlimited usage show nothing, because there is no quota to display.

## Messages you may see

These warning toasts appear only when you run `/copilot-usage-refresh` in the TUI. In the desktop app, `/copilot-usage-chat` posts the equivalent text in the chat.

| Message | Meaning | What to do |
| --- | --- | --- |
| `GitHub Copilot is not connected in OpenCode; use /connect to sign in` | OpenCode has no GitHub Copilot connection. The footer and sidebar value is cleared. | Run `/connect` and sign in to GitHub Copilot. |
| `GitHub Copilot is connected with an unsupported credential type; reconnect using /connect` | The connection exists but is not an OAuth sign-in, which the plugin needs. | Run `/connect` and sign in again with GitHub Copilot. |
| `Failed to fetch quota` | GitHub did not return a quota (network error, expired sign-in or a plan without a quota). | Try again shortly; if it persists, reconnect with `/connect`. |
| `Failed to fetch quota; showing the last known value from X ago` | GitHub did not return a quota on the latest refresh. The last value is still shown, marked `stale`. | Try again shortly; if it persists, reconnect with `/connect`. |
| `Refresh did not complete; showing the last known value from X ago` | The OpenCode server did not answer within 12 seconds. The last value is still shown, marked `stale`. | Try again shortly. If it keeps happening, restart OpenCode. |
| `No refreshed usage result is available yet; the server may be unavailable...` | The server was still working on the request when the wait ended. | Try again shortly. |
| `No usage snapshot is available yet. Check that the server plugin (index.ts) is installed...` | The server part of the plugin has not produced any usage data. | Make sure `index.ts` is installed next to `tui.ts`, restart OpenCode and try again. |

The desktop plugin shows problems in the pill and in the usage block:

| Text | Meaning |
| --- | --- |
| `Copilot: loading` | The first request has not finished. |
| `Copilot: unavailable` | There is no value to show; open the menu for the reason. |
| `• stale` | The latest refresh failed and the last good value is shown. |
| `Not connected; use /connect` | OpenCode has no GitHub Copilot connection. |
| `Unsupported credential; reconnect with /connect` | The connection is not an OAuth sign-in. |
| `Failed to fetch quota` | The server part did not return a quota. |

## Troubleshooting

- If the desktop pill does not appear, check that a `github-copilot` model is selected and that **Copilot usage** is enabled, with no pending approval, in **Settings > Extensions > Plugins**. Restart the app after updating.
- If the desktop sidebar block does not appear, switch to the Sidebar layout in **Settings → Preferences → Navigation**.
- If the desktop plugin shows `Failed to fetch quota`, check that `index.ts` is installed and run `opencode service restart` outside an active session.

- If the footer and sidebar stay empty, or `/copilot-usage-refresh` reports that no usage snapshot is available, check that `index.ts` is installed next to `tui.ts`; the terminal UI depends on it to fetch the quota.
- If `/copilot-usage-chat` or `/copilot-usage-refresh` is not recognized, check that `opencode plugin list` shows `copilot-usage` and that both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/`, then restart the service.
- If the footer or sidebar does not show the Copilot usage, run `/copilot-usage-display` to check the current mode, and check the OpenCode log for `Footer indicator unavailable`.
- A `stale` marker means the latest refresh failed (or the server did not answer), so the value shown is the last one that worked. It does not appear just because the value is old. Run `/copilot-usage-refresh`; if it stays stale, see the messages above.
- After updating the plugin, run `npm run build` again and restart OpenCode so it loads the new `dist/` output.
- To use a different location for the plugin's files, set an absolute `XDG_STATE_HOME` before starting OpenCode.

## Development

```sh
npm install
npm test    # builds the project and runs the test suite
npx tsc -p gui/tsconfig.json    # type-checks the desktop plugin
```

The tests cover the usage snapshot, model costs, the server RPC and the desktop plugin against a simulated host. They do not render anything: check the TUI and the desktop app by hand after changing the interface.

## Changelog

See [`CHANGELOG.md`](./CHANGELOG.md). Each release has a matching `v*` git tag.

## Upstream and license

Derived from [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage). Licensed under MIT; see [`LICENSE`](./LICENSE).
