# Changelog

All notable changes to this project, newest first. Each version has a matching `v*` git tag.

## 5.0.0 (2026-12-30)

First public release. The plugin behaves the same as in 4.2.0, so there is nothing to migrate.

### Changed

- The README no longer describes the repository as private, and states that this is an unofficial community plugin that relies on an undocumented GitHub endpoint.
- The package is now named `@jvgirard/opencode-copilot-usage` and can be installed from npm. The plugin id is unchanged, so saved settings are kept.
- Added the copyright line for this project's changes to `LICENSE`, keeping the original one.

## 4.2.0 (2026-12-30)

The desktop GUI plugin is **experimental** and needs **OpenCode 2.6.4 or later** (tested with 2.7.0). The sidebar block is only visible with the Sidebar navigation layout (**Settings → Preferences → Navigation**).

### Removed

- **`/copilot-usage-chat`** and the session markers that kept it from duplicating the TUI indicator. It added messages to the conversation; use the desktop pill and sidebar block instead. The web app and desktop versions older than 2.6.4 no longer have a way to show the usage.

### Added (desktop app)

- **Model costs:** `/copilot-usage-models`, or **Models** in the usage menu, lists Copilot models with their cost and switches the composer's model and thinking effort.
- **Sidebar block** with the usage, at the bottom of the sidebar.
- A notification when usage passes 75% and 90%.

### Changed (desktop app)

- The pill only appears with a `github-copilot` model, and responses from other providers no longer query GitHub.

### Documentation

- README section for the desktop app, with screenshots, a feature comparison between the TUI and the desktop app, and desktop troubleshooting.

### Tests

- New tests for model costs, the usage RPC and the desktop plugin (with a simulated host).

### Upgrading

Restart the desktop app and approve the changed plugin again.

## 4.1.0 (2026-12-30)

### Added

- **Desktop composer pill (experimental):** shows `Copilot 68% • 6597 left` above the message box, with a menu holding the progress bar, `used/total` and a Refresh button. It refreshes after responses without posting anything in the conversation.
- `/copilot-usage-refresh` in the desktop app.
- A `copilot-usage` RPC on the server part, which returns only the usage numbers.

### Upgrading

Run `npm run build`, link the `gui` folder into `~/.config/opencode/plugins/` (see the README), then approve the plugin in the desktop app. OpenCode's GUI plugin API is experimental and may change.

## 4.0.1 (2026-12-30)

### Fixed

- The usage now updates by itself after a Copilot response. GitHub's quota counter lags behind the response, so while the value stays unchanged the plugin asks again about 5, 15, 30, 60 and 120 seconds after the first refresh, then stops.
- A finished execution also triggers the refresh, including in a session other than the one open in the TUI.

### Changed

- Built against `@opencode/plugin` 2.7.0, for OpenCode 2.7.0.

### Upgrading

Update OpenCode to 2.7.0, pull the repository, run `npm install` and `npm run build`, then restart the OpenCode service.

## 4.0.0 (2026-10-26)

### Breaking changes

- **Authentication.** The plugin no longer reads OpenCode's `auth.json`. It uses the GitHub Copilot account connected in OpenCode with `/connect`, through the OpenCode V2 credential system. The connection must be an OAuth sign-in; reconnect with `/connect` otherwise.
- **The server part is required.** OpenCode V2 exposes credentials only to server plugins, so the terminal UI no longer fetches the quota itself. It asks the server part (`index.ts`), which must be installed next to `tui.ts` even if you only use the terminal UI. Without it the footer and sidebar stay empty.

### Changed

- The server fetches the quota and saves only the usage numbers to `${XDG_STATE_HOME:-~/.local/state}/opencode-copilot-usage/usage.json`, readable only by you. The TUI reads that file, so it never handles your credential. Several OpenCode windows can run at the same time without corrupting it.
- The quota is refreshed only on demand, with no timer: when the TUI opens, when OpenCode becomes idle after a completed Copilot response, on `/copilot-usage-refresh` and on `/copilot-usage-chat`. The refresh waits up to 12 seconds for the result.
- If a refresh fails, the last good value stays on screen marked `stale` with its age. A value is never marked stale just because it is old. If GitHub Copilot is disconnected, the value is cleared.
- `/copilot-usage-refresh` shows no toast when it works. It shows a warning toast when the connection is missing or unsupported, when the quota request fails, or when the refresh does not finish. The README lists each message and what to do.
- Error logs never include credential details.
- The marker directory now also follows `XDG_STATE_HOME`.

### Added

- A test suite (`npm test` builds the project and runs 11 tests).
- README sections for upgrading to 4.0, the messages you may see, and development.

### Upgrading

Pull the repository, run `npm install` and `npm run build`, make sure both `index.ts` and `tui.ts` exist in `~/.config/opencode/plugins/copilot-usage/`, then restart the OpenCode service.

## 3.1.0 (2026-10-22)

### Added

