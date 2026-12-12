<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Wishbench 标志">

# Wishbench

**带上想法和一点配额，智能体为你搭出想要的工作区。**<br>
**带上你的智能体，数据留在你手里，每处修改都由你审阅。**<br>
Wishbench 是一个自托管的 Web 工作区，支持 Claude Code、Codex、Antigravity 和任意 LLM API（Anthropic、OpenAI 兼容接口、Ollama）。你的笔记、论文和草稿都是你自己机器上的普通 Markdown 文件；智能体读取并修改它们，它们做的每一处修改你都可以审阅和撤销。你可以把它当作研究笔记本和论文库、编程智能体的共同工作区，或者写作草稿台。只需一个 Node.js 进程，无需构建，也无需云账号。

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

[English](README.md) | [Tiếng Việt](README.vi.md) | **简体中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **实验性软件。** Wishbench 在人类主导和审阅下借助 AI 辅助开发。**目前尚未经过独立的安全审计。**
> 智能体的工具限制和守护钩子（guard hook）并不是真正的沙箱：命令行智能体以你的操作系统用户权限运行。Wishbench 会接触敏感文件（Claude 的 `.credentials.json`、Codex 的 `auth.json`、API 密钥、通过 SSH 访问的 GPU 主机），请在你自己掌控的机器上运行它，并先阅读 [SECURITY](docs/security.md)。
> 本软件按**“原样”（AS IS）**提供，不提供任何形式的担保，不承担任何责任，也不承诺任何支持。
> 你需要对自己的数据、API 费用以及你所连接的智能体的行为负责。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/overview-dark.webp">
    <img src="docs/screenshots/zh-CN/overview-light.webp" alt="Wishbench 概览，显示给智能体的请求草稿、研究问题和待审核事项" width="900">
  </picture>
  <br><sub>使用演示数据的概览页。界面支持 English、Tiếng Việt、简体中文、日本語、한국어 和 Español。</sub>
</p>

## 三个核心工作流

**研究。** 智能体阅读你的论文和笔记，在 `notes.md` 中追加带日期的条目，并把结果作为普通文件保存在工作区里。另一台服务器上的流水线把状态、想法和文档推送到 `research/<名称>/`；Hub 将其显示为仪表盘，`mynas context` / `mynas rejected` 则在智能体提出新方向之前给出流水线摘要，包括已经失败的想法。

**智能体工作区。** Claude Code、Codex、Antigravity 和 API 模型在同一个工作区里按同一套规则工作。对话可以移交给另一个智能体或账号，例如某个账号配额用完时。每次运行都会生成快照；你审阅 diff，撤销单个文件或整次运行。

**远程算力。** GPU 页面列出本机和 SSH 主机上的 GPU：利用率、空闲显存和正在运行的任务（用户、PID、运行时长），只读。训练流水线通过 HTTPS（ingest）或 rsync 把结果推回工作区，并以同样方式取回你对其提问的回答。

## 为什么选择 Wishbench？

- **文件就是数据库。** 笔记、论文、记忆和结果都是同一文件夹里的 Markdown、YAML、JSON 和 PDF。`git`、`rsync`、`grep` 和你的编辑器照常可用，无需数据库服务器。
- **任何智能体都能用。** Claude Code、Codex、Antigravity 命令行工具，或任何 API 模型（Anthropic、OpenAI、OpenRouter、Ollama、LM Studio、vLLM……）都在同一批文件上、遵循同一套规则（`CLAUDE.md` / `AGENTS.md`）工作。换智能体不会丢失任何东西。
- **先审阅，再保留。** 每次智能体运行前后都会做快照。你可以按文件查看 diff，撤销单个文件或整次运行。
- **智能体提议，你来批准。** 长期存在的内容（记忆、插件）先放进 `_proposed/` 文件夹，由你在网页上批准。批准记录存放在工作区之外，智能体无法写入。
- **运行在你自己的机器上。** 一个 Node.js 进程，无需构建，无需云账号。通过 Tailscale 或你自己的反向代理访问。

## 适合谁？

