<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Wishbench logo">

# Wishbench

**Bring an idea and some quota. Your agents build the workspace you want.**<br>
**Bring your agents. Keep your data. Review every change.**<br>
Wishbench is a self-hosted web workspace for Claude Code, Codex, Antigravity and any LLM API (Anthropic, OpenAI-compatible, Ollama). Your notes, papers and drafts are plain Markdown files on your own machine; agents read and edit them, and you review and undo every change they make. Use it as a research notebook and paper library, a shared home for your coding agents, or a desk for drafting. It runs as one Node.js process, with no build step and no cloud account.

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

**English** | [Tiếng Việt](README.vi.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **Experimental software.** Wishbench is built with AI-assisted development under human direction and review. It has **not had an independent security audit yet**.
> Agent tool limits and guard hooks are not a real sandbox: CLI agents run with your OS user's permissions. Wishbench handles sensitive files (Claude `.credentials.json`, Codex `auth.json`, API keys, SSH access to GPU hosts), so run it on a machine you control and read [SECURITY](docs/security.md) first.
> It is provided **AS IS**, without warranty of any kind, without liability and without any promise of support.
> You are responsible for your data, your API costs and the actions of the agents you connect.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/overview-dark.webp">
    <img src="docs/screenshots/en/overview-light.webp" alt="Wishbench Overview with a draft agent request, a research question and work awaiting review" width="900">
  </picture>
  <br><sub>Overview page with demo data. The UI speaks English, Tiếng Việt, 简体中文, 日本語, 한국어 and Español.</sub>
</p>

## Three core workflows

**Research.** Agents read your papers and notes, append their own dated entries to `notes.md`, and save results as plain files in the workspace. A pipeline on another server pushes its status, ideas and documents into `research/<name>/`; the Hub shows it as a dashboard, and `mynas context` / `mynas rejected` give agents a summary of the pipeline, including ideas that already failed, before they suggest new ones.

**Agent workspace.** Claude Code, Codex, Antigravity and API models work in one workspace under the same rules. A chat can be handed over to another agent or account, for example when one runs out of quota. Every run is snapshotted; you review the diff and undo one file or the whole run.

**Remote compute.** The GPU page lists local GPUs and SSH hosts: utilization, free VRAM and running jobs (user, PID, run time), read-only. Training pipelines push their results back into the workspace over HTTPS (ingest) or rsync, and fetch your answers to their questions the same way.

## Why Wishbench?

- **Files are the database.** Notes, papers, memory and results are Markdown, YAML, JSON and PDF in one folder. `git`, `rsync`, `grep` and your editor keep working. No database server.
- **Bring any agent.** Claude Code, Codex and Antigravity CLIs, or any API model (Anthropic, OpenAI, OpenRouter, Ollama, LM Studio, vLLM…), all work on the same files under the same rules (`CLAUDE.md` / `AGENTS.md`). Switching agents loses nothing.
- **Review, then keep.** Every agent run is snapshotted before and after. You see a diff per file and undo one file or the whole run.
- **Agents propose, you approve.** Long-lived things (memory, plugins) go into `_proposed/` folders; you approve them in the web UI. Approval records live outside the workspace, where agents cannot write.
- **Runs on your box.** One Node.js process, no build step, no cloud account. Reach it over Tailscale or your own reverse proxy.

## Who is it for?

| You are… | You get… |
|---|---|
| **A student or researcher** | A paper library (one folder per paper, notes by page, notebook photos, PDFs), a dashboard for a remote experiment pipeline, and agents that read your notes before they answer. |
| **A developer** | An agent task board with before/after diffs and per-file undo, a `mynas` CLI, a one-tool MCP server, sandboxed plugins, and a codebase with no build step. |
| **A writer or blogger** | Drafts in `blog/_drafts/` and notes in plain Markdown, with agents that help you draft and edit but never publish anything. Optional: a daily AI digest (10 papers, repos and news, summarized in Vietnamese and English) that the Hub checks and publishes to your GitHub Pages site. |
| **A homelabber / self-hoster** | Docker Compose, systemd units, Tailscale Serve/Funnel recipes, a GPU page for local and SSH hosts, and a quota ledger for your agent subscriptions. |
| **A small team** | Password login with owner and member roles, one shared workspace, token share links with passwords and expiry for people outside. |

## Features

<table>
<tr>
<td width="50%" valign="top">

**Paper & notes library**<br>
One folder per paper (`meta.yaml`, `notes.md`, `paper.pdf`, `photos/`). Filter by status, tag or text; per-page notes; reading progress; stars.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/library-dark.webp"><img src="docs/screenshots/en/library-light.webp" alt="Library with a BibTeX citation ready to import"></picture>
</td>
<td width="50%" valign="top">

**Chat with any agent**<br>
CLI agents and API models in one chat. Sessions resume, keep running when the browser disconnects, and can be **handed over** to another agent or account when one runs out of quota.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/chat-dark.webp"><img src="docs/screenshots/en/chat-light.webp" alt="Completed chat comparing S4 and Mamba, with token usage and estimated cost"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Agent task board with diff & undo**<br>
Each run is snapshotted in a hidden git repo outside the workspace. Review the diff, undo one file or the whole run; undo refuses to overwrite your later edits.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/task-diff-dark.webp"><img src="docs/screenshots/en/task-diff-light.webp" alt="Task diff adding a 4K comparison to the reading plan"></picture>
</td>
<td valign="top">

**Research pipeline dashboard**<br>
A remote pipeline (e.g. on a GPU server) pushes `status.json`, `papers.json` and docs; the Hub shows lanes, ideas, charts and questions you can answer. See [RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/research-dark.webp"><img src="docs/screenshots/en/research-light.webp" alt="Research dashboard"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Files, uploads, editor & history**<br>
Browse, upload, rename and edit Markdown with preview. Uploads never overwrite an existing file. Old versions are kept, conflicting writes are detected, and deleted files go to `.trash/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/files-dark.webp"><img src="docs/screenshots/en/files-light.webp" alt="Reading plan in the Markdown editor with a side-by-side preview"></picture>
</td>
<td valign="top">

**Shared memory**<br>
`memory/MEMORY.md` is an approved index every agent reads at the start of a session. Agents only propose into `memory/_proposed/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/memory-dark.webp"><img src="docs/screenshots/en/memory-light.webp" alt="Memory"></picture>
</td>
</tr>
<tr>
<td valign="top">

**GPU page & quota ledger**<br>
Local GPUs plus SSH hosts: free GPUs, VRAM, running jobs (read-only, fixed commands). Agent quota shown as what is left: Claude Code tokens per 5-hour window (and % left through its status line), Codex % left in the 5-hour and weekly windows, Antigravity from `agy usage`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/gpu-dark.webp"><img src="docs/screenshots/en/gpu-light.webp" alt="GPU page"></picture>
</td>
<td valign="top">

**Plugins with review & sandbox**<br>
Agents write plugins into `plugins/_proposed/`; you read the code and permissions and approve the exact SHA-256. Server code runs in a Node `--permission` child process, UI in a sandboxed iframe, and network access is scoped. [Guide](docs/PLUGINS.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/plugins-dark.webp"><img src="docs/screenshots/en/plugins-light.webp" alt="Reading queue plugin review with its requested permission, source files and SHA-256 digest"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Connect any agent or API**<br>
See which CLIs are installed and signed in, add extra Claude and Codex accounts (`claude setup-token`, or drop in several credential files at once), and add API providers (Anthropic, any OpenAI-compatible endpoint). Pick the model per chat. Keys stay on the server.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/connections-dark.webp"><img src="docs/screenshots/en/connections-light.webp" alt="Connections showing the token counts and estimated costs of two completed runs"></picture>
</td>
<td valign="top">

**Login & security**<br>
Password login with a one-time setup code for the first owner, owner/member roles, rate-limited sign-in, two-step sign-in, signed-in devices, a security log and a configuration check-up. Or use Tailscale identity.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/login-dark.webp"><img src="docs/screenshots/en/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>More features</b></summary>

- **Connections page**: shows which agent CLIs are installed, their version and whether they are signed in; add extra Claude accounts (`claude setup-token` or `.credentials.json`) and Codex accounts (`auth.json`, each with its own `CODEX_HOME`), with bulk import and a setup guide; add API providers (Anthropic, any OpenAI-compatible endpoint). Keys stay on the server.
- **Paper library**: import one or more citations from BibTeX, arXiv or DOI, preview duplicates, export BibTeX, search full text with chats, follow wiki links and restore deleted files from the trash browser.
- **Uploads and attachments**: upload files to the workspace or inbox without overwriting existing files; attach up to four files and four images to a chat.
- **Model picker**: choose the model (and effort, where the CLI supports it) per chat, per task and per handover; shown on each answer and on task cards.
- **Appearance**: per-user theme, accent colour, density and background (preset gradients or your own image, with dim and blur that keep text readable).
- **Built-in API agent**: for API models, the Hub runs its own agent loop with five tools (`list_dir`, `read_file`, `search`, `write_file`, `append_log`). Writes are limited to `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/` and `papers/<slug>/` (paper notes append-only). No shell, no network. Same snapshots, undo and review as CLI agents.
- **Login and security**: password login with owner/member roles, a one-time setup code, two-step sign-in with recovery codes, signed-in device management, a security log and a configuration check-up, or Tailscale identity. See [Security](#security-model).
- **Share service**: the only internet-facing part. Token links to artifacts in `shares/` or files in the workspace, with password, expiry, view limits, revocation, and editable links with version history and diff.
- **Ingest service**: an HTTPS endpoint (Basic auth, scrypt-hashed passwords) that lets a pipeline server write a fixed set of files into `research/<name>/` and fetch your feedback.
- **`mynas` CLI and one-tool MCP**: accent-insensitive search, papers, notes, citation export, pipeline context, rejected ideas, memory proposals, plugins, usage and GPU. The MCP server exposes a single tool that calls the CLI, for agents without a shell. All `mynas` commands also work under `wishbench`, which adds `demo`, `doctor`, `backup` and `restore`.
- **Performance**: overview, chat, activity and memory pages render their own data as it arrives, while quota data refreshes in the background. Static assets and translation dictionaries are cached for faster repeat visits.
- **Command palette** (Ctrl+K), activity log, "needs you" inbox, mobile layout.

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/palette-dark.webp"><img src="docs/screenshots/en/palette-light.webp" alt="Command palette" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/shares-dark.webp"><img src="docs/screenshots/en/shares-light.webp" alt="Share links" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/en/phone-overview.webp" alt="Phone Overview with the agent composer and pending reviews" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/en/phone-paper.webp" alt="Mamba paper in dark mode on a phone, with reading progress at page 14 of 36 and a note on scan latency" width="200">
</p>

</details>

## How it works

```mermaid
flowchart LR
  U["Browser / phone"] -->|"HTTPS via Tailscale Serve<br/>or your reverse proxy"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|read / write| W[("Workspace<br/>Markdown · YAML · JSON · PDF")]
  H -->|spawns| C["CLI agents<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["API models<br/>Anthropic · OpenAI-compatible · Ollama"]
  C <-->|same files, same rules| W
  H -->|before / after| S[("Snapshot repo<br/>~/.config/mynas-hub/shadow.git")]
  H -->|creates links| SH["Share service (:8788)"]
  SH -->|read-only| W
  V["Visitors"] -->|token links| SH
  P["Optional pipeline<br/>(GPU server)"] -->|"ingest (:8789) or rsync"| W
  M["mynas CLI / MCP"] <--> W
```

The Hub never owns your data: it reads and writes the files that agents and you also edit. Workspace rules live in [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md); copy and adapt them. Architecture details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Quick start

> [!IMPORTANT]
> **Give Wishbench its own machine.** Agents run commands as the user that runs Wishbench. Install it on something you use only for this: a spare PC, a VM, a VPS, or the Docker container below. Do not install it on a laptop that holds your SSH keys, password manager or crypto wallets.
> On a VPS, keep the Hub on `127.0.0.1` and reach it through Tailscale or an HTTPS reverse proxy with password login. Never open port 8787 to the internet.

**One line** (Linux; uses Docker when available, otherwise Node.js 22 with systemd user services; run it again to update):

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows** (PowerShell; needs `git` and Node.js 22, or Docker Desktop):

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

It uses Docker with `-Docker`, otherwise runs the Hub and share service as hidden Node processes started at sign-in (a `Wishbench.cmd` in the Startup folder; `-NoAutostart` skips it). Other options: `-Dir`, `-Port`, `-NoStart`. To pass options, download [`install.ps1`](install.ps1) and run `./install.ps1 -Docker`.

The Linux script puts the workspace in `~/wishbench` and the code in `~/wishbench/apps`, starts the Hub on `http://127.0.0.1:8787` and prints the one-time setup code for the first login. Options go after `bash -s --`: `--docker`, `--native`, `--dir DIR`, `--port N`, `--no-start`. It never uses sudo or opens a port beyond 127.0.0.1; to read it first, download [`install.sh`](install.sh) and run `bash install.sh`. The same steps by hand:

**Docker (recommended).** The most contained setup: agents only see the mounted workspace and the container's own home. The image includes Claude Code and Codex. Sign them in with `docker compose exec -it research-hub claude` / `codex login --device-auth`, or from the **Connections** page (a `claude setup-token` token, a Codex `auth.json`). Details, GPUs and limits: [docker/README.md](docker/README.md).

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # one-time code for the first login
```

**Manual** (for Antigravity, local GPUs without the NVIDIA container toolkit, or working on Wishbench itself; Linux, Node.js 22, `git`):

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # the code expects to live in <workspace>/apps
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

Optional: `pdftotext` (poppler-utils), `nvidia-smi`, Tailscale, and the agent CLIs you want (`claude`, `codex`, `agy`), installed and signed in on the host.

The native installer links `wishbench` in `~/.local/bin`. With that directory on your `PATH` and `HUB_ROOT` set to your workspace, `wishbench doctor` checks the local setup. `wishbench demo` starts a disposable sample Hub and prints its URL. Use `wishbench backup file.tar.gz` and `wishbench restore file.tar.gz NEW_FOLDER` for safe workspace archives. `--with-config` includes secrets and should be treated as a password-equivalent archive. The command also prints help when run without a subcommand.

Read [Getting started](docs/getting-started.md) for first sign-in, two-step sign-in, backups and citation import. Read [Security](docs/security.md) before exposing the Hub, and [Plugins](docs/PLUGINS.md) before approving a plugin.

<details>
<summary><b>systemd units, Tailscale, share service, CLI on PATH</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788, share links
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789, only if you use a pipeline
mkdir -p ~/.local/bin
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/wishbench.mjs ~/.local/bin/wishbench
export PATH="$HOME/.local/bin:$PATH" HUB_ROOT=~/wishbench
wishbench doctor
```

`~/.config/systemd/user/research-hub.service`:

```ini
[Unit]
Description=Wishbench
After=network-online.target

[Service]
WorkingDirectory=%h/wishbench/apps/research-hub
ExecStart=/usr/bin/node server.js
Environment=HUB_ROOT=%h/wishbench
Environment=HUB_OWNER_NAME=Alex
Restart=on-failure

[Install]
WantedBy=default.target
```

Create `share-service.service` and `mynas-ingest.service` the same way, then:

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub: inside your tailnet only
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # share links: public
```

Never put the Hub itself on a public Funnel or a public port. Step-by-step: [`docs/getting-started.md`](docs/getting-started.md).

</details>

### First run: sign in

1. Start the Hub and open it. While no owner exists, the server log prints a **one-time setup code** (8 characters).
2. Enter the code, a user name and a password (8+ characters). This creates the **owner**. (Headless alternative: `node apps/tools/hub-user.mjs add <name> --owner`.)
3. Add people as **members** from the Hub or with `node apps/tools/hub-user.mjs add|passwd|remove|list`. Members can use the library, chats, agents and files; only owners manage users, connections and the DEV mode, approve memory and plugins, and create share links.

Passwords are hashed with scrypt; only SHA-256 hashes of session tokens are stored; failed logins are rate-limited. `HUB_AUTH=password` is the default; if you set `HUB_OWNER` (and no `HUB_AUTH`), the Hub uses `tailscale` mode and trusts the identity header from Tailscale Serve. `HUB_AUTH=none` is for local development only.

## Connect your agents

Open **Connections** in the Hub. Everyone can see it; only owners can change it.

| Kind | How | Where credentials live |
|---|---|---|
| **Claude Code** | Install `claude` and sign in on the host. Extra accounts: `claude setup-token`, then add the token on the Connections page, or upload a `.credentials.json` (or `node tools/agent-account.mjs import <file>`). | The CLI's own config (`~/.claude`); extra accounts in `~/.config/mynas-hub/claude-accounts/<name>/` |
| **Codex** | Install `codex` and run `codex login` on the host. Extra accounts: upload an `auth.json` from `codex login` on the Connections page; each runs with its own `CODEX_HOME`. | `~/.codex`; extra accounts in `~/.config/mynas-hub/codex-accounts/<name>/` |
| **Antigravity** | Install `agy` and sign in from a desktop session. The Hub only runs it if its `PreToolUse` guard hook denies a test read of `private/`. | Desktop keyring |
| **Anthropic API** | Add an API key on the Connections page. | `~/.config/mynas-hub/secrets.json` (mode 600) |
| **OpenAI-compatible** | Add a base URL, key and model: OpenAI, OpenRouter, Ollama (`http://127.0.0.1:11434/v1`), LM Studio, vLLM… | same file |

**Security model for agents.** API keys stay on the server and are never sent to the browser. CLI agents run as your user with restricted tool lists (Claude Code `--allowedTools`/`--disallowedTools`, a guard hook for Antigravity, workspace rules for Codex): no `curl`/`wget`/`rm`/`sudo`/`git push`, no `private/` or `.share/`, `research/` read-only, downloads only through `tools/fetch-file.mjs`, which blocks private addresses. API models use the built-in agent with five file tools and **no shell**. Every run of either kind is snapshotted so you can undo it. These are guard rails, not a sandbox: see [`docs/security.md`](docs/security.md).

## Configuration

All configuration is through environment variables.

<details>
<summary><b>Environment variables</b></summary>

| Variable | Used by | Meaning | Default |
|---|---|---|---|
| `HUB_ROOT` | hub, share, ingest, `mynas` | Workspace directory | parent of `apps/` |
| `HOST`, `PORT` | hub, share, ingest | Listen address and port | `127.0.0.1`; `8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`, `tailscale` or `none` (dev only) | `tailscale` if `HUB_OWNER` is set, else `password` |
| `HUB_OWNER` | hub | Tailscale login allowed in (`HUB_AUTH=tailscale`) | empty |
| `HUB_OWNER_NAME` | hub | Name in the greeting and the `memory/MEMORY.md` title | empty |
| `HUB_USERS`, `HUB_SESSIONS` | hub, `tools/hub-user.mjs` | Users (scrypt hashes) and sessions (SHA-256 of tokens) | `~/.config/mynas-hub/users.json`, `sessions.json` |
| `HUB_SECRETS` | hub | API keys for providers (mode 600) | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | Extra allowed `Host` headers, comma-separated | empty |
| `SHARE_BASE_URL` | hub | Public base URL of the share service | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | How often `research/` is checked (ms) | `60000` |
| `CLAUDE_CONFIG_DIR` | hub, `mynas` | Main Claude Code config dir (quota ledger) | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub, `mynas`, `tools/claude-account.mjs` | Extra Claude accounts | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub, `mynas` | Codex home (quota ledger) | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub, `tools/agent-account.mjs` | Extra Codex accounts (one `CODEX_HOME` each) | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`, `HUB_MODE_FILE` | hub | Lock the mode to `user` or `dev`; otherwise the owner's choice in Settings is stored in the file | unset (`user`); `~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | Per-user appearance settings and background images | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | Approved-memory registry | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub, `mynas` | Approved-plugin registry (file hashes) | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | Plugin markets (comma-separated URLs, `off` to disable). Publisher and marketplace review policy are shown separately | Wishbench `registry/plugins.json` |
| `PLUGIN_SOURCES` | hub | Where market downloads came from (repo, commit) | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | Snapshot repo for agent runs | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub, `mynas` | SSH GPU hosts | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | Ingest accounts (scrypt hashes) | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`, MCP | Name written to `activity.log` | `agent` (`mcp` via MCP) |
| `MYNAS_URL`, `MYNAS_NETRC` | `tools/research/*.sh` | Ingest URL and netrc for pipeline push | required, `~/.mynas-netrc` |
| `E2E_TMP`, `E2E_OUT`, `E2E_KEEP` | e2e tests | Temp dir, screenshot dir, keep temp data | OS temp |

</details>

## Security model

**Protected:** the Hub listens on `127.0.0.1` and requires a login (password or Tailscale identity); a `Host` check blocks DNS rebinding; every write needs an `x-hub: 1` header (CSRF); a strict CSP (`script-src 'self'`) applies to the UI and a sandbox CSP to previews; `private/` and `.share/` are never served or given to agents; approvals, snapshots, users, sessions and API keys live in `~/.config/mynas-hub/`, outside the workspace; plugins run under the Node permission model and a sandboxed iframe; share links are owner actions.

**Modes.** **USER** (default) is what this README describes: agents cannot touch the code in `apps/`, run `git` or `node`. **DEV** is for people developing Wishbench itself: the owner turns it on in **Settings → Hub mode** (with a confirmation), and Claude Code may then edit `apps/` and run `node`/`npm test`; Antigravity may write to `apps/`. Agents never commit or push and cannot reach the public repo: the Hub strips git/GitHub credentials from their environment, blocks `git commit`/`push` and `gh`, and the git hooks in `tools/git-hooks/` refuse commits and pushes from Hub agents. You review the changes and commit yourself. `private/`, `.share/` and `site/` stay blocked. A **DEV** badge shows next to the app name while it is on. `HUB_MODE=user|dev` locks the mode (useful for shared servers). Running `node`/`npm` means running arbitrary code, so only use DEV on a machine you control.

**Not protected:** CLI agents run as your OS user, so tool lists and rules reduce risk but do not contain a compromised or prompt-injected agent. On Node 22, plugin network restrictions are an in-process guard rather than an operating-system sandbox. The code has not had an independent security audit.

**Threat model in one paragraph:** Wishbench assumes one trusted owner on a machine they control, a few trusted members, an untrusted internet that can only reach the share service (and optionally ingest), and agents that are helpful but fallible and may read hostile content (web pages, PDFs, pipeline data). The goal is that an agent mistake is visible and reversible, and that strangers cannot reach your workspace. Details and how to report a vulnerability: [`docs/security.md`](docs/security.md).

## Comparison

A rough map of where Wishbench sits. Based on public documentation as of December 2026; other projects move fast, so corrections are welcome.

| | Wishbench | Obsidian + plugins | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| Your data as plain files | ✅ | ✅ | ❌ database | ❌ database | ❌ database + vector store | ⚠️ files + SQLite |
| Self-hosted web UI | ✅ | ❌ desktop app | ✅ | ✅ | ✅ | ❌ desktop app |
| Drives coding-agent CLIs (Claude Code, Codex) | ✅ | ⚠️ community plugins | ❌ | ❌ | ❌ | ❌ |
| API and local models (Ollama etc.) | ✅ | ⚠️ community plugins | ✅ | ✅ | ✅ | ⚠️ plugins |
| Diff + per-file undo of AI edits | ✅ | ⚠️ file recovery snapshots | ❌ | ❌ | ❌ | ❌ |
| Multi-user | ⚠️ owner + members | ⚠️ paid Sync | ✅ | ✅ | ✅ | ⚠️ group libraries |
| Paper library / PDF reading | ⚠️ basic | ⚠️ plugins | ❌ | ❌ | ⚠️ document chat | ✅ excellent |
| RAG over documents | ❌ agents search files | ⚠️ plugins | ✅ | ✅ | ✅ | ❌ |
| Maturity | early, small | mature | mature | mature | mature | very mature |

Pick Zotero for citation management, Open WebUI / LibreChat / AnythingLLM for a polished multi-user chat over models and documents, Obsidian for a best-in-class note editor. Pick Wishbench if you want coding agents and API models to work directly on your own files, with review and undo.

## Roadmap

- [x] Paper library, notes, file editor with history
- [x] Chat with CLI agents, handover between agents and accounts
- [x] Agent task board with snapshots, diff and per-file undo
- [x] Shared memory and plugins with approval and sandbox
- [x] GPU page, quota ledger, research pipeline dashboard
- [x] Docker Compose, example workspace, English README
- [x] Password login with roles, Connections page, built-in API agent
- [x] **UI in 6 languages** (English, Vietnamese, Chinese, Japanese, Korean, Spanish)
- [x] **License: Apache-2.0**
- [x] Agent CLIs usable from the Docker image
- [ ] Tested setup guides for macOS and Windows (WSL2)
- [ ] Experiment receipts written by the pipeline (code, data, parameters, machine)
- [ ] Capture from phone (PWA share target), OCR on demand, duplicate detection
- [ ] Agent SDK package usable without the full Hub (monorepo first, split later)
- [ ] Computer-use adapters (Playwright, Chrome DevTools)
- [ ] Demo video of a real workflow
- [ ] Signed releases

## FAQ

<details>
<summary><b>What does it cost?</b></summary>

Wishbench itself is free to run. You pay for whatever agents you connect: a Claude or ChatGPT subscription for the CLIs, or per-token API usage. Local models through Ollama or LM Studio cost only electricity. The quota ledger helps you see subscription usage.
</details>

<details>
<summary><b>Which agent should I use?</b></summary>

Any of them; they share the same files and rules. CLI agents (Claude Code, Codex) are the most capable at multi-step work. The built-in API agent is simpler and has no shell, which makes it a safer choice for cheap or local models.
</details>

<details>
<summary><b>Can I run it fully offline with local models?</b></summary>

Yes for the Hub and the built-in API agent: point an OpenAI-compatible provider at Ollama (`http://127.0.0.1:11434/v1`), LM Studio or vLLM. Adding papers from arXiv and the Radar plugin need internet. Small local models follow the workspace rules less reliably; review their diffs.
</details>

<details>
<summary><b>Where does my data go?</b></summary>

Your files stay on your machine. Text goes to a model provider only when you (or an agent you started) send it: CLI agents send what they read to their vendor, API providers receive the files the built-in agent reads. With a local model nothing leaves the machine. `private/` is never given to agents.
</details>

<details>
<summary><b>Do I need a GPU?</b></summary>

No. The Hub is a small Node.js app. The GPU page is optional and only shows GPUs you already have (locally or over SSH). A GPU only matters if you want to run local models yourself.
</details>

<details>
<summary><b>Does it work on Windows or macOS?</b></summary>

It is developed on Linux. CI runs a smoke test (server start, files, chat with a file attachment, agent CLI through an npm `.cmd` shim, path checks) and the installer on Ubuntu, Windows and macOS. On Windows, install with `install.ps1` (native Node.js or Docker Desktop); WSL2 also works. Differences on Windows: the GPU page watches machines over SSH only, and there are no systemd units (the installer adds a Startup-folder entry instead). Reports and fixes are welcome: see [how to help test](docs/help-test.md).
</details>

<details>
<summary><b>How do I back it up?</b></summary>

Use `wishbench backup workspace.tar.gz` for the workspace. Add `--with-config` when the archive must also include `~/.config/mynas-hub` (approvals, snapshots, users, API keys and credentials); treat that archive as a secret. Restore into an empty folder with `wishbench restore workspace.tar.gz NEW_FOLDER`.
</details>

<details>
<summary><b>Why plain files instead of a database?</b></summary>

So that every tool and every agent can work on your data without an adapter, so you can leave at any time, and so diffs and undo are just file operations. The cost is that the Hub scans folders instead of running queries, which is fine for a personal or small-team workspace.
</details>

<details>
<summary><b>I am not a researcher. Is this useful?</b></summary>

The paper library and pipeline dashboard are research-flavored, but the core (files + agents + review/undo + memory + plugins) works for any notes, docs or writing. Empty sections simply stay empty.
</details>

<details>
<summary><b>Which languages does the UI support?</b></summary>

English, Tiếng Việt, 简体中文, 日本語, 한국어 and Español. The Hub follows your browser language on first visit; change it on the sign-in screen or in **Settings → Appearance** (saved per account). Agents still answer in the language you write to them. Missing a language or spotted a clumsy translation? See [CONTRIBUTING.md](CONTRIBUTING.md#translations).
</details>

## Contributing

Issues and pull requests are welcome, including AI-written ones, as long as you have reviewed and tested them yourself. Run the end-to-end suite before submitting; regenerate screenshots with [`docs/screenshots/capture.mjs`](docs/screenshots/README.md). Details: [CONTRIBUTING.md](CONTRIBUTING.md).

## Acknowledgements

Built with [Express](https://expressjs.com/), [Multer](https://github.com/expressjs/multer), [yaml](https://eemeli.org/yaml/), the [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) and [Playwright](https://playwright.dev/). Works with [Claude Code](https://www.anthropic.com/claude-code), [Codex](https://github.com/openai/codex), Antigravity, [Ollama](https://ollama.com/) and [Tailscale](https://tailscale.com/). Developed with AI coding agents under human direction and review. Badges by [shields.io](https://shields.io/).

## Star history

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="Star history chart" width="600">
</a>

## License

Wishbench is licensed under the [Apache License 2.0](LICENSE). You may use, modify and redistribute it, including in commercial and closed-source products, as long as you keep the license and copyright notices ([`NOTICE`](NOTICE)) and mark files you changed. The license also grants patent rights from contributors. It comes **AS IS**, without warranty (see the [disclaimer](#disclaimer)).
