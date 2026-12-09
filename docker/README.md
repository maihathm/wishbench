# Docker

Docker is the recommended way to run Wishbench: agents only see the mounted workspace and the container's own home, not your SSH keys or browser data. One image (`Dockerfile`, `node:22-slim` + git + Claude Code + Codex + optional poppler-utils) runs three services from `compose.yaml`:

| Service | Port (host, loopback only) | Purpose |
|---|---|---|
| `research-hub` | `127.0.0.1:8787` | Web UI and API |
| `share-service` | `127.0.0.1:8788` | Public share links |
| `ingest` | `127.0.0.1:8789` | Pipeline ingest over HTTPS |

The quickest way is the installer from the repo root README; in Docker mode it does exactly the steps below, writes `docker/.env` (workspace path, your UID/GID, ports, project name `wishbench`) and prints the one-time setup code:

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash -s -- --docker
```

By hand:

```bash
# create before the first run so they are owned by you (Docker would create them as root)
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
export MYNAS_WORKSPACE=~/wishbench HUB_OWNER=you@example.com HUB_OWNER_NAME="Your Name"
docker compose -f docker/compose.yaml up -d --build
docker compose -f docker/compose.yaml --profile ingest up -d                    # only if a pipeline sends results
docker compose -f docker/compose.yaml run --rm ingest node server.js add lab   # create an ingest account
```

Volumes:

- the workspace → `/workspace` (`HUB_ROOT`)
- `~/.config/mynas-hub` → users, sessions, API keys, approval registries, snapshot repo, extra agent accounts, `gpu-hosts.json`, `mode.json`
- the repo itself → `/workspace/apps` (read-only), so `node apps/tools/fetch-file.mjs` from the workspace `CLAUDE.md` works
- `~/.config/mynas-docker/claude`, `~/.config/mynas-docker/codex` → Claude Code and Codex logins (Hub service only)
- `~/.config/mynas-ingest` → ingest accounts (ingest service only)

Containers run as `${UID:-1000}:${GID:-1000}` so files in the workspace keep your ownership.

## Sign in the agents

Claude Code and Codex are installed in the image (build with `--build-arg INSTALL_AGENTS=0` to leave them out). Sign in once; the logins are kept in `~/.config/mynas-docker/` on the host:

```bash
docker compose -f docker/compose.yaml exec -it research-hub claude          # then /login, or:
docker compose -f docker/compose.yaml exec -it research-hub claude setup-token
docker compose -f docker/compose.yaml exec -it research-hub codex login --device-auth
```

Or do it from the browser: **Connections** accepts a `claude setup-token` token, a Claude `.credentials.json` or a Codex `auth.json` exported from another machine. API providers (Anthropic, OpenAI-compatible, Ollama on the host via `http://host.docker.internal:11434/v1` with `extra_hosts: ["host.docker.internal:host-gateway"]`) need nothing in the container.

## Limits

- **Antigravity (`agy`) is not in the image**: it signs in through a desktop keyring. Use the manual install if you need it.
- **DEV mode** needs `apps/` writable. The default mount is read-only, so in Docker DEV only adds `node`/`npm test`; to let agents change the code, mount your clone read-write (`..:/workspace/apps`) and set `HUB_MODE=dev`, knowing that agents can then also change the code the container runs.
- **GPUs**: local `nvidia-smi` needs the NVIDIA Container Toolkit and `gpus: all` on the service. SSH GPU hosts need a key: mount a dedicated one read-only (`~/.ssh/mynas_gpu:/home/node/.ssh/id_ed25519:ro`), never your whole `~/.ssh`.
- **The quota ledger** reads the container's `~/.claude` and `~/.codex`, so it only counts runs made inside the container.
- **Tests are not in the image.** Playwright is a devDependency and is not installed; run `research-hub/tests/e2e.mjs` on the host.
- **Tailscale runs on the host**, not in the container. Put Tailscale Serve in front of the Hub and Funnel in front of share/ingest:
  ```bash
  tailscale serve --bg 8787
  tailscale funnel --bg --https=10000 http://127.0.0.1:8788
  tailscale funnel --bg --https=10000 --set-path=/ingest http://127.0.0.1:8789
  ```
  Never expose 8787 with Funnel or bind it to a non-loopback address.
- Host ports are `HUB_PORT` (8787), `SHARE_PORT` (8788) and `INGEST_PORT` (8789), set in the environment or `docker/.env`. Inside the compose network the Hub checks the share service at `http://share-service:8788` (`SHARE_INTERNAL_URL`).
