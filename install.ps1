# Wishbench installer for Windows (PowerShell 5.1 or 7). One line:
#   irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
# With options:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1))) -Dir D:\wishbench -Port 8800
# -Docker      run with Docker Desktop (docker compose) instead of Node.js
# -Dir DIR     workspace (default %USERPROFILE%\wishbench; the code goes to DIR\apps)
# -Port N      Hub port on 127.0.0.1 (default 8787; share links use N+1)
# -NoStart     install or update only
# -NoAutostart do not add a shortcut to the Startup folder (native mode)
# Running it again updates the code (git pull --ff-only) and restarts. No admin rights needed; nothing listens beyond 127.0.0.1.
param(
  [switch]$Docker,
  [string]$Dir = $(if ($env:WISHBENCH_DIR) { $env:WISHBENCH_DIR } else { Join-Path $HOME 'wishbench' }),
  [int]$Port = 0,
  [switch]$NoStart,
  [switch]$NoAutostart,
  [string]$Repo = $(if ($env:WISHBENCH_REPO) { $env:WISHBENCH_REPO } else { 'https://github.com/maihathm/wishbench' }),
  [string]$Branch = $(if ($env:WISHBENCH_BRANCH) { $env:WISHBENCH_BRANCH } else { 'main' })
)
$ErrorActionPreference = 'Stop'
function Say($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Warn($m) { Write-Host "warning: $m" -ForegroundColor Yellow }
function Die($m) { Write-Host "error: $m" -ForegroundColor Red; throw $m }
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Die "$cmd is required: $hint" } }
function PortBusy($p) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $p); $c.Close(); return $true } catch { return $false }
}
function HttpOk($url) {
  try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop; return $true }
  catch { if ($_.Exception.Response) { return ([int]$_.Exception.Response.StatusCode -lt 500) } return $false }
}

$Dir = [IO.Path]::GetFullPath($Dir)
$Apps = Join-Path $Dir 'apps'
$State = Join-Path $Dir '.wishbench-install.json'
# Without -Port, an update keeps the port of the previous install.
if (-not $Port) {
  if (Test-Path $State) { try { $Port = (Get-Content $State -Raw | ConvertFrom-Json).port } catch {} }
  if (-not $Port) { $Port = 8787 }
}
$Share = $Port + 1
$Mode = if ($Docker) { 'docker' } else { 'native' }
Say "Mode: $Mode - workspace: $Dir - Hub: http://127.0.0.1:$Port"

Need git 'install Git for Windows: https://git-scm.com/download/win (or: winget install Git.Git)'
if ($Docker) {
  Need docker 'install Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/'
  docker compose version *> $null; if ($LASTEXITCODE) { Die 'docker compose is missing; update Docker Desktop' }
} else {
  Need node 'install Node.js 22 or newer: https://nodejs.org/ (or: winget install OpenJS.NodeJS.LTS)'
  Need npm 'npm comes with Node.js'
  $major = [int](node -p "process.versions.node.split('.')[0]")
  if ($major -lt 22) { Die "Node.js $major is too old; Wishbench needs 22 or newer" }
}

# 1. Code in DIR\apps (the workspace rules expect `node apps/tools/fetch-file.mjs`).
if (Test-Path (Join-Path $Apps '.git')) {
  Say "Updating the code in $Apps"
  git -C $Apps pull --ff-only --quiet origin $Branch; if ($LASTEXITCODE) { Die "git pull failed in $Apps (local changes?)" }
} elseif ((Test-Path $Apps) -and (Get-ChildItem $Apps -Force | Select-Object -First 1)) {
  Die "$Apps exists and is not a git clone; move it away or choose another -Dir"
} else {
  Say "Downloading Wishbench into $Apps"
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  # LF line endings: the Hub and agents read and write files with LF.
  git -c core.autocrlf=false clone --quiet --depth 1 --branch $Branch $Repo $Apps; if ($LASTEXITCODE) { Die 'git clone failed' }
}

