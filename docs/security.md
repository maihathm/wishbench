# Security

**Audit status: no independent audit yet.**

> [!WARNING]
> Wishbench is experimental software, built with AI-assisted development under human direction and review, and provided AS IS, without warranty, liability or support. It has **not** had an independent security audit. Agent tool limits and guard hooks are not a real sandbox: CLI agents run with your OS user's permissions. Wishbench handles sensitive files (Claude `.credentials.json`, Codex `auth.json`, API keys, SSH access to GPU hosts), so run it on a machine you control, and read this page and the code before you expose it to a network or store sensitive data in it.

## Threat model

| Actor | Trust | What they can reach |
|---|---|---|
| **Owner** | trusted | Everything in the Hub; the machine itself |
| **Members** | trusted, less privileged | The Hub UI after login |
| **Agents** (CLI or API) | helpful but fallible; may read hostile content (web pages, PDFs, pipeline data) and be prompt-injected | The workspace, under rules and tool limits |
| **Visitors with a share link** | untrusted | Only the share service, only the linked item |
| **Pipeline server** | semi-trusted | Only `research/<name>/`, a fixed set of file names |
| **The internet** | hostile | The share service (and ingest, if you expose it). Never the Hub |

Goals: strangers cannot reach the workspace; an agent mistake is **visible and reversible**; secrets never reach the browser or the agents.

Non-goals: containing a fully malicious agent running as your OS user; protecting against someone with a shell on the host.

## Authentication (`HUB_AUTH`)

| Mode | Use when | How it works |
|---|---|---|
| `password` (default when `HUB_OWNER` is not set) | Any setup without Tailscale identity | Users in `~/.config/mynas-hub/users.json` (scrypt, N=16384, r=8, 32-byte salt). While no owner exists, a one-time 8-character setup code is printed in the server log; creating the owner needs it. Sessions: random 32-byte token in an `HttpOnly; SameSite=Strict` cookie (`Secure` over HTTPS); only its SHA-256 is stored (`sessions.json`), 30-day sliding expiry, 90 days max. 5 failures from one IP or 20 for one account trigger a 15-minute lock. The account lock still allows sign-in from an IP with a live session for that account. The IP lock still applies. Manage users in the Hub or with `node apps/tools/hub-user.mjs list|add|passwd|remove`. |
| `tailscale` (default when `HUB_OWNER` is set) | The Hub sits behind `tailscale serve` | The `Tailscale-User-Login` header from Tailscale Serve must equal `HUB_OWNER`; proxied requests without an identity are rejected. Every allowed user is an owner. Do not use this mode if anything other than Tailscale Serve can reach the port. |
| `none` | Local development only | No login; the server warns loudly if it listens on a non-loopback address. |

### Roles

| | Owner | Member |
|---|---|---|
| Library, notes, files, chats, agents, tasks, undo | ✅ | ✅ |
| See the Connections page | ✅ | ✅ |
| Manage users, agent accounts (Claude, Codex) and API providers | ✅ | ❌ |
| Own appearance settings and background image | ✅ | ✅ |
| Approve or reject memory proposals and plugins | ✅ | ❌ |
| Create or revoke share links, switch USER/DEV mode | ✅ | ❌ |

Members can run agents, so treat them as trusted.

Always, in every mode:

- The Hub listens on `127.0.0.1` by default.
- **Host check** against DNS rebinding: `localhost`, `127.0.0.1`, `*.ts.net`, plus `HUB_HOSTS`; others get `421`.
- **CSRF**: every non-GET request needs the `x-hub: 1` header.
- **CSP**: `script-src 'self'` for the UI (no inline scripts); HTML previews and artifacts get a sandbox CSP.

## What agents can and cannot touch

| | CLI agents (Claude Code, Codex, Antigravity) | Built-in API agent |
|---|---|---|
| Read workspace | yes, except `private/` and `.share/` | through the Hub's path checks; text only, 200 KB per read |
| Write workspace | yes, under the rules in `CLAUDE.md`; `research/` read-only | only `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/`, `papers/<slug>/` (paper `notes.md` append-only), 1 MB per file; plus `activity.log` |
| Shell | restricted: no `curl`, `wget`, `rm`, `sudo`, `git push` (Claude Code deny list; Antigravity guard hook) | **none** |
| Network | downloads only via `tools/fetch-file.mjs`, which blocks private and loopback addresses (so agents cannot call the Hub API) | **none**; only the Hub calls the model API |
| In DEV mode (owner turns it on in Settings) | Claude Code may also edit `apps/`, run `node`/`npm test` and `git -C apps` status/diff/log/show; Antigravity may write `apps/`. No add/commit/push, no `gh`, no `private/`, `.share/`, `site/`. `node` runs arbitrary code, so DEV is only for machines you control. | unchanged |
| Memory, plugins | only propose into `_proposed/`; approval is in the UI | same |
| Share links, DEV mode | no; owner-only UI actions | no |

How it is enforced:

- **Claude Code**: `--allowedTools` / `--disallowedTools` lists built by the Hub.
- **Antigravity**: a `PreToolUse` hook (`tools/agy-guard.mjs`) that denies by default; the Hub tests it before each run and refuses to start `agy` if it does not deny a read of `private/`.
- **Codex**: workspace rules (`AGENTS.md`) plus Codex's own sandbox settings. Weaker than the two above.
- **All agents**: a before/after snapshot of every run in `~/.config/mynas-hub/shadow.git` (outside the workspace; `private/` and `chats/` excluded). You review a per-file diff and undo; undo refuses to overwrite edits you made after the run, and moves the current version to `.trash/agent-undo/`.

