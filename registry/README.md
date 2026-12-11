# Wishbench plugin market

`plugins.json` is the default plugin market that every Wishbench Hub reads (a Hub can also read other markets: set `HUB_PLUGIN_MARKETS` to a comma-separated list of URLs, or `off`).

> [!WARNING]
> **Nothing listed here is reviewed.** Every plugin from the market is shown as **Untrusted** in the Hub, before and after you enable it.
> Downloading a plugin only puts its code in *Pending approval*. Nothing runs until you read the code and permissions and click approve.
> The Hub never enables or updates a market plugin on its own.

## List your plugin

1. Put the plugin in a public GitHub repo: a folder with `plugin.json`, and optionally `server.mjs` and `ui/` (see [docs/PLUGINS.md](../docs/PLUGINS.md)). Run `mynas plugin check <id>` until it passes.
2. Open a pull request that adds one entry to `plugins.json`:

```json
{
  "id": "deadlines",
  "name": "Conference deadlines",
  "description": "Countdown to the submission deadlines in notes/deadlines.md.",
  "author": "your-github-name",
  "repo": "your-github-name/wishbench-deadlines",
  "commit": "<full 40-character commit SHA>",
  "path": "",
  "version": "0.1.0",
  "permissions": ["read:notes"]
}
```

- `commit` pins one exact commit. To publish an update, open a new pull request with the new SHA. Users see the update as a new proposal and approve it again.
- `path` is the plugin folder inside the repo (empty for the repo root).
- `permissions` must match `plugin.json` exactly, or the Hub refuses to download it.
- No npm dependencies, no symlinks, at most 200 files and 2 MB.

## What the Hub checks when downloading

- Downloads `https://codeload.github.com/<repo>/tar.gz/<commit>`: the exact pinned commit, never a branch.
- Rejects symlinks, odd paths, more than 200 files or 2 MB, an invalid `plugin.json`, an `id` that does not match, or permissions that differ from this list.
- Skips dot-files and any `data/` folder.

Then the normal approval flow applies: the plugin runs in a child process under the Node permission model (only the declared folders, no child processes, 128 MB), its UI in a sandboxed iframe. Without `net` the plugin cannot open connections; with `net` it can reach the public internet but not your machine or LAN. A plugin that can read your data **and** use the network could still send that data elsewhere, so the Hub marks that combination as high risk.

## Removing a plugin from the market

Open an issue or pull request. Removal only stops new downloads; Hubs that already installed it keep their copy until the owner removes it.
