# Wishbench plugin market

`plugins.json` is the default plugin market that every Wishbench Hub reads (a Hub can also read other markets: set `HUB_PLUGIN_MARKETS` to a comma-separated list of URLs, or `off`).

> [!WARNING]
> **Nothing listed here is reviewed.** Every plugin from the market shows its publisher and the notice **Marketplace does not review code** in the Hub, before and after you enable it.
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

Generate a registry from a local commit with `node research-hub/tools/registry.mjs <checkout> <commit> [owner/repo]`. It emits an optional package `sha256`; the Hub verifies it before staging the proposal. Source labels identify the publisher. Only downloads of `maihathm/wishbench-plugins` from the default market and GitHub tarball service receive the maintainer label. Updating requires a new owner review.

## What the Hub checks when downloading

- Downloads `https://codeload.github.com/<repo>/tar.gz/<commit>`: the exact pinned commit, never a branch.
- Rejects symlinks, odd paths, more than 200 files or 2 MB, an invalid `plugin.json`, an `id` that does not match, or permissions that differ from this list.
- Skips dot-files and any `data/` folder.

After owner approval, server code runs in a Node permission child with a 128 MiB V8 old-space limit. The UI runs in a sandboxed iframe. On Node 22, network checks run inside the plugin process. The guard restricts socket connections to public destinations for plugins with `net`, optionally to exact `hosts`. A plugin with workspace access and internet access can transmit the data it reads. Review the code before enabling it.

## Removing a plugin from the market

Open an issue or pull request. Removal only stops new downloads; Hubs that already installed it keep their copy until the owner removes it.
