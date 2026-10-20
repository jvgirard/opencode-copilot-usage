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

Add the absolute path to the clone to the `plugins` array in `opencode.json` or `opencode.jsonc`, preserving any existing plugins:

```jsonc
{
  "plugins": [
    "oh-my-opencode-slim",
    "/absolute/path/to/opencode-copilot-usage"
  ]
}
```

Restart OpenCode after changing the configuration. In the terminal UI, run `/copilot-usage` to request usage immediately. Automatic toasts appear when a session using the `github-copilot` provider becomes idle.

## Desktop app

The desktop app has no TUI toasts, so the server entrypoint registers a `copilot_usage` tool and a `/copilot-usage-chat` command (the TUI uses `/copilot-usage-toast`). The result is shown in the chat. Running the command uses one model request, because the model calls the tool.

## How it works

- Reads the GitHub Copilot refresh token from OpenCode's local `auth.json`.
- Requests the premium-interaction quota from `https://api.github.com/copilot_internal/user`.
- Sends the token only to that GitHub endpoint; it is not written to this repository or the OpenCode configuration.

## Requirements

- OpenCode V2, authenticated with GitHub Copilot.
- The toast and `/copilot-usage-chat` command (the TUI uses `/copilot-usage-toast`) run in the OpenCode terminal UI (TUI).

## Troubleshooting

- If `/copilot-usage` is not recognized, confirm the local path is in the `plugins` array and restart OpenCode.
- Automatic usage toasts only appear for assistant messages using the `github-copilot` provider.
- If the quota request fails, re-authenticate GitHub Copilot in OpenCode. The plugin does not refresh or store credentials itself.

## Upstream and license

Derived from [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage). Licensed under MIT; see [`LICENSE`](./LICENSE).