# 2. Workspace skeleton, without touching anything that already exists.
$Skel = Join-Path $Apps 'examples\workspace'
Get-ChildItem $Skel -Recurse -Force | ForEach-Object {
  $rel = $_.FullName.Substring($Skel.Length).TrimStart('\', '/')
  $dest = Join-Path $Dir $rel
  if ($_.PSIsContainer) { New-Item -ItemType Directory -Force -Path $dest | Out-Null }
  elseif (-not (Test-Path $dest)) { Copy-Item $_.FullName $dest }
}
New-Item -ItemType Directory -Force -Path (Join-Path $HOME '.config\mynas-hub') | Out-Null
@{ port = $Port; mode = $Mode } | ConvertTo-Json | Set-Content -Encoding UTF8 $State

if ($Docker) {
  foreach ($d in '.config\mynas-ingest', '.config\mynas-docker\claude', '.config\mynas-docker\codex') { New-Item -ItemType Directory -Force -Path (Join-Path $HOME $d) | Out-Null }
  $envFile = Join-Path $Apps 'docker\.env'
  $h = $HOME -replace '\\', '/'
  if (-not (Test-Path $envFile)) {
    @("# Written by install.ps1; read by docker compose. Safe to edit; kept on update (-Port changes the ports).",
      'COMPOSE_PROJECT_NAME=wishbench', "MYNAS_WORKSPACE=$($Dir -replace '\\', '/')", "HOME=$h", "HUB_PORT=$Port", "SHARE_PORT=$Share") | Set-Content -Encoding ASCII $envFile
  } elseif ($PSBoundParameters.ContainsKey('Port')) {
    (Get-Content $envFile) -replace '^HUB_PORT=.*', "HUB_PORT=$Port" -replace '^SHARE_PORT=.*', "SHARE_PORT=$Share" | Set-Content -Encoding ASCII $envFile
  }
  $dc = @('compose', '--env-file', $envFile, '-f', (Join-Path $Apps 'docker\compose.yaml'))
  if ($NoStart) { Say 'Building the image'; docker @dc build research-hub; if ($LASTEXITCODE) { Die 'docker build failed' }; Say 'Installed (not started).'; return }
  Say 'Building and starting the containers (the first build takes a few minutes)'
  docker @dc up -d --build --remove-orphans research-hub share-service; if ($LASTEXITCODE) { Die 'docker compose up failed' }
  $logCmd = { docker @dc logs --no-log-prefix research-hub 2>$null }
} else {
  Say 'Installing dependencies (npm ci)'
  Push-Location (Join-Path $Apps 'research-hub')
  try { npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error; if ($LASTEXITCODE) { Die 'npm ci failed' } } finally { Pop-Location }
  # start-wishbench.ps1: starts the Hub and the share service hidden, logs in DIR\.logs. Also used at logon.
  $logs = Join-Path $Dir '.logs'; New-Item -ItemType Directory -Force -Path $logs | Out-Null
  $node = (Get-Command node).Source
  $starter = Join-Path $Dir 'start-wishbench.ps1'
  @"
# Written by install.ps1. Starts Wishbench (Hub on 127.0.0.1:$Port, share links on :$Share).
`$env:HUB_ROOT = '$Dir'
`$env:SHARE_BASE_URL = 'http://127.0.0.1:$Share'
`$env:SHARE_INTERNAL_URL = 'http://127.0.0.1:$Share'
foreach (`$s in @(@('research-hub', $Port), @('share-service', $Share))) {
  `$env:PORT = [string]`$s[1]
  Start-Process -FilePath '$node' -ArgumentList 'server.js' -WorkingDirectory (Join-Path '$Apps' `$s[0]) -WindowStyle Hidden ``
    -RedirectStandardOutput (Join-Path '$logs' "`$(`$s[0]).log") -RedirectStandardError (Join-Path '$logs' "`$(`$s[0]).err.log")
}
"@ | Set-Content -Encoding UTF8 $starter
  if ($IsWindows -or $env:OS -eq 'Windows_NT') {
    $startup = [Environment]::GetFolderPath('Startup')
    $link = Join-Path $startup 'Wishbench.cmd'
    if (-not $NoAutostart) {
      "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$starter`"`r`n" | Set-Content -Encoding ASCII $link
      Say "Starts at logon (remove $link to stop that)."
    }
  }
  if ($NoStart) { Say 'Installed (not started).'; return }
  # Restart: a node server.js already on our ports (an earlier install) is stopped; anything else is an error.
  foreach ($p in @($Port, $Share)) {
    if (-not (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue)) { if (PortBusy $p) { Die "port $p is in use; pick another with -Port" }; continue }
    $conn = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($conn) {
      $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue
      if ($proc -and $proc.Name -like 'node*' -and $proc.CommandLine -match 'server\.js') { Stop-Process -Id $conn.OwningProcess -Force; Start-Sleep -Milliseconds 500 }
      else { Die "port $p is in use by another program; pick another with -Port" }
    }
  }
  Say 'Starting Wishbench'
  $ps = if (Get-Command powershell -ErrorAction SilentlyContinue) { 'powershell' } else { 'pwsh' }
  & $ps -NoProfile -ExecutionPolicy Bypass -File $starter
  $logCmd = { Get-Content (Join-Path $logs 'research-hub.log') -ErrorAction SilentlyContinue }
}

Say 'Waiting for the Hub to answer'
$up = $false
for ($i = 0; $i -lt 120; $i++) { if (HttpOk "http://127.0.0.1:$Port/") { $up = $true; break }; Start-Sleep -Seconds 2 }
$code = $null
if ($up) {
  for ($i = 0; $i -lt 3 -and -not $code; $i++) {
    $line = & $logCmd | Select-String 'One-time setup code' | Select-Object -Last 1
    if ($line -and ($line.Line -match ':\s*([A-Za-z0-9-]+)\s*$')) { $code = $Matches[1] } else { Start-Sleep -Seconds 1 }
  }
}
Write-Host ''
if ($up) {
  Say "Wishbench is running: http://127.0.0.1:$Port"
  if ($code) { Say "One-time setup code: $code"; Write-Host '    Open the page, enter the code, then choose a user name and password (this creates the owner).' }
} else {
  Warn "the Hub did not answer yet; see the logs in $(if ($Docker) { 'docker compose logs research-hub' } else { Join-Path $Dir '.logs' })"
}
Write-Host '    Agents: sign in Claude Code / Codex on the Connections page, or see the README.'
Write-Host '    Remote access: keep the Hub on 127.0.0.1 and use Tailscale Serve (never a public port).'
Write-Host '    Update later: run this installer again.'