**Limits.** CLI agents run as your OS user. Tool lists and rules reduce risk; they are not a sandbox. A prompt-injected agent with any shell access could, in principle, read files outside the workspace. If that matters, run the Hub and agents as a dedicated user, in a VM, or use only the built-in API agent.

## Secrets

| What | Where | Protection |
|---|---|---|
| Users, sessions | `~/.config/mynas-hub/users.json`, `sessions.json` | mode 600, dir 700, atomic writes. Passwords, recovery codes and session tokens are hashed. An enrolled user's TOTP secret is stored in `users.json`. |
| API keys | `~/.config/mynas-hub/secrets.json` (`HUB_SECRETS`) | mode 600; used server-side only, never returned to the browser, never given to agents |
| Extra Claude accounts | `~/.config/mynas-hub/claude-accounts/<name>/` (`CLAUDE_ACCOUNTS_DIR`) | outside the workspace; credential files mode 600, dirs 700 |
| Extra Codex accounts | `~/.config/mynas-hub/codex-accounts/<name>/auth.json` (`CODEX_ACCOUNTS_DIR`) | same; run with that dir as `CODEX_HOME`, host `OPENAI_API_KEY` removed |
| Appearance settings, background images | `~/.config/mynas-hub/prefs/` (`HUB_PREFS_DIR`) | mode 600; image served only to its owner after login, `Cache-Control: private` |
| Approval registries, snapshots | `~/.config/mynas-hub/` | outside the workspace, so agents cannot approve their own proposals |
| Share links, passwords | `<workspace>/.share/` | agents are told not to read it; the Hub never serves it |

If you lose your authenticator, sign in with a saved recovery code. If you also lose the codes, a local administrator can run `node apps/tools/hub-user.mjs 2fa-off <name>` on the Hub machine. This signs out that account’s devices. Sign in with your password and enroll the new authenticator.

Back up `~/.config/mynas-hub` as a secret.

**Imported account files** (`.credentials.json`, `auth.json`) are parsed only in memory to check their shape, then written byte for byte to a temp file (mode 600, exclusive create) and renamed into place. The Hub never returns, logs or prints their content: responses carry only the file name, detected type, account name and status, and JSON errors use a fixed message because `JSON.parse` errors quote the input. Removing an account renames its directory to `<name>.removed-<time>`; nothing is deleted. These files give full access to the account; anyone who can read `~/.config/mynas-hub` can use them.

**Model names** chosen per chat must match `^[A-Za-z0-9._:/@-]{1,80}$` and are passed as a single argv element (agents are spawned without a shell), so they cannot inject flags or commands.

**Background images** are accepted only as PNG, JPEG or WebP by magic bytes (not by extension or `Content-Type`), up to 5 MB, and served with `X-Content-Type-Options: nosniff`.

## Plugins

Server code runs in a child process with Node's `--permission` model: file access limited to the approved areas, no child processes. The UI runs in a sandboxed iframe (own origin, no cookies, `connect-src 'none'`) and talks to the Hub only through `plugin-bridge.js`. You approve the exact SHA-256 you reviewed: if a file changes between review and approval the Hub refuses, and a plugin edited afterwards is disabled. Hidden files and a `data/` folder inside the plugin are not part of the hash, so the plugin cannot read or import them. A plugin can start an agent without asking only with the `agent` permission; otherwise the Hub shows the full prompt first.

Network: without `net` every connection is refused; with `net` only public internet addresses are reachable, never this machine, the LAN or Tailscale. **Known limit:** on Node 22 this guard runs inside the plugin process (`core/net-guard.mjs`); it is defence in depth, not an operating-system sandbox, so still read the code before approving.

## Share service and ingest exposure

The **share service** is designed to be public: random tokens, optional password with rate limiting (also across IPs per link), expiry, view limits, revocation, no admin UI (links are created in the Hub), unknown tokens are not logged. It serves only what you linked.

**Ingest** (optional) accepts `PUT` of a fixed set of files per account directory, with size limits, atomic writes, no symlinks and IP lockout.

**Never** expose the Hub (port 8787) with `tailscale funnel`, a public port or a reverse proxy without login.

## Reporting a vulnerability

Please do **not** open a public issue for security problems. Use GitHub's private vulnerability reporting on [`maihathm/wishbench`](https://github.com/maihathm/wishbench/security/advisories/new). Include steps to reproduce and the commit you tested. This is a hobby project without a support promise, so there is no guaranteed response time, but reports are appreciated and will be credited if you wish.

## Git and the public repository

Agents started by the Hub never commit or push, in any mode:

- Their environment has no git or GitHub credentials: `credential.helper` is reset, `GH_TOKEN`/`GITHUB_TOKEN` are removed, `gh` gets an empty config dir, prompts and git-over-SSH are disabled.
- Every URL of the public repository is rewritten to a host that does not exist, so agents cannot clone, fetch or push it.
- Claude Code agents get `git commit`, `git push`, `gh`, `git -c` and `git clone` on their deny list.
- `tools/git-hooks/pre-commit` and `pre-push` refuse when `MYNAS_HUB` is set; `pre-push` also refuses pushing this checkout to the public repo (the public repo is published from a clean snapshot). Install them by copying into `.git/hooks/` (not `core.hooksPath`, so an agent that can edit `tools/` cannot switch them off).

This is defense in depth, not a sandbox: CLI agents still run as your OS user and could read credential files directly. For a hard guarantee, give this machine a GitHub token that can only write the repositories it needs.

