<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Wishbench 로고">

# Wishbench

**아이디어와 약간의 할당량만 있으면, 에이전트가 원하는 작업 공간을 만들어 줍니다.**<br>
**쓰던 에이전트는 그대로, 데이터는 내 손에, 모든 변경은 직접 검토.**<br>
Wishbench는 Claude Code, Codex, Antigravity와 모든 LLM API(Anthropic, OpenAI 호환, Ollama)를 위한 셀프 호스팅 웹 작업 공간입니다. 노트, 논문, 초안은 내 컴퓨터에 있는 일반 Markdown 파일 그대로이고, 에이전트가 이를 읽고 수정하며, 에이전트가 만든 모든 변경은 검토하고 되돌릴 수 있습니다. 연구 노트와 논문 라이브러리, 코딩 에이전트의 공동 작업 공간, 글쓰기 초안 작업대로 쓸 수 있습니다. Node.js 프로세스 하나로 실행되며, 빌드 과정도 클라우드 계정도 필요 없습니다.

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

[English](README.md) | [Tiếng Việt](README.vi.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **한국어** | [Español](README.es.md)

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **실험적인 소프트웨어입니다.** Wishbench는 사람의 지시와 검토 아래 AI 지원 개발로 만들어졌습니다. **아직 독립적인 보안 감사를 받지 않았습니다.**
> 에이전트 도구 제한과 가드 훅은 진짜 샌드박스가 아닙니다. CLI 에이전트는 당신의 OS 사용자 권한으로 실행됩니다. Wishbench는 민감한 파일(Claude `.credentials.json`, Codex `auth.json`, API 키, SSH로 접속하는 GPU 호스트)을 다루므로, 직접 관리하는 머신에서 실행하고 먼저 [SECURITY](docs/security.md)를 읽으세요.
> 이 소프트웨어는 **"있는 그대로"(AS IS)** 제공되며, 어떠한 보증도, 책임도, 지원 약속도 없습니다.
> 데이터, API 비용, 연결한 에이전트의 행동에 대한 책임은 사용자에게 있습니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/overview-dark.webp">
    <img src="docs/screenshots/ko/overview-light.webp" alt="에이전트에게 보낼 요청 초안, 연구 질문, 검토할 작업이 보이는 Wishbench 개요" width="900">
  </picture>
  <br><sub>데모 데이터로 본 개요 페이지. UI는 English, Tiếng Việt, 简体中文, 日本語, 한국어, Español을 지원합니다.</sub>
</p>

## 세 가지 핵심 워크플로

**연구.** 에이전트가 논문과 노트를 읽고, `notes.md`에 날짜가 붙은 항목을 추가하고, 결과를 작업 공간에 일반 파일로 저장합니다. 다른 서버의 파이프라인은 상태, 아이디어, 문서를 `research/<이름>/`으로 푸시하고, Hub는 이를 대시보드로 보여 줍니다. `mynas context` / `mynas rejected`는 에이전트가 새 방향을 제안하기 전에, 이미 실패한 아이디어까지 포함한 파이프라인 요약을 제공합니다.

**에이전트 작업 공간.** Claude Code, Codex, Antigravity, API 모델이 한 작업 공간에서 같은 규칙으로 일합니다. 채팅은 다른 에이전트나 계정에 넘길 수 있습니다(예: 할당량이 떨어졌을 때). 실행마다 스냅샷이 남고, diff를 검토해 파일 하나나 실행 전체를 되돌릴 수 있습니다.

**원격 컴퓨팅.** GPU 페이지는 로컬과 SSH 호스트의 GPU를 보여 줍니다: 사용률, 남은 VRAM, 실행 중인 작업(사용자, PID, 실행 시간). 읽기 전용입니다. 학습 파이프라인은 HTTPS(ingest)나 rsync로 결과를 작업 공간에 돌려보내고, 같은 경로로 질문에 대한 당신의 답을 가져갑니다.

## 왜 Wishbench인가?

- **파일이 곧 데이터베이스.** 노트, 논문, 메모리, 결과가 모두 한 폴더 안의 Markdown, YAML, JSON, PDF입니다. `git`, `rsync`, `grep`, 사용하던 편집기가 그대로 동작합니다. DB 서버가 필요 없습니다.
- **어떤 에이전트든.** Claude Code, Codex, Antigravity CLI나 모든 API 모델(Anthropic, OpenAI, OpenRouter, Ollama, LM Studio, vLLM 등)이 같은 파일에서 같은 규칙(`CLAUDE.md` / `AGENTS.md`)으로 일합니다. 에이전트를 바꿔도 잃는 것이 없습니다.
- **검토한 뒤에 남긴다.** 에이전트가 실행될 때마다 전후 스냅샷을 찍습니다. 파일별 diff를 보고 파일 하나 또는 실행 전체를 되돌릴 수 있습니다.
- **에이전트는 제안, 승인은 당신.** 오래 남는 것(메모리, 플러그인)은 `_proposed/` 폴더에 들어가고 웹 UI에서 당신이 승인합니다. 승인 기록은 작업 공간 밖에 있어 에이전트가 쓸 수 없습니다.
- **내 장비에서 실행.** Node.js 프로세스 하나, 빌드 단계 없음, 클라우드 계정 불필요. Tailscale이나 직접 운영하는 리버스 프록시로 접속합니다.

## 누구를 위한 것인가?

| 당신이… | 얻는 것… |
|---|---|
| **학생 또는 연구자** | 논문 라이브러리(논문마다 폴더, 페이지별 노트, 손글씨 노트 사진, PDF), 원격 실험 파이프라인 대시보드, 답하기 전에 당신의 노트를 읽는 에이전트. |
| **개발자** | 전후 diff와 파일별 되돌리기가 있는 에이전트 작업 보드, `mynas` CLI, 도구 하나짜리 MCP 서버, 샌드박스 플러그인, 빌드 단계 없는 코드베이스. |
| **작가 또는 블로거** | `blog/_drafts/`의 초안과 일반 Markdown 노트. 에이전트는 초안 작성과 수정을 돕지만 아무것도 게시하지 않습니다. 선택 사항: 매일 AI 브리핑(논문, 저장소, 뉴스 10건을 베트남어와 영어로 요약)을 Hub가 검사한 뒤 GitHub Pages 사이트에 올립니다. |
| **홈랩 / 셀프 호스터** | Docker Compose, systemd 유닛, Tailscale Serve/Funnel 레시피, 로컬 및 SSH 호스트의 GPU 페이지, 에이전트 구독용 할당량 장부. |
| **작은 팀** | 소유자(owner)와 멤버(member) 역할이 있는 비밀번호 로그인, 하나의 공유 작업 공간, 외부인을 위한 비밀번호·만료 기한이 있는 토큰 공유 링크. |

## 기능

<table>
<tr>
<td width="50%" valign="top">

**논문 & 노트 라이브러리**<br>
논문마다 폴더 하나(`meta.yaml`, `notes.md`, `paper.pdf`, `photos/`). 상태·태그·텍스트로 필터링, 페이지별 노트, 읽기 진행률, 별표.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/library-dark.webp"><img src="docs/screenshots/ko/library-light.webp" alt="가져올 BibTeX 인용 정보를 미리 보여 주는 라이브러리"></picture>
</td>
<td width="50%" valign="top">

**어떤 에이전트와도 채팅**<br>
CLI 에이전트와 API 모델을 한 채팅에서. 세션은 이어서 진행되고, 브라우저 연결이 끊겨도 계속 실행되며, 할당량이 떨어지면 다른 에이전트나 계정으로 **인계**할 수 있습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/chat-dark.webp"><img src="docs/screenshots/ko/chat-light.webp" alt="S4와 Mamba를 비교한 채팅과 사용한 토큰 수 및 예상 비용"></picture>
</td>
</tr>
<tr>
<td valign="top">

**diff와 되돌리기가 있는 작업 보드**<br>
각 실행은 작업 공간 밖의 숨겨진 git 저장소에 스냅샷됩니다. diff를 검토하고 파일 하나 또는 실행 전체를 되돌립니다. 이후 당신이 수정한 내용은 덮어쓰지 않습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/task-diff-dark.webp"><img src="docs/screenshots/ko/task-diff-light.webp" alt="읽기 계획에 시퀀스 길이 4K 비교를 추가한 작업의 변경 내역"></picture>
</td>
<td valign="top">

**연구 파이프라인 대시보드**<br>
원격 파이프라인(예: GPU 서버)이 `status.json`, `papers.json`, 문서를 보내면 Hub가 레인, 아이디어, 차트, 당신이 답할 질문을 보여 줍니다. [RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md) 참고.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/research-dark.webp"><img src="docs/screenshots/ko/research-light.webp" alt="연구 대시보드"></picture>
</td>
</tr>
<tr>
<td valign="top">

**파일, 편집기 & 기록**<br>
탐색, 업로드, 이름 변경, 미리보기가 있는 Markdown 편집. 이전 버전을 보관하고, 충돌하는 쓰기를 감지하며, 아무것도 삭제하지 않습니다. 버린 파일은 `.trash/`로 갑니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/files-dark.webp"><img src="docs/screenshots/ko/files-light.webp" alt="읽기 계획의 Markdown 원문과 미리보기를 나란히 표시한 편집기"></picture>
</td>
<td valign="top">

**공유 메모리**<br>
`memory/MEMORY.md`는 모든 에이전트가 세션 시작 시 읽는 승인된 색인입니다. 에이전트는 `memory/_proposed/`에 제안만 합니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/memory-dark.webp"><img src="docs/screenshots/ko/memory-light.webp" alt="메모리"></picture>
</td>
</tr>
<tr>
<td valign="top">

**GPU 페이지 & 할당량 장부**<br>
로컬 GPU와 SSH 호스트: 빈 GPU, VRAM, 실행 중인 작업(읽기 전용, 고정 명령). 에이전트 할당량은 남은 양으로 표시합니다: Claude Code의 5시간 창별 토큰 사용량(상태 표시줄이 있으면 남은 %), Codex의 5시간·주간 남은 %, Antigravity는 `agy usage`에서 읽습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/gpu-dark.webp"><img src="docs/screenshots/ko/gpu-light.webp" alt="GPU 페이지"></picture>
</td>
<td valign="top">

**검토와 샌드박스가 있는 플러그인**<br>
에이전트가 `plugins/_proposed/`에 플러그인을 쓰면, 당신이 코드와 권한을 읽고 승인합니다. 서버 코드는 Node `--permission` 자식 프로세스에서, UI는 샌드박스 iframe에서 실행됩니다. [가이드](docs/PLUGINS.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/plugins-dark.webp"><img src="docs/screenshots/ko/plugins-light.webp" alt="읽을 논문 플러그인의 요청 권한, 소스 파일, SHA-256 해시를 확인하는 검토 화면"></picture>
</td>
</tr>
<tr>
<td valign="top">

**어떤 에이전트나 API든 연결**<br>
어떤 CLI가 설치·로그인되어 있는지 보고, Claude와 Codex 추가 계정(`claude setup-token`, 또는 여러 자격 증명 파일을 한 번에 끌어다 놓기)과 API 제공자(Anthropic, 모든 OpenAI 호환 엔드포인트)를 추가합니다. 채팅마다 모델을 고를 수 있습니다. 키는 서버에 남습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/connections-dark.webp"><img src="docs/screenshots/ko/connections-light.webp" alt="완료된 두 실행의 토큰 수와 예상 비용을 보여 주는 연결 화면"></picture>
</td>
<td valign="top">

**로그인과 역할**<br>
비밀번호 로그인(첫 소유자는 일회용 설정 코드 필요), 소유자/멤버 역할, 로그인 시도 제한. Tailscale ID도 사용할 수 있습니다.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/login-dark.webp"><img src="docs/screenshots/ko/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>더 많은 기능</b></summary>

- **연결 페이지**: 어떤 에이전트 CLI가 설치되어 있는지, 버전, 로그인 여부를 보여 줍니다. Claude 추가 계정(`claude setup-token` 또는 `.credentials.json`)과 Codex 계정(`auth.json`, 계정마다 별도 `CODEX_HOME`)을 일괄 가져오기와 설정 안내로 추가하고, API 제공자(Anthropic, 모든 OpenAI 호환 엔드포인트)도 추가합니다. 키는 서버에 남습니다.
- **모델 선택**: 채팅, 작업, 인계마다 모델(CLI가 지원하면 effort도)을 고릅니다. 각 답변과 작업 카드에 표시됩니다.
- **외관**: 사용자별 테마, 강조 색, 밀도, 배경(기본 그라데이션 또는 직접 올린 이미지, 글자가 잘 읽히도록 어둡게·흐리게 조절).
- **내장 API 에이전트**: API 모델의 경우 Hub가 다섯 가지 도구(`list_dir`, `read_file`, `search`, `write_file`, `append_log`)로 자체 에이전트 루프를 실행합니다. 쓰기는 `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/`, `papers/<slug>/`(논문 노트는 추가만 가능)로 제한됩니다. 셸 없음, 네트워크 없음. CLI 에이전트와 같은 스냅샷, 되돌리기, 검토를 제공합니다.
- **로그인**: 소유자/멤버 역할과 일회용 설정 코드를 쓰는 비밀번호 로그인, 또는 Tailscale ID. [보안 모델](#security-model) 참고.
- **공유 서비스**: 인터넷에 노출되는 유일한 부분. `shares/`의 결과물이나 작업 공간 파일로 가는 토큰 링크로, 비밀번호, 만료, 조회수 제한, 취소, 버전 기록과 diff가 있는 편집 가능 링크를 지원합니다.
- **수집(ingest) 서비스**: 파이프라인 서버가 정해진 파일만 `research/<이름>/`에 쓰고 당신의 피드백을 가져가는 HTTPS 엔드포인트(Basic 인증, scrypt 해시 비밀번호).
- **`mynas` CLI와 도구 하나짜리 MCP**: 악센트 무시 검색, 논문, 노트, 파이프라인 맥락, 기각된 아이디어, 메모리 제안, 플러그인, 사용량, GPU. MCP 서버는 CLI를 호출하는 도구 하나만 노출하며, 셸이 없는 에이전트용입니다. `wishbench`는 `mynas` 명령을 전달하고 `demo`, `doctor`, `backup`, `restore`를 추가합니다.
- **명령 팔레트**(Ctrl+K), 활동 로그, "처리할 일" 받은편지함, 모바일 레이아웃.

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/palette-dark.webp"><img src="docs/screenshots/ko/palette-light.webp" alt="명령 팔레트" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ko/shares-dark.webp"><img src="docs/screenshots/ko/shares-light.webp" alt="공유 링크" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/ko/phone-overview.webp" alt="에이전트 요청 입력란과 검토할 작업이 보이는 휴대폰 개요" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/ko/phone-paper.webp" alt="휴대폰 다크 모드에서 본 Mamba 논문. 전체 36쪽 중 14쪽까지의 읽기 진도와 스캔 지연 시간에 관한 메모" width="200">
</p>

</details>

## 작동 방식

```mermaid
flowchart LR
  U["브라우저 / 휴대폰"] -->|"HTTPS (Tailscale Serve<br/>또는 리버스 프록시)"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|읽기 / 쓰기| W[("작업 공간<br/>Markdown · YAML · JSON · PDF")]
  H -->|실행| C["CLI 에이전트<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["API 모델<br/>Anthropic · OpenAI 호환 · Ollama"]
  C <-->|같은 파일, 같은 규칙| W
  H -->|전 / 후| S[("스냅샷 저장소<br/>~/.config/mynas-hub/shadow.git")]
  H -->|링크 생성| SH["공유 서비스 (:8788)"]
  SH -->|읽기 전용| W
  V["방문자"] -->|토큰 링크| SH
  P["선택적 파이프라인<br/>(GPU 서버)"] -->|"ingest (:8789) 또는 rsync"| W
  M["mynas CLI / MCP"] <--> W
```

Hub는 데이터를 독점하지 않습니다. 당신과 에이전트가 편집하는 바로 그 파일을 읽고 씁니다. 작업 공간 규칙은 [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md)에 있으니 복사해서 맞게 고치세요. 아키텍처 상세: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 빠른 시작

> [!IMPORTANT]
> **Wishbench 전용 장비를 쓰세요.** 에이전트는 Wishbench를 실행하는 사용자 권한으로 명령을 실행합니다. 이 용도로만 쓰는 곳(남는 PC, VM, VPS, 또는 아래 Docker 컨테이너)에 설치하세요. SSH 키, 비밀번호 관리자, 암호화폐 지갑이 있는 노트북에는 설치하지 마세요.
> VPS에서는 Hub를 `127.0.0.1`에 두고 Tailscale이나 비밀번호 로그인이 있는 HTTPS 리버스 프록시로 접속하세요. 8787 포트를 인터넷에 절대 열지 마세요.

**한 줄 설치**(Linux. Docker가 있으면 Docker로, 없으면 Node.js 22와 systemd 사용자 서비스로 실행합니다. 다시 실행하면 업데이트됩니다):

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows** (PowerShell; `git`과 Node.js 22, 또는 Docker Desktop 필요):

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

`-Docker`를 붙이면 Docker를 씁니다. 기본으로는 Hub와 공유 서비스를 숨은 Node 프로세스로 실행하고 로그인할 때 자동 시작합니다(시작프로그램 폴더의 `Wishbench.cmd`, `-NoAutostart`로 생략). 다른 옵션: `-Dir`, `-Port`, `-NoStart` ([`install.ps1`](install.ps1)을 내려받아 `./install.ps1 -Docker`처럼 실행).

작업 공간을 `~/wishbench`, 코드를 `~/wishbench/apps`에 두고 `http://127.0.0.1:8787`에서 Hub를 시작한 뒤 첫 로그인용 일회용 설정 코드를 출력합니다. 옵션은 `bash -s --` 뒤에 붙입니다: `--docker`, `--native`, `--dir DIR`, `--port N`, `--no-start`. sudo를 쓰지 않고 127.0.0.1 밖으로 포트를 열지 않습니다. 먼저 읽어 보려면 [`install.sh`](install.sh)를 내려받아 `bash install.sh`로 실행하세요. 직접 하는 경우의 같은 단계:

**Docker(권장).** 가장 격리된 구성입니다. 에이전트는 마운트한 작업 공간과 컨테이너 자체의 홈만 볼 수 있습니다. 이미지에 Claude Code와 Codex가 들어 있습니다. `docker compose exec -it research-hub claude` / `codex login --device-auth`로 로그인하거나 **연결** 페이지에서 로그인하세요(`claude setup-token` 토큰, Codex `auth.json`). 자세한 내용, GPU, 제한: [docker/README.md](docker/README.md).

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # 첫 로그인용 일회용 코드
```

**수동 설치** (Antigravity, NVIDIA Container Toolkit 없는 로컬 GPU, 또는 Wishbench 자체 개발용. Linux, Node.js 22, `git`):

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # 코드는 <작업 공간>/apps에 있어야 합니다
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

선택 사항: `pdftotext`(poppler-utils), `nvidia-smi`, Tailscale, 그리고 쓰려는 에이전트 CLI(`claude`, `codex`, `agy`)를 호스트에 설치하고 로그인해 두세요.

<details>
<summary><b>systemd 유닛, Tailscale, 공유 서비스, CLI를 PATH에</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788, 공유 링크
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789, 파이프라인을 쓸 때만
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/wishbench.mjs ~/.local/bin/wishbench   # 선택: 별칭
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

`share-service.service`와 `mynas-ingest.service`도 같은 방식으로 만든 뒤:

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub: tailnet 내부 전용
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # 공유 링크: 공개
```

Hub 자체를 공개 Funnel이나 공개 포트에 두지 마세요. 단계별 가이드(영어): [`docs/getting-started.md`](docs/getting-started.md).

</details>

### 첫 실행: 로그인

1. Hub를 시작하고 엽니다. 소유자가 아직 없으면 서버 로그에 **일회용 설정 코드**(8자)가 출력됩니다.
2. 코드, 사용자 이름, 비밀번호(8자 이상)를 입력하면 **소유자**가 만들어집니다. (화면 없는 환경: `node apps/tools/hub-user.mjs add <이름> --owner`.)
3. **멤버**는 Hub에서, 또는 `node apps/tools/hub-user.mjs add|passwd|remove|list`로 추가합니다. 멤버는 라이브러리, 채팅, 에이전트, 파일을 쓸 수 있고, 사용자·연결·DEV 모드 관리, 메모리와 플러그인 승인, 공유 링크 생성은 소유자만 할 수 있습니다.

비밀번호는 scrypt로 해시되고, 세션 토큰은 SHA-256 해시만 저장되며, 로그인 실패는 속도 제한됩니다. 기본값은 `HUB_AUTH=password`입니다. `HUB_OWNER`를 설정하고 `HUB_AUTH`를 설정하지 않으면 `tailscale` 모드가 되어 Tailscale Serve가 붙인 ID 헤더를 신뢰합니다. `HUB_AUTH=none`은 로컬 개발 전용입니다.

## 에이전트 연결

Hub에서 **연결** 페이지를 엽니다. 누구나 볼 수 있지만 변경은 소유자만 가능합니다.

| 종류 | 방법 | 자격 증명 위치 |
|---|---|---|
| **Claude Code** | 호스트에 `claude`를 설치하고 로그인. 추가 계정: `claude setup-token` 후 연결 페이지에서 토큰을 추가하거나 `.credentials.json`을 업로드(`node tools/agent-account.mjs import <파일>`도 가능). | CLI 자체 설정(`~/.claude`). 추가 계정은 `~/.config/mynas-hub/claude-accounts/<이름>/` |
| **Codex** | 호스트에 `codex`를 설치하고 `codex login` 실행. 추가 계정: `codex login`으로 만든 `auth.json`을 연결 페이지에서 업로드. 계정마다 별도 `CODEX_HOME`으로 실행됩니다. | `~/.codex`. 추가 계정은 `~/.config/mynas-hub/codex-accounts/<이름>/` |
| **Antigravity** | `agy`를 설치하고 데스크톱 세션에서 로그인. Hub는 `PreToolUse` 가드 훅이 `private/` 테스트 읽기를 거부할 때만 실행합니다. | 데스크톱 키링 |
| **Anthropic API** | 연결 페이지에서 API 키 추가. | `~/.config/mynas-hub/secrets.json` (권한 600) |
| **OpenAI 호환** | 기본 URL, 키, 모델 추가: OpenAI, OpenRouter, Ollama(`http://127.0.0.1:11434/v1`), LM Studio, vLLM 등. | 같은 파일 |

**에이전트 보안 모델.** API 키는 서버에만 있고 브라우저로 보내지지 않습니다. CLI 에이전트는 당신의 사용자 권한으로, 제한된 도구 목록(Claude Code `--allowedTools`/`--disallowedTools`, Antigravity 가드 훅, Codex 작업 공간 규칙) 아래 실행됩니다. `curl`/`wget`/`rm`/`sudo`/`git push` 불가, `private/`·`.share/` 접근 불가, `research/`는 읽기 전용, 다운로드는 사설 주소를 막는 `tools/fetch-file.mjs`로만 가능합니다. API 모델은 파일 도구 다섯 개만 있고 **셸이 없는** 내장 에이전트를 씁니다. 두 종류 모두 실행마다 스냅샷되어 되돌릴 수 있습니다. 이것은 안전 장치이지 샌드박스가 아닙니다. [`docs/security.md`](docs/security.md)를 참고하세요.

## 설정

모든 설정은 환경 변수로 합니다.

<details>
<summary><b>환경 변수</b></summary>

| 변수 | 사용처 | 의미 | 기본값 |
|---|---|---|---|
| `HUB_ROOT` | hub, share, ingest, `mynas` | 작업 공간 디렉터리 | `apps/`의 상위 |
| `HOST`, `PORT` | hub, share, ingest | 수신 주소와 포트 | `127.0.0.1`; `8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`, `tailscale`, `none`(개발 전용) | `HUB_OWNER`가 있으면 `tailscale`, 없으면 `password` |
| `HUB_OWNER` | hub | 허용할 Tailscale 로그인(`HUB_AUTH=tailscale`) | 비어 있음 |
| `HUB_OWNER_NAME` | hub | 인사말과 `memory/MEMORY.md` 제목에 쓰는 이름 | 비어 있음 |
| `HUB_USERS`, `HUB_SESSIONS` | hub, `tools/hub-user.mjs` | 사용자(scrypt 해시)와 세션(토큰의 SHA-256) | `~/.config/mynas-hub/users.json`, `sessions.json` |
| `HUB_SECRETS` | hub | 제공자 API 키(권한 600) | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | 추가로 허용할 `Host` 헤더(쉼표 구분) | 비어 있음 |
| `SHARE_BASE_URL` | hub | 공유 서비스의 공개 기본 URL | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | `research/` 확인 주기(ms) | `60000` |
| `CLAUDE_CONFIG_DIR` | hub, `mynas` | 기본 Claude Code 설정 디렉터리(할당량 장부) | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub, `mynas`, `tools/claude-account.mjs` | 추가 Claude 계정 | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub, `mynas` | Codex 홈(할당량 장부) | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub, `tools/agent-account.mjs` | 추가 Codex 계정(계정마다 `CODEX_HOME` 하나) | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`, `HUB_MODE_FILE` | hub | 모드를 `user` 또는 `dev`로 고정. 설정하지 않으면 설정 화면에서 소유자가 고른 값을 이 파일에 저장 | 미설정(`user`), `~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | 사용자별 외관 설정과 배경 이미지 | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | 승인된 메모리 등록부 | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub, `mynas` | 승인된 플러그인 등록부(파일 해시) | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | 플러그인 마켓(쉼표로 구분한 URL, `off`로 끄기). 게시자와 마켓의 코드 검토 정책을 표시 | Wishbench의 `registry/plugins.json` |
| `PLUGIN_SOURCES` | hub | 마켓에서 받은 플러그인의 출처(저장소, 커밋) | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | 에이전트 실행 스냅샷 저장소 | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub, `mynas` | SSH GPU 호스트 목록 | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | ingest 계정(scrypt 해시) | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`, MCP | `activity.log`에 기록할 이름 | `agent` (MCP 경유 시 `mcp`) |
| `MYNAS_URL`, `MYNAS_NETRC` | `tools/research/*.sh` | 파이프라인 전송용 ingest URL과 netrc | 필수, `~/.mynas-netrc` |
| `E2E_TMP`, `E2E_OUT`, `E2E_KEEP` | e2e 테스트 | 임시 디렉터리, 스크린샷 디렉터리, 임시 데이터 보존 | OS 임시 디렉터리 |

</details>

<a id="security-model"></a>

## 보안 모델

**보호되는 것:** Hub는 `127.0.0.1`에서 수신하고 로그인(비밀번호 또는 Tailscale ID)을 요구합니다. `Host` 검사로 DNS 리바인딩을 막고, 모든 쓰기 요청에 `x-hub: 1` 헤더가 필요합니다(CSRF 방지). UI에는 엄격한 CSP(`script-src 'self'`), 미리보기에는 샌드박스 CSP가 적용됩니다. `private/`와 `.share/`는 제공되지도, 에이전트에 넘겨지지도 않습니다. 승인 기록, 스냅샷, 사용자, 세션, API 키는 작업 공간 밖 `~/.config/mynas-hub/`에 있습니다. 플러그인은 Node 권한 모델과 샌드박스 iframe에서 실행되며, 공유 링크는 소유자 작업입니다.

**모드.** **USER**(기본)는 이 README가 설명하는 그대로입니다. 에이전트는 `apps/`의 코드를 건드리거나 `git`, `node`를 실행할 수 없습니다. **DEV**는 Wishbench 자체를 개발하는 사람을 위한 모드입니다. 소유자가 **설정 → Hub 모드**에서 (확인 후) 켜면 Claude Code는 `apps/` 수정과 `node`/`npm test` 실행을 할 수 있고, Antigravity는 `apps/`에 쓸 수 있습니다. 에이전트는 커밋이나 푸시를 하지 않으며 공개 저장소에 접근할 수 없습니다. Hub가 에이전트 환경에서 git/GitHub 자격 증명을 제거하고 `git commit`/`push`와 `gh`를 막으며, `tools/git-hooks/`의 git hook도 Hub 에이전트의 커밋과 푸시를 거부합니다. 변경을 검토한 뒤 직접 커밋하세요. `private/`, `.share/`, `site/`는 계속 막힙니다. 켜져 있는 동안 앱 이름 옆에 **DEV** 배지가 보입니다. `HUB_MODE=user|dev`로 모드를 고정할 수 있습니다(공유 서버에 유용). `node`/`npm` 실행은 임의 코드 실행과 같으므로 DEV는 직접 관리하는 장비에서만 쓰세요.

**보호되지 않는 것:** CLI 에이전트는 OS 사용자로 실행되므로, 도구 목록과 규칙은 위험을 줄일 뿐 탈취되었거나 프롬프트 인젝션을 당한 에이전트를 가두지는 못합니다. Node 22는 플러그인의 네트워크 접근을 막지 못합니다. 코드는 독립적인 보안 감사를 받지 않았습니다.

**한 문단 위협 모델:** Wishbench는 자신이 통제하는 장비 위의 신뢰할 수 있는 소유자 한 명, 신뢰할 수 있는 몇 명의 멤버, 공유 서비스(그리고 선택적으로 ingest)에만 닿을 수 있는 신뢰할 수 없는 인터넷, 그리고 유용하지만 실수할 수 있고 악의적인 콘텐츠(웹 페이지, PDF, 파이프라인 데이터)를 읽을 수도 있는 에이전트를 가정합니다. 목표는 에이전트의 실수가 항상 보이고 되돌릴 수 있으며, 낯선 사람이 작업 공간에 닿을 수 없게 하는 것입니다. 상세 내용과 취약점 신고 방법: [`docs/security.md`](docs/security.md).

## 비교

Wishbench의 위치를 대략 보여 주는 지도입니다. 2026년 12월 기준 공개 문서를 바탕으로 했으며, 다른 프로젝트는 빠르게 바뀌므로 수정 제안을 환영합니다.

| | Wishbench | Obsidian + 플러그인 | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| 데이터가 일반 파일 | ✅ | ✅ | ❌ 데이터베이스 | ❌ 데이터베이스 | ❌ 데이터베이스 + 벡터 저장소 | ⚠️ 파일 + SQLite |
| 셀프 호스팅 웹 UI | ✅ | ❌ 데스크톱 앱 | ✅ | ✅ | ✅ | ❌ 데스크톱 앱 |
| 코딩 에이전트 CLI 구동(Claude Code, Codex) | ✅ | ⚠️ 커뮤니티 플러그인 | ❌ | ❌ | ❌ | ❌ |
| API 및 로컬 모델(Ollama 등) | ✅ | ⚠️ 커뮤니티 플러그인 | ✅ | ✅ | ✅ | ⚠️ 플러그인 |
| AI 수정의 diff + 파일별 되돌리기 | ✅ | ⚠️ 파일 복구 스냅샷 | ❌ | ❌ | ❌ | ❌ |
| 다중 사용자 | ⚠️ 소유자 + 멤버 | ⚠️ 유료 Sync | ✅ | ✅ | ✅ | ⚠️ 그룹 라이브러리 |
| 논문 라이브러리 / PDF 읽기 | ⚠️ 기본 | ⚠️ 플러그인 | ❌ | ❌ | ⚠️ 문서 채팅 | ✅ 탁월 |
| 문서 RAG | ❌ 에이전트가 파일 검색 | ⚠️ 플러그인 | ✅ | ✅ | ✅ | ❌ |
| 성숙도 | 초기, 소규모 | 성숙 | 성숙 | 성숙 | 성숙 | 매우 성숙 |

인용 관리는 Zotero, 모델과 문서를 위한 세련된 다중 사용자 채팅은 Open WebUI / LibreChat / AnythingLLM, 최고의 노트 편집기는 Obsidian을 고르세요. 코딩 에이전트와 API 모델이 내 파일을 직접 다루게 하고 검토·되돌리기를 원한다면 Wishbench를 고르세요.

<a id="roadmap"></a>

## 로드맵

- [x] 논문 라이브러리, 노트, 기록이 있는 파일 편집기
- [x] CLI 에이전트와 채팅, 에이전트·계정 간 인계
- [x] 스냅샷, diff, 파일별 되돌리기가 있는 작업 보드
- [x] 공유 메모리, 승인과 샌드박스가 있는 플러그인
- [x] GPU 페이지, 할당량 장부, 연구 파이프라인 대시보드
- [x] Docker Compose, 예제 작업 공간, 영어 README
- [x] 역할이 있는 비밀번호 로그인, 연결 페이지, 내장 API 에이전트
- [x] **UI 6개 언어 지원** (영어, 베트남어, 중국어, 일본어, 한국어, 스페인어)
- [x] **라이선스: Apache-2.0**
- [ ] Docker 이미지에서 에이전트 CLI 사용
- [ ] macOS 및 Windows(WSL2)용 검증된 설치 가이드
- [ ] 파이프라인이 기록하는 실험 영수증(코드, 데이터, 매개변수, 장비)
- [ ] 휴대폰에서 수집(PWA 공유 대상), 필요 시 OCR, 중복 감지
- [ ] 전체 Hub 없이 쓸 수 있는 Agent SDK 패키지(먼저 모노레포 안에서, 나중에 분리)
- [ ] Computer-use 어댑터(Playwright, Chrome DevTools)
- [ ] 실제 워크플로 데모 영상
- [ ] 서명된 릴리스와 변경 로그

## 자주 묻는 질문

<details>
<summary><b>비용이 드나요?</b></summary>

Wishbench 자체는 무료입니다. 연결한 에이전트 비용만 듭니다. CLI는 Claude나 ChatGPT 구독, API는 토큰당 과금입니다. Ollama나 LM Studio의 로컬 모델은 전기료뿐입니다. 할당량 장부로 구독 사용량을 확인할 수 있습니다.
</details>

<details>
<summary><b>어떤 에이전트를 써야 하나요?</b></summary>

아무거나 괜찮습니다. 모두 같은 파일과 규칙을 공유합니다. 여러 단계의 작업은 CLI 에이전트(Claude Code, Codex)가 가장 잘합니다. 내장 API 에이전트는 더 단순하고 셸이 없어, 저렴한 모델이나 로컬 모델과 함께 쓸 때 더 안전합니다.
</details>

<details>
<summary><b>로컬 모델로 완전히 오프라인으로 쓸 수 있나요?</b></summary>

Hub와 내장 API 에이전트는 가능합니다. OpenAI 호환 제공자를 Ollama(`http://127.0.0.1:11434/v1`), LM Studio, vLLM으로 지정하세요. arXiv에서 논문 추가와 Radar 플러그인은 인터넷이 필요합니다. 작은 로컬 모델은 작업 공간 규칙을 덜 지키니 diff를 확인하세요.
</details>

<details>
<summary><b>내 데이터는 어디로 가나요?</b></summary>

파일은 당신의 장비에 남습니다. 텍스트는 당신(또는 당신이 시작한 에이전트)이 보낼 때만 모델 제공자에게 갑니다. CLI 에이전트는 읽은 내용을 각 벤더에 보내고, API 제공자는 내장 에이전트가 읽은 파일을 받습니다. 로컬 모델이라면 아무것도 장비를 떠나지 않습니다. `private/`는 에이전트에 절대 넘겨지지 않습니다.
</details>

<details>
<summary><b>GPU가 필요한가요?</b></summary>

아니요. Hub는 작은 Node.js 앱입니다. GPU 페이지는 선택 사항이며 이미 가진 GPU(로컬 또는 SSH)만 보여 줍니다. 로컬 모델을 직접 돌릴 때만 GPU가 필요합니다.
</details>

<details>
<summary><b>Windows나 macOS에서 되나요?</b></summary>

Linux에서 개발합니다. CI가 Ubuntu, Windows, macOS에서 스모크 테스트(서버 시작, 파일, 파일 첨부 채팅, npm `.cmd` shim을 통한 에이전트 CLI, 경로 검사)와 설치 스크립트를 실행합니다. Windows에서는 `install.ps1`(Node.js 또는 Docker Desktop)로 설치하세요. WSL2도 됩니다. Windows에서 다른 점: GPU 페이지는 SSH로 연결한 컴퓨터만 보고, systemd가 없습니다(설치 스크립트가 시작프로그램 폴더를 씁니다). 제보와 수정을 환영합니다. [테스트 돕는 방법](docs/help-test.md)(영어)을 참고하세요.
</details>

<details>
<summary><b>백업은 어떻게 하나요?</b></summary>

두 폴더를 백업하세요. 작업 공간(`restic`, `borg`, `rsync`, git 저장소 등 무엇이든)과 `~/.config/mynas-hub`(승인 기록, 스냅샷, 사용자, API 키 — 비밀로 취급하세요)입니다.
</details>

<details>
<summary><b>왜 데이터베이스 대신 일반 파일인가요?</b></summary>

모든 도구와 에이전트가 어댑터 없이 데이터를 다룰 수 있도록, 언제든 떠날 수 있도록, 그리고 diff와 되돌리기가 단순한 파일 작업이 되도록 하기 위해서입니다. 대신 Hub는 쿼리 대신 폴더를 훑는데, 개인이나 작은 팀 작업 공간에는 충분합니다.
</details>

<details>
<summary><b>연구자가 아니어도 쓸모가 있나요?</b></summary>

논문 라이브러리와 파이프라인 대시보드는 연구 지향적이지만, 핵심(파일 + 에이전트 + 검토/되돌리기 + 메모리 + 플러그인)은 어떤 노트, 문서, 글쓰기에도 쓸 수 있습니다. 쓰지 않는 부분은 비워 두면 됩니다.
</details>

<details>
<summary><b>UI는 어떤 언어를 지원하나요?</b></summary>

English, Tiếng Việt, 简体中文, 日本語, 한국어, Español입니다. 처음 접속하면 브라우저 언어를 따르고, 로그인 화면이나 **설정 → 외관**에서 바꿀 수 있습니다(계정별 저장). 에이전트는 여전히 질문한 언어로 답합니다. 언어 추가나 어색한 번역 수정은 [CONTRIBUTING.md](CONTRIBUTING.md#translations)를 보세요.
</details>

## 기여하기

이슈와 풀 리퀘스트를 환영합니다. AI가 작성한 것이라도 당신이 직접 검토하고 테스트했다면 괜찮습니다. 제출 전에 엔드투엔드 테스트를 실행하고, 스크린샷은 [`docs/screenshots/capture.mjs`](docs/screenshots/README.md)로 다시 만드세요. 자세한 내용: [CONTRIBUTING.md](CONTRIBUTING.md).

## 감사의 말

[Express](https://expressjs.com/), [Multer](https://github.com/expressjs/multer), [yaml](https://eemeli.org/yaml/), [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), [Playwright](https://playwright.dev/)로 만들었습니다. [Claude Code](https://www.anthropic.com/claude-code), [Codex](https://github.com/openai/codex), Antigravity, [Ollama](https://ollama.com/), [Tailscale](https://tailscale.com/)과 함께 동작합니다. 사람의 지시와 검토 아래 AI 코딩 에이전트로 개발했습니다. 배지는 [shields.io](https://shields.io/) 제공.

## 스타 기록

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="스타 기록 차트" width="600">
</a>

<a id="license"></a>

## 라이선스

Wishbench는 [Apache License 2.0](LICENSE)으로 배포됩니다. 라이선스와 저작권 고지([`NOTICE`](NOTICE))를 유지하고 수정한 파일을 표시하면 상업용·비공개 소스 제품을 포함해 사용, 수정, 재배포할 수 있습니다. 기여자의 특허권 허여도 포함됩니다. **있는 그대로** 제공되며 보증은 없습니다([면책 조항](#disclaimer) 참고).
