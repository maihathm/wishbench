#!/usr/bin/env bash
# Wishbench installer. One line:
#   curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
# Options (after `bash -s --` when piped):
#   --docker | --native   how to run it (default: Docker if `docker compose` works, else native)
#   --dir DIR             workspace directory (default: ~/wishbench; the code goes to DIR/apps)
#   --port N              Hub port on 127.0.0.1 (default 8787; share links use N+1)
#   --no-start            install or update only, do not start anything
# Running it again updates the code (git pull --ff-only) and restarts the services.
# It never uses sudo and never opens a port beyond 127.0.0.1.
set -euo pipefail

main() {
  local repo="${WISHBENCH_REPO:-https://github.com/maihathm/wishbench}"
  local branch="${WISHBENCH_BRANCH:-main}"
  local mode="" dir="${WISHBENCH_DIR:-$HOME/wishbench}" port="${WISHBENCH_PORT:-}" start=1
  while [ $# -gt 0 ]; do
    case "$1" in
      --docker) mode=docker ;;
      --native) mode=native ;;
      --dir) dir="${2:?--dir needs a path}"; shift ;;
      --dir=*) dir="${1#*=}" ;;
      --port) port="${2:?--port needs a number}"; shift ;;
      --port=*) port="${1#*=}" ;;
      --no-start) start=0 ;;
      -h|--help) usage; return 0 ;;
      *) die "unknown option: $1 (see --help)" ;;
    esac
    shift
  done
  dir="${dir%/}"
  case "$dir" in /*) ;; *) dir="$PWD/$dir" ;; esac
  # Without --port, an update keeps the port of the previous install.
  local port_set=1
  if [ -z "$port" ]; then
    port_set=0
    port="$(sed -n 's/^HUB_PORT=//p' "$dir/apps/docker/.env" 2>/dev/null | tail -1 || true)"
    [ -n "$port" ] || port="$(sed -n 's/^Environment=PORT=//p' "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/wishbench.service" 2>/dev/null | tail -1 || true)"
    port="${port:-8787}"
  fi
  case "$port" in ''|*[!0-9]*) die "--port must be a number" ;; esac
  local share=$((port + 1))

  [ "$(uname -s)" = Linux ] || warn "Wishbench is tested on Linux; other systems may need manual steps."
  need git "install git with your package manager"
  if [ -z "$mode" ]; then
    if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; then mode=docker; else mode=native; fi
  fi
  say "Mode: $mode · workspace: $dir · Hub: http://127.0.0.1:$port"
  if [ "$mode" = docker ]; then
    need docker "install Docker Engine: https://docs.docker.com/engine/install/"
    docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing (docker compose). Install the compose plugin, or use --native."
    docker info >/dev/null 2>&1 || die "cannot talk to Docker. Add yourself to the docker group (then log in again) or use --native."
  else
    need node "install Node.js 22 or newer: https://nodejs.org/ (or nvm)"
    need npm "npm comes with Node.js"
    local major; major="$(node -p 'process.versions.node.split(".")[0]')"
    [ "$major" -ge 22 ] || die "Node.js $major is too old; Wishbench needs 22 or newer."
  fi

  # 1. Code in DIR/apps (the workspace rules expect `node apps/tools/fetch-file.mjs`).
  local apps="$dir/apps"
  if [ -d "$apps/.git" ]; then
    say "Updating the code in $apps"
    git -C "$apps" pull --ff-only --quiet origin "$branch" || die "git pull failed in $apps (local changes?). Fix it and run the installer again."
  elif [ -e "$apps" ] && [ -n "$(ls -A "$apps" 2>/dev/null)" ]; then
    die "$apps exists and is not a git clone; move it away or choose another --dir."
  else
    say "Downloading Wishbench into $apps"
    mkdir -p "$dir"
    git clone --quiet --depth 1 --branch "$branch" "$repo" "$apps"
  fi

  # 2. Workspace skeleton, without touching anything that already exists.
  if [ ! -f "$dir/CLAUDE.md" ]; then say "Creating the workspace in $dir"; fi
  # cp -n exits non-zero on newer coreutils when it skips files, so check the result instead.
  cp -Rn "$apps/examples/workspace/." "$dir/" 2>/dev/null || true
  [ -f "$dir/CLAUDE.md" ] || die "could not create the workspace in $dir"
  mkdir -p "$HOME/.config/mynas-hub"

  if [ "$mode" = docker ]; then install_docker; else install_native; fi

  [ "$start" = 1 ] || { say "Installed (not started)."; return 0; }
  say "Waiting for the Hub to answer"
  local code="" up=0
  for _ in $(seq 1 120); do
    if http_ok "http://127.0.0.1:$port/"; then up=1; break; fi
    sleep 2
  done
  if [ $up = 1 ]; then for _ in 1 2 3; do code="$(setup_code || true)"; [ -n "$code" ] && break; sleep 1; done; fi
  echo
  say "Wishbench is running: http://127.0.0.1:$port"
  if [ -n "$code" ]; then
    say "One-time setup code: $code"
    echo "    Open the page, enter the code, then choose a user name and password (this creates the owner)."
  elif [ $up = 0 ]; then
    warn "the Hub did not answer yet; check the logs:"
    if [ "$mode" = docker ]; then echo "    docker compose -f $apps/docker/compose.yaml logs research-hub"; else echo "    journalctl --user -u wishbench -n 50   (or the command printed above)"; fi
  fi
  echo "    Agents: sign in Claude Code / Codex on the Connections page, or see the README."
  echo "    Remote access: keep the Hub on 127.0.0.1 and use Tailscale Serve (never a public port)."
  echo "    Update later: run this installer again."
}

install_docker() {
  local env="$apps/docker/.env"
  mkdir -p "$HOME/.config/mynas-ingest" "$HOME/.config/mynas-docker/claude" "$HOME/.config/mynas-docker/codex"
  if [ -f "$env" ]; then
    # Kept on update; only --port changes it.
    [ "$port_set" = 0 ] || sed -i -e "s/^HUB_PORT=.*/HUB_PORT=$port/" -e "s/^SHARE_PORT=.*/SHARE_PORT=$share/" "$env"
  else
  cat > "$env" <<EOF
