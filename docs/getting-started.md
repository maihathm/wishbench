# Getting started

This guide takes you from nothing to a running Hub with at least one agent connected. It assumes Linux; see the [FAQ](../README.md#faq) for macOS and Windows.

> [!WARNING]
> Wishbench is experimental: built with AI-assisted development under human direction and review, with no independent security audit yet, and provided AS IS, without warranty or support. CLI agents run with your OS user's permissions. Read [security.md](security.md) before exposing it to any network.

## 1. Requirements

| Needed | Optional |
|---|---|
| Node.js **22** (`node -v`) | `pdftotext` (`poppler-utils`) for PDF text |
| `git` (snapshots of agent runs) | `nvidia-smi` and SSH keys for the GPU page |
| | Tailscale, for remote access without opening ports |
| | Agent CLIs: `claude`, `codex`, `agy` |

## 2. Create a workspace and install

The workspace is a plain folder. The code is expected at `<workspace>/apps`, because the workspace rules tell agents to run `node apps/tools/fetch-file.mjs`.

```bash
git clone https://github.com/maihathm/wishbench /tmp/wishbench
cp -r /tmp/wishbench/examples/workspace ~/wishbench
mv /tmp/wishbench ~/wishbench/apps
cd ~/wishbench && ln -sf CLAUDE.md AGENTS.md     # Codex and Antigravity read AGENTS.md
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
mkdir -p ~/.local/bin
ln -s ~/wishbench/apps/research-hub/bin/wishbench.mjs ~/.local/bin/wishbench
export PATH="$HOME/.local/bin:$PATH" HUB_ROOT=~/wishbench
```

Open `~/wishbench/CLAUDE.md` and adapt the rules (folder layout, paper format, what agents may do). Every agent reads it.

## 3. Start the Hub

```bash
HUB_ROOT=~/wishbench HUB_OWNER_NAME="Alex" node ~/wishbench/apps/research-hub/server.js
```

The Hub listens on `http://127.0.0.1:8787`. For a permanent setup use the systemd unit in the [README](../README.md#quick-start) or [Docker](../docker/README.md) (the Docker image installs the Claude Code and Codex CLIs by default; build with `--build-arg INSTALL_AGENTS=0` to leave them out, and sign in after the container starts. Antigravity is not included).

The native installer links `wishbench` in `~/.local/bin`. With that directory on your `PATH` and `HUB_ROOT` set to your workspace, use `wishbench doctor` before first sign-in, `wishbench demo` for a disposable local tour, and `wishbench backup workspace.tar.gz` to archive the workspace. Add `--with-config` only when the archive must include login sessions and keys. Restore into a new empty folder with `wishbench restore workspace.tar.gz ~/wishbench-restored`.

`wishbench doctor` checks Node.js, the workspace folders, write access, Git, the Hub port, agent CLIs, free disk space and the permissions on `~/.config/mynas-hub`. Missing optional CLIs are reported as `!!`; the command still shows the suggested install command. `wishbench demo` creates temporary demo data and runs a local Hub with login disabled. Stop it with Ctrl-C. The demo directory is removed when it stops.

Back up the workspace from the directory that contains it:

```bash
wishbench backup workspace.tar.gz
wishbench restore workspace.tar.gz ~/wishbench-restored
```

The restore destination must be empty. The restore command rejects absolute paths, `..` path components, symlinks and special files in the archive. Add `--with-config` to the backup only when you also need `~/.config/mynas-hub`; that archive contains sessions, API keys and agent credentials and must be handled as a secret.

## 4. First sign-in

With the default `HUB_AUTH=password` (used whenever `HUB_OWNER` is not set):

1. Open `http://127.0.0.1:8787`. Because no owner exists yet, the server output (or `journalctl --user -u research-hub`) now shows a **one-time setup code** of 8 characters.
2. Enter the code, choose a user name (lowercase letters, digits, `.`, `-`, `_`) and a password of at least 8 characters. This account is the **owner**.
   On a headless box you can skip the browser step: `node ~/wishbench/apps/tools/hub-user.mjs add <name> --owner` (asks for the password without echo).
3. Add people from the Hub, or with `node ~/wishbench/apps/tools/hub-user.mjs add <name>` (member), `passwd <name>`, `remove <name>`, `list`. It writes the same `users.json` as the Hub. What members can and cannot do: [security.md](security.md#roles).

Other modes:

- `HUB_AUTH=tailscale` (the default when `HUB_OWNER` is set): put the Hub behind `tailscale serve --bg 8787` and set `HUB_OWNER=<your Tailscale login>`. The Hub uses the identity header added by Tailscale Serve and rejects proxied requests without one.
- `HUB_AUTH=none`: no login. Only for development on a machine nobody else can reach.

## 5. Turn on two-step sign-in

After the first sign-in, open **Settings → Security**. Choose **Turn on two-step sign-in**, enter the current password, then scan the QR code with an authenticator app or enter the displayed key. Enter the current six-digit code to confirm. Wishbench uses a 30-second TOTP window and accepts the adjacent time step to allow for a small clock difference.

Wishbench then shows eight recovery codes. Save them immediately. Each code works once in place of the six-digit code. The codes are shown only during setup. Enabling two-step sign-in signs out the account's other devices. The next sign-in asks for the password and a TOTP or recovery code.

If the phone and recovery codes are lost, run this on the Hub machine:

```bash
node apps/tools/hub-user.mjs 2fa-off <name>
```

This disables two-step sign-in and signs out every session for that account. Sign in with the password and enroll a new authenticator. The command is for a local administrator and does not print any secret.

## 6. Connect agents

Open **Kết nối** (Connections). It shows each agent CLI: installed or not, version, signed in or not.

### Claude Code

```bash
npm install -g @anthropic-ai/claude-code   # or the installer from Anthropic
claude                                       # sign in once, interactively
```

Extra accounts (e.g. a second subscription to fall back on when the first hits its limit): run `claude setup-token` (recommended), then paste the token under **Tài khoản agent** (Agent accounts) on the Connections page. You can also upload a `.credentials.json` copied from another machine (`~/.claude/.credentials.json` on Linux and Windows; on macOS the login lives in the Keychain, so use `setup-token` there). Each account gets its own config dir under `~/.config/mynas-hub/claude-accounts/<name>/`, and appears as "Claude Code (<name>)" in the agent picker. The **⇄ Bàn giao** (handover) button in a chat moves the conversation to another agent or account with a context pack.

### Codex

```bash
npm install -g @openai/codex
codex login
```

Extra Codex accounts: run `codex login` on any machine, then upload its `auth.json` (`~/.codex/auth.json`, or `%USERPROFILE%\.codex\auth.json` on Windows) on the Connections page. It is stored in `~/.config/mynas-hub/codex-accounts/<name>/auth.json` and appears as "Codex (<name>)"; it runs with that directory as `CODEX_HOME`.

### Importing several account files at once

Drop several files on the import zone (or pick them). The Hub detects each file's type from its content, suggests a name from the file name (`claude_2.json` → `claude-2`, `auth_codex_work.json` → `codex-work`) that you can edit, and shows a result per file. File contents are never shown or sent back. From the shell: `node apps/tools/agent-account.mjs import <file> [--name <name>]`.

Before you import, know that these files give **full access** to the account, that refreshing the token on one machine can sign the other one out, and that sharing a subscription between people may break the provider's terms. Antigravity has no import: sign in with `agy` on the host.

### Choosing a model

Next to the agent picker (in a chat, the Overview ask bar, and the handover menu) there is a model picker and, where supported, an effort level. Leave it on the default or pick a model; a change applies from the next message. Claude Code gets `--model`/`--effort`, Codex `-m` and `model_reasoning_effort`, Antigravity `--model` (list from `agy models`), and API providers use the chosen model instead of the provider's default (OpenAI-compatible endpoints list theirs from `/models`).

### Antigravity

Install `agy` and sign in from a desktop session (it stores its login in the desktop keyring, so after a reboot you may need to log in to the desktop first). The Hub enforces a `PreToolUse` guard hook (`tools/agy-guard.mjs`, configured in `<workspace>/.agents/hooks.json`) and tests it before every run: if the hook does not deny a read of `private/`, the Hub refuses to start `agy`.

### API models (Anthropic, OpenAI-compatible, local)

On the Connections page, add a provider:

| Provider | Base URL | Key |
|---|---|---|
| Anthropic | (built in) | your API key |
| OpenAI | `https://api.openai.com/v1` | your API key |
| OpenRouter | `https://openrouter.ai/api/v1` | your API key |
| Ollama | `http://127.0.0.1:11434/v1` | any non-empty string |
| LM Studio | `http://127.0.0.1:1234/v1` | any non-empty string |
| vLLM | `http://<host>:8000/v1` | as configured |

Only owners can add providers. Keys are stored in `~/.config/mynas-hub/secrets.json` with mode 600 and are never sent to the browser (the UI shows a short hint of the key). Each provider then appears in the agent picker. API models run through the Hub's built-in agent, which has five tools (`list_dir`, `read_file`, `search`, `write_file`, `append_log`), writes only to `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/` and `papers/<slug>/`, and has no shell and no network.

## 7. Try it

1. **Library** (Thư viện) → **+** → paste an arXiv link. An agent creates `papers/<slug>/` and downloads the PDF.
2. To import citations, open the add form in **Library**, paste a BibTeX entry, an arXiv identifier or URL, or a DOI, then choose **Preview**. Uncheck duplicates or entries you do not want and choose **Create paper**. ArXiv and DOI lookups use the public metadata services when the Hub has network access. BibTeX works offline. The import creates `meta.yaml`, an empty `notes.md` and a `photos/` folder. Use **Export .bib** to export the visible papers.
3. Open the paper, write a note for a page, then ask the agent in the side chat to summarize it.
4. Ask an agent to change a file, e.g. "add a related-work note comparing these two papers". Then open **Việc agent** (Tasks): you see the diff and can undo per file.
5. Press **Ctrl+K** to search everything, including chats and file contents.
6. **Cài đặt** (Settings) → **Giao diện** (Appearance): theme, accent colour, density and a background (preset gradient or your own image). Each user has their own settings.

## 8. Optional pieces

- **Share service** (`share-service/server.js`, port 8788): public token links. Expose it with `tailscale funnel --bg --https=10000 http://127.0.0.1:8788` and set `SHARE_BASE_URL` on the Hub.
- **Research pipeline**: see [`research-hub/RESEARCH-SYNC.md`](../research-hub/RESEARCH-SYNC.md) (rsync with a restricted SSH key, or HTTPS through `ingest/`).
- **GPU page**: list SSH hosts in `~/.config/mynas-hub/gpu-hosts.json`, e.g. `[{"name":"gpu-box","ssh":"me@gpu-box","port":22}]`. Key-based SSH only.
- **`mynas` CLI**: `ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas`, then `mynas help`.
- Run `wishbench doctor` to check your setup or `wishbench demo` to try a sample Hub.
- **MCP** (for agents without a shell): register `node ~/wishbench/apps/research-hub/bin/mynas-mcp.mjs` as a stdio MCP server. It exposes one tool that calls the CLI.
- **Plugins**: [`PLUGINS.md`](PLUGINS.md).

## Troubleshooting

| Symptom | Check |
|---|---|
| Agent shows as unavailable | Is the CLI on the `PATH` of the Hub process? systemd user units have a minimal `PATH`; add `Environment=PATH=...`. |
| `421 Host không hợp lệ` | You reached the Hub under a host name it does not know. Add it to `HUB_HOSTS`. |
| Setup code lost | Restart the Hub and open it again; while no owner exists it prints a new code. Or create the owner with `hub-user.mjs add <name> --owner`. |
| Agents cannot download PDFs | Code must be at `<workspace>/apps` for `node apps/tools/fetch-file.mjs`. |