| 你是…… | 你能得到…… |
|---|---|
| **学生或研究人员** | 文献库（每篇论文一个文件夹、按页笔记、笔记本照片、PDF），远程实验流水线的看板，以及在回答前会先读你笔记的智能体。 |
| **开发者** | 带前后 diff 和按文件撤销的智能体任务看板、`mynas` 命令行、单工具 MCP 服务器、沙箱插件，以及无需构建的代码库。 |
| **写作者或博主** | `blog/_drafts/` 里的草稿和纯 Markdown 笔记；智能体帮你起草和修改，但从不发布任何内容。可选：每日 AI 简报（10 条论文、仓库和新闻，越南语和英语摘要），由 Hub 检查后发布到你的 GitHub Pages 网站。 |
| **家庭实验室 / 自托管玩家** | Docker Compose、systemd 单元、Tailscale Serve/Funnel 配方、本地与 SSH 主机的 GPU 页面，以及智能体订阅的配额账本。 |
| **小团队** | 带所有者（owner）和成员（member）角色的密码登录、一个共享工作区，以及给外部人员的带密码和有效期的令牌分享链接。 |

## 功能

<table>
<tr>
<td width="50%" valign="top">

**论文与笔记库**<br>
每篇论文一个文件夹（`meta.yaml`、`notes.md`、`paper.pdf`、`photos/`）。按状态、标签或文本筛选；按页笔记；阅读进度；星标。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/library-dark.webp"><img src="docs/screenshots/zh-CN/library-light.webp" alt="文献库中待导入的 BibTeX 引用预览"></picture>
</td>
<td width="50%" valign="top">

**与任意智能体聊天**<br>
命令行智能体和 API 模型在同一个聊天界面里。会话可续接，浏览器断开后仍继续运行；某个账号配额用完时，可以**移交**给另一个智能体或账号。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/chat-dark.webp"><img src="docs/screenshots/zh-CN/chat-light.webp" alt="比较 S4 和 Mamba 的已完成对话，附词元用量和预估费用"></picture>
</td>
</tr>
<tr>
<td valign="top">

**带 diff 与撤销的智能体任务看板**<br>
每次运行都快照到工作区之外的隐藏 git 仓库。查看 diff，撤销单个文件或整次运行；如果你之后又改过文件，撤销会拒绝覆盖。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/task-diff-dark.webp"><img src="docs/screenshots/zh-CN/task-diff-light.webp" alt="任务差异视图，显示阅读计划中新增的 4K 序列对照实验"></picture>
</td>
<td valign="top">

**研究流水线看板**<br>
远程流水线（例如 GPU 服务器）推送 `status.json`、`papers.json` 和文档；Hub 展示任务通道、想法、图表以及等你回答的问题。见 [RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md)。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/research-dark.webp"><img src="docs/screenshots/zh-CN/research-light.webp" alt="研究看板"></picture>
</td>
</tr>
<tr>
<td valign="top">

**文件、编辑器与历史**<br>
浏览、上传、重命名，带预览地编辑 Markdown。保留旧版本，检测冲突写入，不删除任何东西：丢弃的文件进入 `.trash/`。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/files-dark.webp"><img src="docs/screenshots/zh-CN/files-light.webp" alt="并排显示阅读计划的 Markdown 原文和预览的编辑器"></picture>
</td>
<td valign="top">

**共享记忆**<br>
`memory/MEMORY.md` 是经批准的索引，每个智能体在会话开始时都会读取。智能体只能提议到 `memory/_proposed/`。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/memory-dark.webp"><img src="docs/screenshots/zh-CN/memory-light.webp" alt="记忆"></picture>
</td>
</tr>
<tr>
<td valign="top">

**GPU 页面与配额账本**<br>
本地 GPU 加 SSH 主机：空闲 GPU、显存、运行中的任务（只读，固定命令）。智能体配额按剩余量显示：Claude Code 每 5 小时窗口的 token 用量（以及通过状态栏获得的剩余百分比），Codex 5 小时和每周窗口的剩余百分比，Antigravity 来自 `agy usage`。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/gpu-dark.webp"><img src="docs/screenshots/zh-CN/gpu-light.webp" alt="GPU 页面"></picture>
</td>
<td valign="top">