# Written by install.sh; read by docker compose. Safe to edit; kept on update (--port changes the ports).
COMPOSE_PROJECT_NAME=wishbench
MYNAS_WORKSPACE=$dir
UID=$(id -u)
GID=$(id -g)
HUB_PORT=$port
SHARE_PORT=$share
EOF
  fi
  local dc=(docker compose --env-file "$env" -f "$apps/docker/compose.yaml")
  if [ "$start" = 1 ]; then
    port_free "$port" || compose_owns || die "port $port is in use; pick another with --port."
    say "Building and starting the containers (the first build takes a few minutes)"
    "${dc[@]}" up -d --build --remove-orphans research-hub share-service
  else
    say "Building the image"
    "${dc[@]}" build research-hub
  fi
}

compose_owns() { docker ps --filter "label=com.docker.compose.project=wishbench" --format '{{.Ports}}' 2>/dev/null | grep -q ":$port->"; }

install_native() {
  say "Installing dependencies (npm ci)"
  (cd "$apps/research-hub" && npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error)
  local bin="$HOME/.local/bin" name target previous
  mkdir -p "$bin"
  for name in wishbench mynas; do
    target="$apps/research-hub/bin/$name.mjs"
    previous="$(readlink "$bin/$name" || true)"
    if [ "$previous" = "$target" ]; then continue; fi
    # Older native installs linked both names to mynas.mjs.
    if [[ ! -e "$bin/$name" && ! -L "$bin/$name" ]] || [ "$previous" = "$apps/research-hub/bin/mynas.mjs" ]; then
      ln -sfn "$target" "$bin/$name"
    else
      warn "$bin/$name already exists; left as is."
    fi
  done
  command -v pdftotext >/dev/null 2>&1 || warn "optional: install poppler-utils (pdftotext) for PDF text."
  local node; node="$(command -v node)"
  if [ "$start" = 0 ]; then return 0; fi
  if command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
    local units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; mkdir -p "$units"
    systemctl --user is-active --quiet wishbench || port_free "$port" || die "port $port is in use; pick another with --port."
    unit "$units/wishbench.service" "Wishbench" "$apps/research-hub" "$node" \
      "PORT=$port" "SHARE_BASE_URL=http://127.0.0.1:$share" "SHARE_INTERNAL_URL=http://127.0.0.1:$share"
    unit "$units/wishbench-share.service" "Wishbench share links" "$apps/share-service" "$node" "PORT=$share"
    systemctl --user daemon-reload
    systemctl --user enable --quiet wishbench wishbench-share
    systemctl --user restart wishbench wishbench-share
    say "Started as systemd user services wishbench and wishbench-share."
    echo "    To keep them running after you log out: loginctl enable-linger $USER"
  else
    port_free "$port" || die "port $port is in use; pick another with --port."
    warn "no systemd user session; start Wishbench yourself:"
    echo "    HUB_ROOT=$dir PORT=$port SHARE_BASE_URL=http://127.0.0.1:$share SHARE_INTERNAL_URL=http://127.0.0.1:$share node $apps/research-hub/server.js"
    echo "    HUB_ROOT=$dir PORT=$share node $apps/share-service/server.js"
    start=0
  fi
}

unit() {
  local file="$1" desc="$2" wd="$3" node="$4"; shift 4
  {
    echo "[Unit]"; echo "Description=$desc"; echo "After=network-online.target"; echo
    echo "[Service]"; echo "WorkingDirectory=$wd"; echo "ExecStart=$node server.js"
    echo "Environment=HUB_ROOT=$dir"
    for e in "$@"; do echo "Environment=$e"; done
    echo "Restart=on-failure"; echo; echo "[Install]"; echo "WantedBy=default.target"
  } > "$file"
}

setup_code() {
  local log
  if [ "$mode" = docker ]; then
    log="$(docker compose --env-file "$apps/docker/.env" -f "$apps/docker/compose.yaml" logs --no-log-prefix research-hub 2>/dev/null)"
  else
    log="$(journalctl --user -u wishbench --since "-10min" -o cat 2>/dev/null)"
  fi
  printf '%s\n' "$log" | grep 'One-time setup code' | tail -1 | sed -E 's/.*: *([A-Za-z0-9-]+) *$/\1/'
}

# Any HTTP answer below 500 counts (the login page answers 200, the API 401).
http_ok() {
  if command -v curl >/dev/null 2>&1; then
    local c; c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$1" 2>/dev/null || true)"; [ -n "$c" ] && [ "$c" != 000 ] && [ "$c" -lt 500 ]
  elif command -v node >/dev/null 2>&1; then
    node -e "fetch(process.argv[1]).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))" "$1" 2>/dev/null
  else
    ! port_free "$port"
  fi
}
usage() {
  cat <<'EOF'
Wishbench installer
  curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash -s -- --native --port 8800
Options:
  --docker | --native   how to run it (default: Docker if `docker compose` works, else native)
  --dir DIR             workspace directory (default: ~/wishbench; the code goes to DIR/apps)
  --port N              Hub port on 127.0.0.1 (default 8787; share links use N+1)
  --no-start            install or update only, do not start anything
Run it again to update.
EOF
}
port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is required: $2"; }
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[33mwarning:\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

main "$@"
