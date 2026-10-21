# opencode-copilot-usage-toast

A private, standalone derivative of [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage), updated for OpenCode V2. GitHub does not allow a private fork of a public repository, so this repository is a private copy rather than a fork-network member.

It shows GitHub Copilot premium-request usage after a Copilot session and provides an on-demand `/copilot-usage-chat` command (the TUI uses `/copilot-usage-toast`) in OpenCode's terminal UI. Tested against OpenCode `v2.1.1`.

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

The `index.ts` file loads the server part (desktop command). The `tui.ts` file loads the terminal UI part (toasts and footer). Both files re-export the compiled `dist/` output, so run `npm run build` again after changing the source.

Restart the OpenCode service outside an active session, then reopen the app:

```sh
opencode service restart
opencode plugin list
```

`opencode plugin list` should show `copilot-usage` with the `local` source. Automatic toasts appear in the terminal UI when a session using the `github-copilot` provider becomes idle.

Adding the clone to `plugins` in `opencode.json` or `opencode.jsonc` was tested and did not load the plugin, so use the directory method above.

## Desktop app

The desktop app has no TUI toasts, so the server entrypoint registers a `/copilot-usage-chat` command (the TUI uses `/copilot-usage-toast`). The result is shown in the chat. It posts a synthetic message with `resume: false`, so no model request is made.

## How it works

- Reads the GitHub Copilot refresh token from OpenCode's local `auth.json`.
- Requests the premium-interaction quota from `https://api.github.com/copilot_internal/user`.
- Sends the token only to that GitHub endpoint; it is not written to this repository or the OpenCode configuration.

## Requirements

- OpenCode V2, authenticated with GitHub Copilot.
- The toast and `/copilot-usage-chat` command (the TUI uses `/copilot-usage-toast`) run in the OpenCode terminal UI (TUI).

## Troubleshooting

- If `/copilot-usage-chat` or `/copilot-usage-toast` is not recognized, check that `opencode plugin list` shows `copilot-usage` and that both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/`, then restart the service.
- If the footer does not show the Copilot line, check the log for `Footer indicator unavailable`.
- Automatic usage toasts only appear for assistant messages using the `github-copilot` provider.
- If the quota request fails, re-authenticate GitHub Copilot in OpenCode. The plugin does not refresh or store credentials itself.

## Upstream and license

Derived from [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage). Licensed under MIT; see [`LICENSE`](./LICENSE).