**需审阅的沙箱插件**<br>
智能体把插件写进 `plugins/_proposed/`；你阅读代码和权限后批准。服务端代码运行在 Node `--permission` 子进程中，界面运行在沙箱 iframe 中。[指南](docs/PLUGINS.md)。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/plugins-dark.webp"><img src="docs/screenshots/zh-CN/plugins-light.webp" alt="待读论文插件的审核界面，显示所需权限、源文件和 SHA-256 摘要"></picture>
</td>
</tr>
<tr>
<td valign="top">

**连接任意智能体或 API**<br>
查看哪些 CLI 已安装并登录，添加更多 Claude 和 Codex 账号（`claude setup-token`，或一次拖入多个凭据文件），添加 API 提供方（Anthropic、任何 OpenAI 兼容端点）。每个对话可选模型。密钥留在服务器上。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/connections-dark.webp"><img src="docs/screenshots/zh-CN/connections-light.webp" alt="连接页面显示两次已完成运行的词元数和预估费用"></picture>
</td>
<td valign="top">

**登录与角色**<br>
密码登录，首个所有者需一次性设置码；所有者/成员角色；登录限速。也可使用 Tailscale 身份。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/login-dark.webp"><img src="docs/screenshots/zh-CN/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>更多功能</b></summary>

- **连接页面**：显示已安装哪些智能体命令行、版本以及是否已登录；添加额外的 Claude 账号（`claude setup-token` 或 `.credentials.json`）和 Codex 账号（`auth.json`，每个账号有自己的 `CODEX_HOME`），支持批量导入并附有设置指南；添加 API 提供方（Anthropic、任何 OpenAI 兼容端点）。密钥留在服务器上。
- **模型选择**：按对话、按任务、按交接选择模型（CLI 支持时还可选推理强度）；显示在每条回答和任务卡片上。
- **外观**：每个用户各自的主题、强调色、密度和背景（预设渐变或你自己的图片，带遮罩和模糊，保证文字清晰可读）。
- **内置 API 智能体**：对 API 模型，Hub 运行自己的智能体循环，提供五个工具（`list_dir`、`read_file`、`search`、`write_file`、`append_log`）。只能写入 `notes/`、`blog/`、`cv/`、`inbox/`、`shares/`、`views/` 和 `papers/<slug>/`（论文笔记只能追加）。没有 shell，没有网络。与命令行智能体一样有快照、撤销和审阅。
- **登录**：带所有者/成员角色和一次性设置码的密码登录，或 Tailscale 身份。见[安全模型](#security-model)。
- **分享服务**：唯一面向互联网的部分。指向 `shares/` 中的作品或工作区文件的令牌链接，支持密码、有效期、浏览次数上限、撤销，以及带版本历史和 diff 的可编辑链接。
- **接收服务（ingest）**：HTTPS 端点（Basic 认证，scrypt 哈希密码），让流水线服务器把固定的一组文件写入 `research/<名称>/` 并取回你的反馈。
- **`mynas` 命令行与单工具 MCP**：忽略重音的搜索、论文、笔记、流水线上下文、已否决的想法、记忆提议、插件、用量、GPU。MCP 服务器只暴露一个调用命令行的工具，供没有 shell 的智能体使用。`wishbench` 转发 `mynas` 的命令，并新增 `demo`、`doctor`、`backup`、`restore`。
- **命令面板**（Ctrl+K）、活动日志、“待处理”收件箱、移动端布局。

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/palette-dark.webp"><img src="docs/screenshots/zh-CN/palette-light.webp" alt="命令面板" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/zh-CN/shares-dark.webp"><img src="docs/screenshots/zh-CN/shares-light.webp" alt="分享链接" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/zh-CN/phone-overview.webp" alt="手机概览中的智能体请求输入框和待审核事项" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/zh-CN/phone-paper.webp" alt="手机深色模式下的 Mamba 论文页，显示已读至第 14 页（共 36 页）以及有关扫描延迟的笔记" width="200">
</p>

</details>

## 工作原理

```mermaid
flowchart LR
  U["浏览器 / 手机"] -->|"HTTPS，经 Tailscale Serve<br/>或你的反向代理"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|读 / 写| W[("工作区<br/>Markdown · YAML · JSON · PDF")]
  H -->|启动| C["命令行智能体<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["API 模型<br/>Anthropic · OpenAI 兼容 · Ollama"]
  C <-->|同样的文件，同样的规则| W
  H -->|前 / 后| S[("快照仓库<br/>~/.config/mynas-hub/shadow.git")]
  H -->|创建链接| SH["分享服务 (:8788)"]
  SH -->|只读| W
  V["访客"] -->|令牌链接| SH
  P["可选流水线<br/>(GPU 服务器)"] -->|"ingest (:8789) 或 rsync"| W
  M["mynas 命令行 / MCP"] <--> W
```

Hub 从不独占你的数据：它读写的正是你和智能体也在编辑的文件。工作区规则在 [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md)，复制后按需修改。架构细节：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 快速开始

> [!IMPORTANT]
> **给 Wishbench 一台专用机器。** 智能体以运行 Wishbench 的用户身份执行命令。请把它装在只做这件事的设备上：闲置电脑、虚拟机、VPS，或下面的 Docker 容器。不要装在存有 SSH 密钥、密码管理器或加密货币钱包的笔记本上。
> 在 VPS 上，让 Hub 只监听 `127.0.0.1`，通过 Tailscale 或带密码登录的 HTTPS 反向代理访问。绝不要把 8787 端口开放到互联网。

**一行命令**（Linux；有 Docker 时用 Docker，否则用 Node.js 22 和 systemd 用户服务；再次运行即可更新）：

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows**（PowerShell；需要 `git` 和 Node.js 22，或 Docker Desktop）：

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

加 `-Docker` 使用 Docker；默认以隐藏的 Node 进程运行 Hub 和分享服务，并在登录时自动启动（启动文件夹中的 `Wishbench.cmd`；`-NoAutostart` 可跳过）。其他选项：`-Dir`、`-Port`、`-NoStart`（下载 [`install.ps1`](install.ps1) 后运行 `./install.ps1 -Docker`）。

它把工作区放在 `~/wishbench`、代码放在 `~/wishbench/apps`，在 `http://127.0.0.1:8787` 启动 Hub，并打印首次登录用的一次性设置码。选项放在 `bash -s --` 之后：`--docker`、`--native`、`--dir DIR`、`--port N`、`--no-start`。脚本不使用 sudo，也不会在 127.0.0.1 之外开放端口；想先阅读的话，下载 [`install.sh`](install.sh) 再运行 `bash install.sh`。手动完成的等价步骤：

**Docker（推荐）。** 隔离程度最高：智能体只能看到挂载的工作区和容器自己的主目录。镜像内置 Claude Code 和 Codex。用 `docker compose exec -it research-hub claude` / `codex login --device-auth` 登录，或在**连接**页面登录（`claude setup-token` 令牌、Codex 的 `auth.json`）。详情、GPU 与限制：[docker/README.md](docker/README.md)。

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # 首次登录用的一次性设置码
```

**手动安装**（适用于 Antigravity、没有 NVIDIA Container Toolkit 的本地 GPU，或开发 Wishbench 本身；Linux、Node.js 22、`git`）：

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # 代码应位于 <工作区>/apps
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

可选：`pdftotext`（poppler-utils）、`nvidia-smi`、Tailscale，以及你想用的智能体命令行（`claude`、`codex`、`agy`），需在主机上安装并登录。

<details>
<summary><b>systemd 单元、Tailscale、分享服务、把 CLI 加入 PATH</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788，分享链接
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789，仅在使用流水线时
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/wishbench.mjs ~/.local/bin/wishbench   # 可选：别名
```

`~/.config/systemd/user/research-hub.service`：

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

用同样方式创建 `share-service.service` 和 `mynas-ingest.service`，然后：

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub：仅限你的 tailnet
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # 分享链接：公开
```

切勿把 Hub 本身放到公开的 Funnel 或公网端口上。分步指南（英文）：[`docs/getting-started.md`](docs/getting-started.md)。

</details>

### 首次运行：登录

1. 启动并打开 Hub。在还没有所有者时，服务器日志会打印一个**一次性设置码**（8 个字符）。
2. 输入设置码、用户名和密码（至少 8 个字符），即创建**所有者**。（无界面环境：`node apps/tools/hub-user.mjs add <名称> --owner`。）
3. 在 Hub 中或用 `node apps/tools/hub-user.mjs add|passwd|remove|list` 添加**成员**。成员可以使用文库、对话、智能体和文件；只有所有者能管理用户、连接和 DEV 模式，批准记忆和插件，以及创建分享链接。

密码使用 scrypt 哈希；只存储会话令牌的 SHA-256；登录失败有频率限制。默认是 `HUB_AUTH=password`；如果设置了 `HUB_OWNER`（且未设置 `HUB_AUTH`），Hub 使用 `tailscale` 模式，信任 Tailscale Serve 添加的身份头。`HUB_AUTH=none` 仅用于本地开发。

## 连接你的智能体

在 Hub 中打开**连接**页面。所有人都可查看，只有所有者能修改。

| 类型 | 方法 | 凭据存放位置 |
|---|---|---|
| **Claude Code** | 在主机上安装 `claude` 并登录。额外账号：运行 `claude setup-token`，然后在连接页面添加令牌，或上传 `.credentials.json`（或 `node tools/agent-account.mjs import <文件>`）。 | CLI 自己的配置（`~/.claude`）；额外账号在 `~/.config/mynas-hub/claude-accounts/<名称>/` |
| **Codex** | 在主机上安装 `codex` 并运行 `codex login`。额外账号：在连接页面上传 `codex login` 生成的 `auth.json`；每个账号使用自己的 `CODEX_HOME` 运行。 | `~/.codex`；额外账号在 `~/.config/mynas-hub/codex-accounts/<名称>/` |
| **Antigravity** | 安装 `agy` 并在桌面会话中登录。只有当它的 `PreToolUse` 守卫钩子拒绝了对 `private/` 的测试读取时，Hub 才会运行它。 | 桌面密钥环 |
| **Anthropic API** | 在连接页添加 API 密钥。 | `~/.config/mynas-hub/secrets.json`（权限 600） |
| **OpenAI 兼容** | 添加 base URL、密钥和模型：OpenAI、OpenRouter、Ollama（`http://127.0.0.1:11434/v1`）、LM Studio、vLLM…… | 同一文件 |

**智能体的安全模型。** API 密钥只留在服务器上，从不发送到浏览器。命令行智能体以你的用户身份运行，工具列表受限（Claude Code 的 `--allowedTools`/`--disallowedTools`、Antigravity 的守卫钩子、Codex 的工作区规则）：禁止 `curl`/`wget`/`rm`/`sudo`/`git push`，禁止访问 `private/` 或 `.share/`，`research/` 只读，下载只能通过会屏蔽内网地址的 `tools/fetch-file.mjs`。API 模型使用只有五个文件工具、**没有 shell** 的内置智能体。两类智能体的每次运行都有快照，可随时撤销。这些是护栏，不是沙箱，详见 [`docs/security.md`](docs/security.md)。

## 配置

所有配置都通过环境变量完成。

<details>
<summary><b>环境变量</b></summary>

| 变量 | 使用方 | 含义 | 默认值 |
|---|---|---|---|
| `HUB_ROOT` | hub、share、ingest、`mynas` | 工作区目录 | `apps/` 的上级目录 |
| `HOST`、`PORT` | hub、share、ingest | 监听地址和端口 | `127.0.0.1`；`8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`、`tailscale` 或 `none`（仅开发） | 设置了 `HUB_OWNER` 时为 `tailscale`，否则 `password` |
| `HUB_OWNER` | hub | 允许进入的 Tailscale 登录名（`HUB_AUTH=tailscale`） | 空 |
| `HUB_OWNER_NAME` | hub | 问候语和 `memory/MEMORY.md` 标题中的名字 | 空 |
| `HUB_USERS`、`HUB_SESSIONS` | hub、`tools/hub-user.mjs` | 用户（scrypt 哈希）和会话（令牌的 SHA-256） | `~/.config/mynas-hub/users.json`、`sessions.json` |
| `HUB_SECRETS` | hub | 提供方的 API 密钥（权限 600） | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | 额外允许的 `Host` 头，逗号分隔 | 空 |
| `SHARE_BASE_URL` | hub | 分享服务的公开地址 | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | 检查 `research/` 的间隔（毫秒） | `60000` |
| `CLAUDE_CONFIG_DIR` | hub、`mynas` | 主 Claude Code 配置目录（配额账本） | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub、`mynas`、`tools/claude-account.mjs` | 额外的 Claude 账号 | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub、`mynas` | Codex 主目录（配额账本） | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub、`tools/agent-account.mjs` | 额外的 Codex 账号（每个一个 `CODEX_HOME`） | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`、`HUB_MODE_FILE` | hub | 把模式锁定为 `user` 或 `dev`；否则所有者在设置中的选择保存在该文件 | 未设置（`user`）；`~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | 每个用户的外观设置和背景图片 | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | 已批准记忆的登记表 | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub、`mynas` | 已批准插件的登记表（文件哈希） | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | 插件市场（逗号分隔的 URL，`off` 关闭）。界面显示发布者和市场的代码审核政策 | Wishbench 的 `registry/plugins.json` |
| `PLUGIN_SOURCES` | hub | 从市场下载的插件来源（仓库、提交） | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | 智能体运行的快照仓库 | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub、`mynas` | SSH GPU 主机列表 | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | ingest 账号（scrypt 哈希） | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`、MCP | 写入 `activity.log` 的名字 | `agent`（经 MCP 时为 `mcp`） |
| `MYNAS_URL`、`MYNAS_NETRC` | `tools/research/*.sh` | 流水线推送用的 ingest 地址和 netrc | 必填、`~/.mynas-netrc` |
| `E2E_TMP`、`E2E_OUT`、`E2E_KEEP` | e2e 测试 | 临时目录、截图目录、保留临时数据 | 系统临时目录 |

</details>

<a id="security-model"></a>

## 安全模型

**受保护的：** Hub 监听 `127.0.0.1` 并要求登录（密码或 Tailscale 身份）；`Host` 校验防御 DNS 重绑定；所有写请求都需要 `x-hub: 1` 头（防 CSRF）；界面使用严格 CSP（`script-src 'self'`），预览使用沙箱 CSP；`private/` 和 `.share/` 从不对外提供，也不交给智能体；批准记录、快照、用户、会话和 API 密钥都在工作区之外的 `~/.config/mynas-hub/`；插件运行在 Node 权限模型和沙箱 iframe 中；分享链接是所有者操作。

**模式。** **USER**（默认）就是本 README 所描述的：智能体不能改动 `apps/` 里的代码，也不能运行 `git` 或 `node`。**DEV** 面向开发 Wishbench 本身的人：所有者在**设置 → Hub 模式**中开启（需确认），之后 Claude Code 可以编辑 `apps/` 并运行 `node`/`npm test`；Antigravity 可以写入 `apps/`。智能体永远不会提交或推送，也无法访问公开仓库：Hub 会从它们的环境中移除 git/GitHub 凭据，阻止 `git commit`/`push` 和 `gh`，`tools/git-hooks/` 中的 git hook 也会拒绝来自 Hub 智能体的提交和推送。由你审阅更改后自己提交。`private/`、`.share/` 和 `site/` 仍被阻止。开启期间，应用名旁会显示 **DEV** 标记。`HUB_MODE=user|dev` 可锁定模式（适合共享服务器）。运行 `node`/`npm` 等于运行任意代码，所以只在你掌控的机器上使用 DEV。

**不受保护的：** 命令行智能体以你的操作系统用户身份运行，工具列表和规则只能降低风险，无法困住已被攻破或遭提示注入的智能体。Node 22 无法限制插件的网络访问。代码尚未经过独立的安全审计。

**一段话的威胁模型：** Wishbench 假设有一位可信的所有者在其掌控的机器上，几位可信的成员，一个只能访问分享服务（以及可选的 ingest）的不可信互联网，以及有用但会出错、可能读到恶意内容（网页、PDF、流水线数据）的智能体。目标是：智能体的错误始终可见且可撤销，陌生人无法进入你的工作区。细节及漏洞报告方式：[`docs/security.md`](docs/security.md)。

## 对比

Wishbench 所处位置的粗略示意。基于截至 2026 年 12 月的公开文档；其他项目更新很快，欢迎指正。

| | Wishbench | Obsidian + 插件 | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| 数据为普通文件 | ✅ | ✅ | ❌ 数据库 | ❌ 数据库 | ❌ 数据库 + 向量库 | ⚠️ 文件 + SQLite |
| 自托管网页界面 | ✅ | ❌ 桌面应用 | ✅ | ✅ | ✅ | ❌ 桌面应用 |
| 驱动编程智能体命令行（Claude Code、Codex） | ✅ | ⚠️ 社区插件 | ❌ | ❌ | ❌ | ❌ |
| API 与本地模型（Ollama 等） | ✅ | ⚠️ 社区插件 | ✅ | ✅ | ✅ | ⚠️ 插件 |
| AI 修改的 diff + 按文件撤销 | ✅ | ⚠️ 文件恢复快照 | ❌ | ❌ | ❌ | ❌ |
| 多用户 | ⚠️ 所有者 + 成员 | ⚠️ 付费 Sync | ✅ | ✅ | ✅ | ⚠️ 群组文库 |
| 文献库 / PDF 阅读 | ⚠️ 基础 | ⚠️ 插件 | ❌ | ❌ | ⚠️ 文档对话 | ✅ 出色 |
| 文档 RAG | ❌ 智能体直接搜文件 | ⚠️ 插件 | ✅ | ✅ | ✅ | ❌ |
| 成熟度 | 早期、小型 | 成熟 | 成熟 | 成熟 | 成熟 | 非常成熟 |

管理引文选 Zotero；要精致的多用户模型与文档聊天选 Open WebUI / LibreChat / AnythingLLM；要一流的笔记编辑器选 Obsidian。如果你希望编程智能体和 API 模型直接在你自己的文件上工作，并且可审阅、可撤销，就选 Wishbench。

<a id="roadmap"></a>

## 路线图

- [x] 文献库、笔记、带历史的文件编辑器
- [x] 与命令行智能体聊天，在智能体和账号之间移交
- [x] 带快照、diff 和按文件撤销的智能体任务看板
- [x] 共享记忆，以及带审批和沙箱的插件
- [x] GPU 页面、配额账本、研究流水线看板
- [x] Docker Compose、示例工作区、英文 README
- [x] 带角色的密码登录、连接页、内置 API 智能体
- [x] **界面支持 6 种语言**（英语、越南语、中文、日语、韩语、西班牙语）
- [x] **许可证：Apache-2.0**
- [ ] 在 Docker 镜像中使用智能体命令行
- [ ] 经过测试的 macOS 和 Windows（WSL2）安装指南
- [ ] 由流水线写入的实验回执（代码、数据、参数、机器）
- [ ] 从手机采集（PWA 分享目标）、按需 OCR、重复检测
- [ ] 无需完整 Hub 即可使用的 Agent SDK 包（先放在 monorepo 中，之后再拆分）
- [ ] Computer-use 适配器（Playwright、Chrome DevTools）
- [ ] 真实工作流的演示视频
- [ ] 签名发布版本和更新日志

## 常见问题

<details>
<summary><b>需要花多少钱？</b></summary>

Wishbench 本身免费。你只为所连接的智能体付费：命令行用 Claude 或 ChatGPT 订阅，或按 token 计费的 API。通过 Ollama 或 LM Studio 的本地模型只消耗电费。配额账本可帮你查看订阅用量。
</details>

<details>
<summary><b>该用哪个智能体？</b></summary>

哪个都行，它们共享同样的文件和规则。命令行智能体（Claude Code、Codex）最擅长多步骤工作。内置 API 智能体更简单且没有 shell，因此搭配便宜模型或本地模型时更安全。
</details>

<details>
<summary><b>能用本地模型完全离线运行吗？</b></summary>

Hub 和内置 API 智能体可以：把一个 OpenAI 兼容提供方指向 Ollama（`http://127.0.0.1:11434/v1`）、LM Studio 或 vLLM 即可。从 arXiv 添加论文和 Radar 插件需要联网。小型本地模型对工作区规则的遵循较差，请审阅它们的 diff。
</details>

<details>
<summary><b>我的数据会去哪里？</b></summary>

文件留在你的机器上。只有当你（或你启动的智能体）发送时，文本才会到达模型提供方：命令行智能体会把它读到的内容发给其厂商，API 提供方会收到内置智能体读取的文件。使用本地模型时，什么都不会离开机器。`private/` 从不交给智能体。
</details>

<details>
<summary><b>需要 GPU 吗？</b></summary>

不需要。Hub 是一个小型 Node.js 应用。GPU 页面是可选的，只显示你已有的 GPU（本地或通过 SSH）。只有想自己运行本地模型时才需要 GPU。
</details>

<details>
<summary><b>支持 Windows 或 macOS 吗？</b></summary>

项目在 Linux 上开发。CI 在 Ubuntu、Windows 和 macOS 上运行冒烟测试（启动服务、文件、带附件的聊天、通过 npm `.cmd` shim 调用智能体 CLI、路径检查）和安装脚本。Windows 上用 `install.ps1` 安装（Node.js 或 Docker Desktop），WSL2 也可以。Windows 上的差异：GPU 页面只通过 SSH 监控机器，没有 systemd（安装脚本改用启动文件夹）。欢迎反馈和修复，参见[如何帮助测试](docs/help-test.md)（英文）。
</details>

<details>
<summary><b>如何备份？</b></summary>

备份两个文件夹：工作区（任何工具均可：`restic`、`borg`、`rsync` 或 git 仓库），以及 `~/.config/mynas-hub`（批准记录、快照、用户、API 密钥，请当作机密对待）。
</details>

<details>
<summary><b>为什么用普通文件而不是数据库？</b></summary>

这样每个工具和每个智能体都能直接处理你的数据，无需适配层；你随时可以离开；diff 和撤销也只是文件操作。代价是 Hub 需要扫描文件夹而不是执行查询，对个人或小团队的工作区来说足够快。
</details>

<details>
<summary><b>我不做研究，它有用吗？</b></summary>

文献库和流水线看板偏研究方向，但核心部分（文件 + 智能体 + 审阅/撤销 + 记忆 + 插件）适用于任何笔记、文档或写作。用不到的部分保持空白即可。
</details>

<details>
<summary><b>界面支持哪些语言？</b></summary>

English、Tiếng Việt、简体中文、日本語、한국어 和 Español。首次访问时 Hub 跟随浏览器语言；可在登录页或 **设置 → 外观** 中更改（按账号保存）。智能体仍然用你提问的语言回答。缺少某种语言或发现翻译别扭？请看 [CONTRIBUTING.md](CONTRIBUTING.md#translations)。
</details>

## 参与贡献

欢迎提交 issue 和 pull request，包括由 AI 编写的，只要你亲自审阅并测试过。提交前请运行端到端测试；用 [`docs/screenshots/capture.mjs`](docs/screenshots/README.md) 重新生成截图。详情见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 致谢

基于 [Express](https://expressjs.com/)、[Multer](https://github.com/expressjs/multer)、[yaml](https://eemeli.org/yaml/)、[Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) 和 [Playwright](https://playwright.dev/) 构建。可与 [Claude Code](https://www.anthropic.com/claude-code)、[Codex](https://github.com/openai/codex)、Antigravity、[Ollama](https://ollama.com/) 和 [Tailscale](https://tailscale.com/) 配合使用。在人类主导和审阅下借助 AI 编程智能体开发。徽章来自 [shields.io](https://shields.io/)。

## Star 历史

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="Star 历史图" width="600">
</a>

<a id="license"></a>

## 许可证

Wishbench 采用 [Apache License 2.0](LICENSE)。你可以使用、修改和再分发它，包括用于商业或闭源产品，只需保留许可证和版权声明（[`NOTICE`](NOTICE)）并标明修改过的文件。该许可证还授予贡献者的专利权。本软件**按原样**提供，不作任何担保（见[免责声明](#disclaimer)）。