- **Model cost in the sidebar:** below the usage, the current model is shown on one line and its cost on the next (`in 200 • out 1000 • cache 10`), for Copilot models with a known cost.
- **`/copilot-usage-models`** (TUI): a searchable list of the Copilot models available to you, cheapest first (sorted by output cost), with `in`, `out` and `cache` costs in AI credits per 1 million tokens (1 AI credit = US$ 0.01).
- Selecting a different model in that list switches the model of the session open in the TUI, then asks for the thinking effort (`Model default` or one of the levels the model offers). Closing either list cancels the switch.
- A screenshot of the model cost list.

### Notes

- Costs come from the model data provided by OpenCode, not from a fixed table in the plugin. They match GitHub's published prices for the default pricing tier.
- Long-context price tiers and cache-write prices are not shown.

## 3.0.0 (2026-10-21)

### Breaking changes

- **The plugin was renamed from `opencode-copilot-usage-toast` to `opencode-copilot-usage`**, in `package.json`, the lockfile, the README and the plugin id.
- The ids of the plugin and its commands changed (`opencode-copilot-usage.refresh` and `.display`). Plugin storage is scoped by id, so the `/copilot-usage-display` choice returns to the default (`both`) after upgrading. Run the command again to choose another option.

### Changed

- **"Premium requests" is now "AI credits"** in the sidebar title (`Copilot AI Credits`), the desktop message, the command description, the package description and the README, following GitHub's move to usage-based billing.
- The quota is still read from the `premium_interactions` field of the response.
- The `toast` keyword was removed from `package.json`.

## 2.0.0 (2025-12-21 upstream, 2026-10-20 to 2026-10-21 OpenCode V2 port)

This version covers two stages that were never released separately, because the version number was not bumped between them: the upstream zero-config change and the private OpenCode V2 port.

### Breaking changes

- **Zero configuration.** The plugin reads the GitHub Copilot token from OpenCode's stored credentials (`auth.json`). `GITHUB_USERNAME`, `GITHUB_PAT` and `COPILOT_QUOTA` are no longer used.
- **The quota now comes from** `https://api.github.com/copilot_internal/user` instead of the billing API.
- **Requires OpenCode V2** (`@opencode/plugin` 2.1.1), using `Plugin.define` with a separate server entry (`index.ts`) and terminal UI entry (`tui.ts`).
- **The usage toast was removed.** The usage is shown in the footer and sidebar instead.

### Added

- **Terminal UI footer:** a one-line summary (`Copilot 83.1% • 12627/15200 • 2573 left`) next to the model and cost, visible only while a `github-copilot` model is selected.
- **Terminal UI sidebar:** a block with the title, the progress bar and `used/total • left`, colored by consumption (blue, orange from 75%, red from 90%), visible with any model.
- **`/copilot-usage-display`** (TUI): cycles where the usage is shown (`both`, `footer`, `sidebar`). The choice is saved and survives restarts.
- **`/copilot-usage-refresh`** (TUI): fetches the quota now and refreshes the footer and sidebar.
- **`/copilot-usage-chat`** (desktop app): posts the usage in the session as a synthetic message with `resume: false`, so no model call is made. It does nothing for a session open in the TUI, using a short-lived marker file under `~/.local/state/opencode-copilot-usage/`.
- Screenshots in `resources/` and a README rewritten as a usage guide, with installation through `~/.config/opencode/plugins/`.

### Changed

- The quota request has a 10-second timeout and validates the response. Used credits never go below zero.
- Session ids are sanitized before they become marker file names, and markers older than 24 hours are removed when the TUI opens.
- The token is read on every request instead of once at startup.
- `@opencode/plugin` is declared as a peer and dev dependency. `engines` requires Node 18 or newer.
- The package author is now `jvgirard`. The old `assets/` screenshot and the legacy `plugin/copilot-usage.ts` file were removed.

## 1.0.2 (2025-12-18)

### Changed

- The percentage is shown beside the progress bar, and the second line shows `used/total • remaining left`.

## 1.0.1 (2025-12-18)

### Changed

- Usage values are shown with decimals instead of being rounded to whole numbers, and the percentage is no longer rounded.

## 1.0.0 (2025-12-18)

Initial release of `opencode-copilot-usage-toast`, from the upstream project [fgonzalezurriola/opencode-copilot-usage](https://github.com/fgonzalezurriola/opencode-copilot-usage).

### Added

- A toast with a progress bar, used and total premium requests, and remaining requests, shown when a session using the `github-copilot` provider becomes idle.
- The toast color follows consumption: informational, warning from 75% and error from 90%.
- Usage read from GitHub's billing API (`/users/{username}/settings/billing/premium_request/usage`).
- Configuration through the environment variables `GITHUB_USERNAME`, `GITHUB_PAT` (a fine-grained token with read-only access to the Plan permission) and `COPILOT_QUOTA`.
- Installation by adding the package to the `plugin` list in `opencode.json`.
