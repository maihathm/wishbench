<div align="center">

<img src="docs/assets/logo.svg" width="88" height="88" alt="Logo Wishbench">

# Wishbench

**Chỉ cần ý tưởng và quota, agent dựng workspace theo ý bạn.**<br>
**Dùng agent của bạn, giữ dữ liệu của bạn, xem lại mọi thay đổi.**<br>
Wishbench là workspace web tự host cho Claude Code, Codex, Antigravity và mọi LLM API (Anthropic, tương thích OpenAI, Ollama). Ghi chú, paper và bản nháp của bạn là file Markdown thường nằm trên máy của bạn; agent đọc và sửa chúng, còn bạn xem lại và hoàn tác được mọi thay đổi agent tạo ra. Bạn có thể dùng nó làm sổ nghiên cứu và thư viện paper, chỗ làm việc chung cho các coding agent, hoặc nơi viết nháp. Chỉ cần một tiến trình Node.js, không cần build, không cần tài khoản cloud.

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![CI](https://github.com/maihathm/wishbench/actions/workflows/ci.yml/badge.svg)](https://github.com/maihathm/wishbench/actions/workflows/ci.yml)
[![Node 22](https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-compose-2496ED?logo=docker&logoColor=white)](docker/README.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](CONTRIBUTING.md)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](#disclaimer)
[![Security audit: pending](https://img.shields.io/badge/security%20audit-pending-lightgrey)](docs/security.md)
[![GitHub stars](https://img.shields.io/github/stars/maihathm/wishbench?style=social)](https://github.com/maihathm/wishbench/stargazers)

[English](README.md) | **Tiếng Việt** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

</div>

<a id="disclaimer"></a>

> [!WARNING]
> **Phần mềm thử nghiệm.** Wishbench được phát triển với sự hỗ trợ của AI, do con người định hướng và xem lại. **Chưa có kiểm định bảo mật độc lập nào.**
> Giới hạn công cụ của agent và guard hook không phải sandbox thật: CLI agent chạy với quyền của user hệ điều hành của bạn. Wishbench xử lý file nhạy cảm (`.credentials.json` của Claude, `auth.json` của Codex, API key, máy GPU qua SSH), nên hãy chạy nó trên máy do bạn kiểm soát và đọc [SECURITY](docs/security.md) trước.
> Phần mềm được cung cấp **NGUYÊN TRẠNG (AS IS)**, không bảo hành dưới bất kỳ hình thức nào, không chịu trách nhiệm pháp lý và không cam kết hỗ trợ.
> Bạn tự chịu trách nhiệm về dữ liệu của mình, chi phí API và hành động của các agent bạn kết nối.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/overview-dark.webp">
    <img src="docs/screenshots/vi/overview-light.webp" alt="Tổng quan Wishbench với yêu cầu đang soạn cho agent, câu hỏi nghiên cứu và các mục chờ duyệt" width="900">
  </picture>
  <br><sub>Trang Tổng quan với dữ liệu demo. Giao diện có English, Tiếng Việt, 简体中文, 日本語, 한국어 và Español.</sub>
</p>

## Ba luồng việc chính

**Nghiên cứu.** Agent đọc paper và ghi chú của bạn, thêm mục ghi chú có ngày vào `notes.md` và lưu kết quả thành file thường trong workspace. Pipeline trên server khác đẩy trạng thái, idea và tài liệu vào `research/<tên>/`; Hub hiển thị thành dashboard, còn `mynas context` / `mynas rejected` đưa cho agent bản tóm tắt pipeline, kể cả các idea đã thất bại, trước khi agent đề xuất hướng mới.

**Workspace chung cho agent.** Claude Code, Codex, Antigravity và model API làm việc trong cùng một workspace, theo cùng luật. Một cuộc chat có thể bàn giao cho agent hoặc tài khoản khác, ví dụ khi tài khoản đang dùng hết quota. Mỗi lượt chạy đều được chụp lại; bạn xem diff rồi hoàn tác một file hoặc cả lượt.

**Tài nguyên tính toán từ xa.** Trang GPU liệt kê GPU trên máy này và trên các máy SSH: mức dùng, VRAM trống, job đang chạy (user, PID, thời gian chạy), chỉ đọc. Pipeline huấn luyện đẩy kết quả về workspace qua HTTPS (ingest) hoặc rsync, và lấy câu trả lời của bạn cho các câu hỏi của nó theo cùng đường đó.

## Vì sao chọn Wishbench?

- **File là cơ sở dữ liệu.** Ghi chú, paper, memory, kết quả đều là Markdown, YAML, JSON, PDF trong một thư mục. `git`, `rsync`, `grep` và trình soạn thảo của bạn vẫn dùng được. Không cần máy chủ CSDL.
- **Dùng agent nào cũng được.** Claude Code, Codex, Antigravity CLI, hoặc bất kỳ model qua API (Anthropic, OpenAI, OpenRouter, Ollama, LM Studio, vLLM…) đều làm việc trên cùng file, cùng luật (`CLAUDE.md` / `AGENTS.md`). Đổi agent không mất gì.
- **Xem lại rồi mới giữ.** Mỗi lần agent chạy đều được chụp trước/sau. Bạn xem diff từng file và hoàn tác một file hoặc cả lần chạy.
- **Agent đề xuất, bạn duyệt.** Những thứ lâu dài (memory, plugin) nằm trong thư mục `_proposed/`; bạn duyệt trên web. Sổ duyệt nằm ngoài thư mục làm việc, agent không ghi được.
- **Chạy trên máy của bạn.** Một tiến trình Node.js, không bước build, không cần tài khoản cloud. Truy cập qua Tailscale hoặc reverse proxy của bạn.

## Dành cho ai?

| Bạn là… | Bạn có… |
|---|---|
| **Sinh viên, nhà nghiên cứu** | Thư viện paper (mỗi paper một thư mục, ghi chú theo trang, ảnh chụp vở, PDF), bảng theo dõi pipeline thí nghiệm ở máy khác, và agent đọc ghi chú của bạn trước khi trả lời. |
| **Lập trình viên** | Bảng việc agent có diff trước/sau và hoàn tác từng file, CLI `mynas`, MCP server một tool, plugin chạy sandbox, mã không cần build. |
| **Người viết, blogger** | Nháp trong `blog/_drafts/` và ghi chú Markdown thuần, agent giúp viết và sửa nhưng không bao giờ tự đăng gì. Tùy chọn: bản tin AI hằng ngày (10 paper, repo và tin, tóm tắt song ngữ Việt–Anh) được Hub kiểm tra rồi đăng lên trang GitHub Pages của bạn. |
| **Người chơi homelab, tự host** | Docker Compose, unit systemd, công thức Tailscale Serve/Funnel, trang GPU cho máy cục bộ và máy SSH, sổ quota cho các gói agent. |
| **Nhóm nhỏ** | Đăng nhập bằng mật khẩu với vai trò chủ (owner) và thành viên (member), một không gian chung, link chia sẻ có token, mật khẩu, hạn dùng cho người ngoài. |

## Tính năng

<table>
<tr>
<td width="50%" valign="top">

**Thư viện paper và ghi chú**<br>
Mỗi paper một thư mục (`meta.yaml`, `notes.md`, `paper.pdf`, `photos/`). Lọc theo trạng thái, tag, chữ; ghi chú theo trang; tiến độ đọc; gắn sao.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/library-dark.webp"><img src="docs/screenshots/vi/library-light.webp" alt="Thư viện hiển thị bản xem trước của trích dẫn BibTeX sắp nhập"></picture>
</td>
<td width="50%" valign="top">

**Chat với mọi agent**<br>
Agent CLI và model API trong cùng một khung chat. Phiên được nối tiếp, vẫn chạy khi trình duyệt mất kết nối, và có thể **bàn giao** sang agent hay tài khoản khác khi hết quota.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/chat-dark.webp"><img src="docs/screenshots/vi/chat-light.webp" alt="Cuộc chat đã so sánh S4 với Mamba, kèm số token và chi phí ước tính"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Bảng việc agent có diff và hoàn tác**<br>
Mỗi lần chạy được chụp vào một kho git ẩn ngoài thư mục làm việc. Xem diff, hoàn tác một file hoặc cả lần chạy; hoàn tác từ chối ghi đè chỗ bạn sửa sau đó.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/task-diff-dark.webp"><img src="docs/screenshots/vi/task-diff-light.webp" alt="Thay đổi của tác vụ bổ sung phép so sánh ở độ dài 4K vào kế hoạch đọc"></picture>
</td>
<td valign="top">

**Bảng pipeline nghiên cứu**<br>
Pipeline ở máy khác (ví dụ máy GPU) đẩy `status.json`, `papers.json` và tài liệu sang; Hub hiện lane, idea, biểu đồ và câu hỏi để bạn trả lời. Xem [RESEARCH-SYNC](research-hub/RESEARCH-SYNC.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/research-dark.webp"><img src="docs/screenshots/vi/research-light.webp" alt="Bảng nghiên cứu"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Tệp, trình soạn thảo và lịch sử**<br>
Duyệt, tải lên, đổi tên, sửa Markdown có xem trước. Giữ bản cũ, phát hiện khi hai nơi cùng ghi một file, không xoá gì cả: file bỏ đi nằm trong `.trash/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/files-dark.webp"><img src="docs/screenshots/vi/files-light.webp" alt="Trình soạn thảo hiển thị kế hoạch đọc bằng Markdown bên cạnh bản xem trước"></picture>
</td>
<td valign="top">

**Memory dùng chung**<br>
`memory/MEMORY.md` là mục lục đã duyệt mà mọi agent đọc đầu phiên. Agent chỉ đề xuất vào `memory/_proposed/`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/memory-dark.webp"><img src="docs/screenshots/vi/memory-light.webp" alt="Memory"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Trang GPU và sổ quota**<br>
GPU cục bộ và máy SSH: GPU rảnh, VRAM, job đang chạy (chỉ đọc, lệnh cố định). Quota agent hiển thị theo phần còn lại: token theo khung 5 giờ của Claude Code (và % còn lại qua status line), % còn lại của khung 5 giờ và tuần của Codex, Antigravity qua `agy usage`.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/gpu-dark.webp"><img src="docs/screenshots/vi/gpu-light.webp" alt="Trang GPU"></picture>
</td>
<td valign="top">

**Plugin có duyệt và sandbox**<br>
Agent viết plugin vào `plugins/_proposed/`; bạn đọc mã, quyền rồi duyệt. Mã server chạy trong tiến trình con Node `--permission`, giao diện trong iframe sandbox. [Hướng dẫn](docs/PLUGINS.md).

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/plugins-dark.webp"><img src="docs/screenshots/vi/plugins-light.webp" alt="Màn hình duyệt tiện ích danh sách đọc với quyền yêu cầu, các tệp mã nguồn và mã băm SHA-256"></picture>
</td>
</tr>
<tr>
<td valign="top">

**Kết nối mọi agent hoặc API**<br>
Xem CLI nào đã cài và đăng nhập, thêm tài khoản Claude và Codex phụ (`claude setup-token`, hoặc thả nhiều file thông tin đăng nhập cùng lúc), thêm nhà cung cấp API (Anthropic, mọi endpoint tương thích OpenAI). Chọn model cho từng chat. Khoá nằm trên server.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/connections-dark.webp"><img src="docs/screenshots/vi/connections-light.webp" alt="Trang kết nối hiển thị số token và chi phí ước tính của hai lượt chạy đã hoàn tất"></picture>
</td>
<td valign="top">

**Đăng nhập & vai trò**<br>
Đăng nhập bằng mật khẩu, tài khoản chủ đầu tiên cần mã thiết lập dùng một lần, vai trò chủ/thành viên, chặn dò mật khẩu. Hoặc dùng danh tính Tailscale.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/login-dark.webp"><img src="docs/screenshots/vi/login-light.webp" alt="Login"></picture>
</td>
</tr>
</table>

<details>
<summary><b>Thêm tính năng</b></summary>

- **Trang Kết nối**: CLI agent nào đã cài, phiên bản, đã đăng nhập chưa; thêm tài khoản Claude phụ (`claude setup-token` hoặc `.credentials.json`) và tài khoản Codex (`auth.json`, mỗi tài khoản một `CODEX_HOME`), nhập hàng loạt, có hướng dẫn từng bước; thêm nhà cung cấp API (Anthropic, mọi endpoint tương thích OpenAI). Khoá nằm trên server.
- **Chọn model**: chọn model (và mức effort nếu CLI hỗ trợ) cho từng chat, từng việc và từng lần bàn giao; hiện dưới mỗi câu trả lời và trên thẻ việc.
- **Giao diện**: theo từng người dùng: sáng/tối, màu nhấn, mật độ và ảnh nền (gradient có sẵn hoặc ảnh của bạn, có lớp phủ và làm mờ để chữ vẫn dễ đọc).
- **Agent API tích hợp**: với model API, Hub tự chạy vòng lặp agent với năm công cụ (`list_dir`, `read_file`, `search`, `write_file`, `append_log`). Chỉ ghi được vào `notes/`, `blog/`, `cv/`, `inbox/`, `shares/`, `views/` và `papers/<slug>/` (ghi chú paper chỉ được thêm vào cuối). Không shell, không mạng. Có chụp trước/sau, hoàn tác và xem lại như agent CLI.
- **Đăng nhập**: mật khẩu với vai trò chủ/thành viên và mã thiết lập dùng một lần, hoặc danh tính Tailscale. Xem [Bảo mật](#security-model).
- **Share service**: phần duy nhất ra internet. Link có token tới artifact trong `shares/` hoặc file trong thư mục làm việc, có mật khẩu, hạn dùng, giới hạn lượt xem, thu hồi, link cho sửa có lịch sử phiên bản và diff.
- **Ingest service**: endpoint HTTPS (Basic auth, mật khẩu băm scrypt) cho máy pipeline ghi một số file cố định vào `research/<tên>/` và lấy góp ý của bạn.
- **CLI `mynas` và MCP một tool**: tìm không dấu, paper, ghi chú, bối cảnh pipeline, idea đã loại, đề xuất memory, plugin, quota, GPU. MCP server chỉ có một tool gọi CLI, cho agent không có shell. Công cụ dòng lệnh tên là `mynas` (tên cũ từ trước); `wishbench` là bí danh của cùng lệnh đó.
- **Bảng lệnh** (Ctrl+K), nhật ký hoạt động, hộp "Cần xử lý", giao diện điện thoại.

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/palette-dark.webp"><img src="docs/screenshots/vi/palette-light.webp" alt="Bảng lệnh" width="49%"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vi/shares-dark.webp"><img src="docs/screenshots/vi/shares-light.webp" alt="Link chia sẻ" width="49%"></picture>
</p>
<p align="center">
<img src="docs/screenshots/vi/phone-overview.webp" alt="Trang tổng quan trên điện thoại với ô nhập yêu cầu cho agent và các mục chờ duyệt" width="200">&nbsp;&nbsp;
<img src="docs/screenshots/vi/phone-paper.webp" alt="Trang bài báo Mamba trên điện thoại ở chế độ tối, với tiến độ đọc 14/36 trang và ghi chú về độ trễ của phép quét" width="200">
</p>

</details>

## Cách hoạt động

```mermaid
flowchart LR
  U["Trình duyệt / điện thoại"] -->|"HTTPS qua Tailscale Serve<br/>hoặc reverse proxy"| H["Wishbench<br/>(Node.js, :8787)"]
  H <-->|đọc / ghi| W[("Thư mục làm việc<br/>Markdown · YAML · JSON · PDF")]
  H -->|khởi chạy| C["Agent CLI<br/>Claude Code · Codex · Antigravity"]
  H -->|HTTPS| A["Model API<br/>Anthropic · tương thích OpenAI · Ollama"]
  C <-->|cùng file, cùng luật| W
  H -->|trước / sau| S[("Kho chụp<br/>~/.config/mynas-hub/shadow.git")]
  H -->|tạo link| SH["Share service (:8788)"]
  SH -->|chỉ đọc| W
  V["Người xem"] -->|link có token| SH
  P["Pipeline (tuỳ chọn)<br/>(máy GPU)"] -->|"ingest (:8789) hoặc rsync"| W
  M["CLI mynas / MCP"] <--> W
```

Hub không chiếm giữ dữ liệu của bạn: nó chỉ đọc và ghi đúng các file mà bạn và agent cũng sửa. Luật của thư mục làm việc nằm ở [`examples/workspace/CLAUDE.md`](examples/workspace/CLAUDE.md); chép về rồi sửa cho hợp. Chi tiết kiến trúc: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Chạy nhanh

> [!IMPORTANT]
> **Dành riêng một máy cho Wishbench.** Agent chạy lệnh dưới user chạy Wishbench. Hãy cài trên máy chỉ dùng cho việc này: PC dư, máy ảo, VPS, hoặc container Docker bên dưới. Đừng cài trên laptop có SSH key, trình quản lý mật khẩu hay ví tiền mã hoá của bạn.
> Trên VPS, giữ Hub ở `127.0.0.1` và truy cập qua Tailscale hoặc reverse proxy HTTPS có đăng nhập mật khẩu. Không bao giờ mở cổng 8787 ra internet.

**Một dòng lệnh** (Linux; có Docker thì chạy bằng Docker, không thì dùng Node.js 22 với dịch vụ systemd của người dùng; chạy lại để cập nhật):

```bash
curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash
```

**Windows** (PowerShell; cần `git` và Node.js 22, hoặc Docker Desktop):

```powershell
irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex
```

Thêm `-Docker` để chạy bằng Docker; mặc định chạy Hub và dịch vụ chia sẻ bằng Node ẩn, tự bật khi đăng nhập (file `Wishbench.cmd` trong thư mục Startup; `-NoAutostart` để bỏ). Tùy chọn khác: `-Dir`, `-Port`, `-NoStart` (tải [`install.ps1`](install.ps1) về rồi chạy `./install.ps1 -Docker`).

Lệnh này tạo thư mục làm việc `~/wishbench`, đặt mã ở `~/wishbench/apps`, chạy Hub ở `http://127.0.0.1:8787` và in mã thiết lập dùng một lần cho lần đăng nhập đầu. Tùy chọn đặt sau `bash -s --`: `--docker`, `--native`, `--dir DIR`, `--port N`, `--no-start`. Script không dùng sudo và không mở cổng ra ngoài 127.0.0.1; muốn đọc trước thì tải [`install.sh`](install.sh) rồi chạy `bash install.sh`. Các bước tương đương nếu làm tay:

**Docker (khuyên dùng).** Cách cô lập nhất: agent chỉ thấy thư mục làm việc được mount và thư mục home riêng của container. Image có sẵn Claude Code và Codex. Đăng nhập bằng `docker compose exec -it research-hub claude` / `codex login --device-auth`, hoặc trên trang **Kết nối** (token `claude setup-token`, file `auth.json` của Codex). Chi tiết, GPU và giới hạn: [docker/README.md](docker/README.md).

```bash
git clone https://github.com/maihathm/wishbench
cd wishbench
cp -r examples/workspace ~/wishbench
mkdir -p ~/wishbench/apps ~/.config/mynas-hub ~/.config/mynas-ingest ~/.config/mynas-docker/claude ~/.config/mynas-docker/codex
MYNAS_WORKSPACE=~/wishbench docker compose -f docker/compose.yaml up -d --build   # http://127.0.0.1:8787
docker compose -f docker/compose.yaml logs research-hub | grep -A1 "setup code"  # mã dùng một lần cho lần đăng nhập đầu
```

**Cài tay** (cho Antigravity, GPU cục bộ khi không có NVIDIA Container Toolkit, hoặc khi phát triển chính Wishbench; Linux, Node.js 22, `git`):

```bash
cp -r examples/workspace ~/wishbench
git clone https://github.com/maihathm/wishbench ~/wishbench/apps      # mã cần nằm ở <thư mục làm việc>/apps
cd ~/wishbench/apps/research-hub && npm ci --omit=dev
HUB_ROOT=~/wishbench node server.js                                # http://127.0.0.1:8787
```

Tuỳ chọn: `pdftotext` (poppler-utils), `nvidia-smi`, Tailscale, và các agent CLI bạn muốn (`claude`, `codex`, `agy`), đã cài và đăng nhập trên máy.

<details>
<summary><b>Unit systemd, Tailscale, share service, CLI trên PATH</b></summary>

```bash
HUB_ROOT=~/wishbench node ~/wishbench/apps/share-service/server.js     # :8788, link chia sẻ
HUB_ROOT=~/wishbench node ~/wishbench/apps/ingest/server.js            # :8789, chỉ khi dùng pipeline
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/mynas
ln -s ~/wishbench/apps/research-hub/bin/mynas.mjs ~/.local/bin/wishbench   # tùy chọn: bí danh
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

Tạo `share-service.service` và `mynas-ingest.service` tương tự, rồi:

```bash
systemctl --user daemon-reload && systemctl --user enable --now research-hub share-service mynas-ingest
loginctl enable-linger $USER
tailscale serve --bg 8787                                   # Hub: chỉ trong tailnet
tailscale funnel --bg --https=10000 http://127.0.0.1:8788   # link chia sẻ: công khai
```

Không bao giờ đưa chính Hub lên Funnel hay cổng công khai. Hướng dẫn từng bước (tiếng Anh): [`docs/getting-started.md`](docs/getting-started.md).

</details>

### Lần đầu: đăng nhập

1. Chạy Hub và mở nó. Khi chưa có tài khoản chủ, log của máy chủ in một **mã thiết lập dùng một lần** (8 ký tự).
2. Nhập mã, tên đăng nhập và mật khẩu (từ 8 ký tự). Tài khoản này là **chủ**. (Không có trình duyệt: `node apps/tools/hub-user.mjs add <tên> --owner`.)
3. Thêm người với vai trò **thành viên** trên Hub hoặc bằng `node apps/tools/hub-user.mjs add|passwd|remove|list`. Thành viên dùng được thư viện, chat, agent và tệp; chỉ chủ mới quản lý người dùng, kết nối và chế độ DEV, duyệt memory và plugin, tạo link chia sẻ.

Mật khẩu băm bằng scrypt; chỉ lưu SHA-256 của token phiên; đăng nhập sai bị giới hạn. Mặc định là `HUB_AUTH=password`; nếu đặt `HUB_OWNER` (và không đặt `HUB_AUTH`) thì Hub dùng chế độ `tailscale`, tin header danh tính từ Tailscale Serve. `HUB_AUTH=none` chỉ để phát triển trên máy riêng.

## Kết nối agent

Mở trang **Kết nối** trên Hub. Ai cũng xem được; chỉ chủ mới sửa được.

| Loại | Cách làm | Thông tin đăng nhập nằm ở |
|---|---|---|
| **Claude Code** | Cài `claude` và đăng nhập trên máy. Tài khoản phụ: `claude setup-token` rồi thêm token ở trang Kết nối, hoặc tải lên `.credentials.json` (hoặc `node tools/agent-account.mjs import <file>`). | Cấu hình riêng của CLI (`~/.claude`); tài khoản phụ ở `~/.config/mynas-hub/claude-accounts/<tên>/` |
| **Codex** | Cài `codex` và chạy `codex login` trên máy. Tài khoản phụ: tải lên file `auth.json` từ `codex login` ở trang Kết nối; mỗi tài khoản chạy với `CODEX_HOME` riêng. | `~/.codex`; tài khoản phụ ở `~/.config/mynas-hub/codex-accounts/<tên>/` |
| **Antigravity** | Cài `agy` và đăng nhập từ phiên desktop. Hub chỉ chạy nó nếu hook `PreToolUse` từ chối lệnh đọc thử `private/`. | Keyring của desktop |
| **Anthropic API** | Thêm API key ở trang Kết nối. | `~/.config/mynas-hub/secrets.json` (quyền 600) |
| **Tương thích OpenAI** | Thêm base URL, key và model: OpenAI, OpenRouter, Ollama (`http://127.0.0.1:11434/v1`), LM Studio, vLLM… | cùng file trên |

**Mô hình bảo mật cho agent.** Khoá API chỉ nằm trên máy chủ, không bao giờ gửi về trình duyệt. Agent CLI chạy dưới user của bạn với danh sách công cụ giới hạn (Claude Code `--allowedTools`/`--disallowedTools`, hook bảo vệ cho Antigravity, luật thư mục cho Codex): không `curl`/`wget`/`rm`/`sudo`/`git push`, không đụng `private/` hay `.share/`, `research/` chỉ đọc, tải file chỉ qua `tools/fetch-file.mjs` (chặn địa chỉ nội bộ). Model API dùng agent tích hợp với năm công cụ file và **không có shell**. Mọi lần chạy đều được chụp để hoàn tác. Đây là rào chắn, không phải sandbox: xem [`docs/security.md`](docs/security.md).

## Cấu hình

Mọi cấu hình qua biến môi trường.

<details>
<summary><b>Biến môi trường</b></summary>

| Biến | Dùng bởi | Ý nghĩa | Mặc định |
|---|---|---|---|
| `HUB_ROOT` | hub, share, ingest, `mynas` | Thư mục làm việc | thư mục cha của `apps/` |
| `HOST`, `PORT` | hub, share, ingest | Địa chỉ và cổng lắng nghe | `127.0.0.1`; `8787` / `8788` / `8789` |
| `HUB_AUTH` | hub | `password`, `tailscale` hoặc `none` (chỉ để phát triển) | `tailscale` nếu có `HUB_OWNER`, ngược lại `password` |
| `HUB_OWNER` | hub | Tài khoản Tailscale được vào (`HUB_AUTH=tailscale`) | trống |
| `HUB_OWNER_NAME` | hub | Tên trong lời chào và tiêu đề `memory/MEMORY.md` | trống |
| `HUB_USERS`, `HUB_SESSIONS` | hub, `tools/hub-user.mjs` | Người dùng (băm scrypt) và phiên (SHA-256 của token) | `~/.config/mynas-hub/users.json`, `sessions.json` |
| `HUB_SECRETS` | hub | Khoá API của nhà cung cấp (quyền 600) | `~/.config/mynas-hub/secrets.json` |
| `HUB_HOSTS` | hub | Thêm header `Host` được phép, cách nhau dấu phẩy | trống |
| `SHARE_BASE_URL` | hub | Địa chỉ công khai của share service | `http://127.0.0.1:8788` |
| `RESEARCH_WATCH_MS` | hub | Chu kỳ kiểm tra `research/` (ms) | `60000` |
| `CLAUDE_CONFIG_DIR` | hub, `mynas` | Thư mục cấu hình Claude Code chính (sổ quota) | `~/.claude` |
| `CLAUDE_ACCOUNTS_DIR` | hub, `mynas`, `tools/claude-account.mjs` | Tài khoản Claude phụ | `~/.config/mynas-hub/claude-accounts` |
| `CODEX_HOME` | hub, `mynas` | Thư mục Codex (sổ quota) | `~/.codex` |
| `CODEX_ACCOUNTS_DIR` | hub, `tools/agent-account.mjs` | Tài khoản Codex phụ (mỗi tài khoản một `CODEX_HOME`) | `~/.config/mynas-hub/codex-accounts` |
| `HUB_MODE`, `HUB_MODE_FILE` | hub | Khoá chế độ ở `user` hoặc `dev`; nếu không, lựa chọn của chủ trong Cài đặt được lưu vào file này | không đặt (`user`); `~/.config/mynas-hub/mode.json` |
| `HUB_PREFS_DIR` | hub | Tuỳ chọn giao diện và ảnh nền của từng người dùng | `~/.config/mynas-hub/prefs` |
| `MEMORY_REGISTRY` | hub | Sổ memory đã duyệt | `~/.config/mynas-hub/memory-approved.json` |
| `PLUGIN_REGISTRY` | hub, `mynas` | Sổ plugin đã duyệt (mã băm file) | `~/.config/mynas-hub/plugins-approved.json` |
| `HUB_PLUGIN_MARKETS` | hub | Chợ plugin (URL cách nhau bằng dấu phẩy, `off` để tắt). Hub hiển thị nhà phát hành và chính sách thẩm định mã của chợ | `registry/plugins.json` của Wishbench |
| `PLUGIN_SOURCES` | hub | Nguồn gốc plugin tải từ chợ (repo, commit) | `~/.config/mynas-hub/plugin-sources.json` |
| `SHADOW_GIT` | hub | Kho chụp các lần agent chạy | `~/.config/mynas-hub/shadow.git` |
| `GPU_HOSTS` | hub, `mynas` | Danh sách máy GPU qua SSH | `~/.config/mynas-hub/gpu-hosts.json` |
| `INGEST_USERS` | ingest | Tài khoản ingest (băm scrypt) | `~/.config/mynas-ingest/users.json` |
| `MYNAS_AGENT` | `mynas`, MCP | Tên ghi vào `activity.log` | `agent` (`mcp` qua MCP) |
| `MYNAS_URL`, `MYNAS_NETRC` | `tools/research/*.sh` | URL ingest và netrc cho pipeline đẩy sang | bắt buộc, `~/.mynas-netrc` |
| `E2E_TMP`, `E2E_OUT`, `E2E_KEEP` | test e2e | Thư mục tạm, thư mục ảnh, giữ dữ liệu tạm | thư mục tạm của hệ điều hành |

</details>

<a id="security-model"></a>

## Mô hình bảo mật

**Được bảo vệ:** Hub lắng nghe `127.0.0.1` và đòi đăng nhập (mật khẩu hoặc danh tính Tailscale); kiểm tra `Host` chặn DNS rebinding; mọi request ghi cần header `x-hub: 1` (chống CSRF); CSP chặt (`script-src 'self'`) cho giao diện và CSP sandbox cho bản xem trước; `private/` và `.share/` không bao giờ được phục vụ hay đưa cho agent; sổ duyệt, kho chụp, người dùng, phiên và khoá API nằm ở `~/.config/mynas-hub/`, ngoài thư mục làm việc; plugin chạy dưới Node permission model và iframe sandbox; link chia sẻ là việc của chủ.

**Chế độ.** **USER** (mặc định) là những gì README này mô tả: agent không đụng được mã trong `apps/`, không chạy được `git` hay `node`. **DEV** dành cho người phát triển chính Wishbench: chủ bật trong **Cài đặt → Chế độ Hub** (có hộp xác nhận), khi đó Claude Code được sửa `apps/` và chạy `node`/`npm test`; Antigravity được ghi vào `apps/`. Agent không bao giờ commit hay push và không truy cập được repo public: Hub gỡ thông tin đăng nhập git/GitHub khỏi môi trường của agent, chặn `git commit`/`push` và `gh`, và git hook trong `tools/git-hooks/` từ chối commit/push từ agent của Hub. Bạn review thay đổi rồi tự commit. `private/`, `.share/` và `site/` vẫn bị chặn. Khi đang bật, cạnh tên app có huy hiệu **DEV**. `HUB_MODE=user|dev` khoá chế độ (hữu ích cho server dùng chung). Chạy `node`/`npm` nghĩa là chạy mã tùy ý, nên chỉ dùng DEV trên máy bạn kiểm soát.

**Không được bảo vệ:** agent CLI chạy dưới user hệ điều hành của bạn, nên danh sách công cụ và luật chỉ giảm rủi ro chứ không nhốt được một agent bị chiếm quyền hay bị prompt injection. Node 22 chưa chặn được mạng cho plugin. Mã chưa được kiểm định bảo mật độc lập.

**Mô hình đe doạ trong một đoạn:** Wishbench giả định một chủ đáng tin trên máy họ kiểm soát, vài thành viên đáng tin, internet không đáng tin chỉ chạm được tới share service (và ingest nếu bật), và các agent có ích nhưng có thể sai, có thể đọc nội dung độc hại (trang web, PDF, dữ liệu pipeline). Mục tiêu: lỗi của agent luôn thấy được và hoàn tác được, người lạ không vào được thư mục làm việc. Chi tiết và cách báo lỗ hổng: [`docs/security.md`](docs/security.md).

## So sánh

Bản đồ sơ bộ vị trí của Wishbench. Dựa trên tài liệu công khai tại thời điểm tháng 12/2026; các dự án khác thay đổi nhanh, rất mong được góp ý sửa.

| | Wishbench | Obsidian + plugin | Open WebUI | LibreChat | AnythingLLM | Zotero |
|---|---|---|---|---|---|---|
| Dữ liệu là file thường | ✅ | ✅ | ❌ CSDL | ❌ CSDL | ❌ CSDL + vector store | ⚠️ file + SQLite |
| Giao diện web tự host | ✅ | ❌ ứng dụng desktop | ✅ | ✅ | ✅ | ❌ ứng dụng desktop |
| Điều khiển agent CLI (Claude Code, Codex) | ✅ | ⚠️ plugin cộng đồng | ❌ | ❌ | ❌ | ❌ |
| Model API và cục bộ (Ollama…) | ✅ | ⚠️ plugin cộng đồng | ✅ | ✅ | ✅ | ⚠️ plugin |
| Diff + hoàn tác từng file do AI sửa | ✅ | ⚠️ bản lưu của File Recovery | ❌ | ❌ | ❌ | ❌ |
| Nhiều người dùng | ⚠️ chủ + thành viên | ⚠️ Sync trả phí | ✅ | ✅ | ✅ | ⚠️ thư viện nhóm |
| Thư viện paper / đọc PDF | ⚠️ cơ bản | ⚠️ plugin | ❌ | ❌ | ⚠️ chat với tài liệu | ✅ rất tốt |
| RAG trên tài liệu | ❌ agent tìm trong file | ⚠️ plugin | ✅ | ✅ | ✅ | ❌ |
| Độ trưởng thành | mới, quy mô nhỏ | trưởng thành | trưởng thành | trưởng thành | trưởng thành | rất trưởng thành |

Chọn Zotero để quản lý trích dẫn, Open WebUI / LibreChat / AnythingLLM cho chat nhiều người dùng trau chuốt trên model và tài liệu, Obsidian cho trình soạn ghi chú hàng đầu. Chọn Wishbench nếu bạn muốn coding agent và model API làm việc thẳng trên file của mình, có xem lại và hoàn tác.

<a id="roadmap"></a>

## Lộ trình

- [x] Thư viện paper, ghi chú, trình sửa file có lịch sử
- [x] Chat với agent CLI, bàn giao giữa agent và tài khoản
- [x] Bảng việc agent có chụp trước/sau, diff, hoàn tác từng file
- [x] Memory dùng chung, plugin có duyệt và sandbox
- [x] Trang GPU, sổ quota, bảng pipeline nghiên cứu
- [x] Docker Compose, thư mục mẫu, README tiếng Anh
- [x] Đăng nhập bằng mật khẩu có vai trò, trang Kết nối, agent API tích hợp
- [x] **Giao diện 6 ngôn ngữ** (Anh, Việt, Trung, Nhật, Hàn, Tây Ban Nha)
- [x] **Giấy phép: Apache-2.0**
- [ ] Dùng được agent CLI từ image Docker
- [ ] Hướng dẫn đã kiểm tra cho macOS và Windows (WSL2)
- [ ] Biên nhận thí nghiệm do pipeline ghi (mã, dữ liệu, tham số, máy)
- [ ] Thu thập từ điện thoại (PWA share target), OCR khi cần, phát hiện trùng
- [ ] Gói Agent SDK dùng được mà không cần cả Hub (trước hết nằm trong monorepo, tách ra sau)
- [ ] Adapter computer-use (Playwright, Chrome DevTools)
- [ ] Video demo một quy trình làm việc thật
- [ ] Bản phát hành có chữ ký và changelog

## Hỏi đáp

<details>
<summary><b>Tốn bao nhiêu tiền?</b></summary>

Bản thân Wishbench miễn phí. Bạn trả cho agent bạn kết nối: gói Claude hay ChatGPT cho CLI, hoặc tiền token khi dùng API. Model cục bộ qua Ollama hay LM Studio chỉ tốn điện. Sổ quota giúp bạn theo dõi mức dùng gói.
</details>

<details>
<summary><b>Nên dùng agent nào?</b></summary>

Cái nào cũng được; chúng dùng chung file và luật. Agent CLI (Claude Code, Codex) giỏi nhất với việc nhiều bước. Agent API tích hợp đơn giản hơn và không có shell, nên an toàn hơn khi dùng model rẻ hoặc cục bộ.
</details>

<details>
<summary><b>Chạy hoàn toàn offline với model cục bộ được không?</b></summary>

Được, với Hub và agent API tích hợp: trỏ một nhà cung cấp tương thích OpenAI tới Ollama (`http://127.0.0.1:11434/v1`), LM Studio hoặc vLLM. Thêm paper từ arXiv và plugin Radar cần internet. Model cục bộ nhỏ tuân luật kém hơn; hãy xem diff của chúng.
</details>

<details>
<summary><b>Dữ liệu của tôi đi đâu?</b></summary>

File nằm trên máy bạn. Văn bản chỉ tới nhà cung cấp model khi bạn (hoặc agent bạn khởi chạy) gửi đi: agent CLI gửi những gì nó đọc cho hãng của nó, nhà cung cấp API nhận các file mà agent tích hợp đọc. Với model cục bộ, không gì rời khỏi máy. `private/` không bao giờ được đưa cho agent.
</details>

<details>
<summary><b>Có cần GPU không?</b></summary>

Không. Hub là ứng dụng Node.js nhỏ. Trang GPU là tuỳ chọn và chỉ hiện GPU bạn đã có (trên máy hoặc qua SSH). GPU chỉ cần nếu bạn tự chạy model cục bộ.
</details>

<details>
<summary><b>Có chạy trên Windows hay macOS không?</b></summary>

Dự án được phát triển trên Linux. CI chạy smoke test (khởi động server, file, chat có đính kèm file, agent CLI qua shim `.cmd` của npm, kiểm tra đường dẫn) và trình cài trên Ubuntu, Windows và macOS. Trên Windows, cài bằng `install.ps1` (Node.js hoặc Docker Desktop); WSL2 cũng được. Khác biệt trên Windows: trang GPU chỉ theo dõi máy qua SSH, không có systemd (trình cài thêm mục Startup thay thế). Rất hoan nghênh báo lỗi và bản sửa: xem [cách giúp test](docs/help-test.md) (tiếng Anh).
</details>

<details>
<summary><b>Sao lưu thế nào?</b></summary>

Sao lưu hai thư mục: thư mục làm việc (công cụ gì cũng được: `restic`, `borg`, `rsync`, hay một repo git) và `~/.config/mynas-hub` (sổ duyệt, kho chụp, người dùng, khoá API; coi như dữ liệu bí mật).
</details>

<details>
<summary><b>Vì sao dùng file thường thay vì cơ sở dữ liệu?</b></summary>

Để mọi công cụ và mọi agent làm việc được với dữ liệu mà không cần lớp chuyển đổi, để bạn rời đi lúc nào cũng được, và để diff, hoàn tác chỉ là thao tác file. Đổi lại, Hub quét thư mục thay vì chạy truy vấn, vẫn đủ nhanh cho không gian cá nhân hoặc nhóm nhỏ.
</details>

<details>
<summary><b>Tôi không làm nghiên cứu. Có dùng được không?</b></summary>

Thư viện paper và bảng pipeline mang màu nghiên cứu, nhưng phần lõi (file + agent + xem lại/hoàn tác + memory + plugin) dùng được cho mọi loại ghi chú, tài liệu, bài viết. Phần nào không dùng thì để trống.
</details>

<details>
<summary><b>Giao diện có những ngôn ngữ nào?</b></summary>

English, Tiếng Việt, 简体中文, 日本語, 한국어 và Español. Lần đầu vào, Hub theo ngôn ngữ của trình duyệt; đổi ở màn hình đăng nhập hoặc **Cài đặt → Giao diện** (lưu theo tài khoản). Agent vẫn trả lời theo ngôn ngữ bạn viết. Thiếu ngôn ngữ hay thấy câu dịch vụng? Xem [CONTRIBUTING.md](CONTRIBUTING.md#translations).
</details>

## Đóng góp

Hoan nghênh issue và pull request, kể cả do AI viết, miễn là bạn đã tự đọc và kiểm thử. Chạy bộ test end-to-end trước khi gửi; tạo lại ảnh chụp bằng [`docs/screenshots/capture.mjs`](docs/screenshots/README.md). Chi tiết: [CONTRIBUTING.md](CONTRIBUTING.md).

## Lời cảm ơn

Xây dựng với [Express](https://expressjs.com/), [Multer](https://github.com/expressjs/multer), [yaml](https://eemeli.org/yaml/), [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript) và [Playwright](https://playwright.dev/). Chạy cùng [Claude Code](https://www.anthropic.com/claude-code), [Codex](https://github.com/openai/codex), Antigravity, [Ollama](https://ollama.com/) và [Tailscale](https://tailscale.com/). Phát triển cùng AI coding agent, do con người định hướng và xem lại. Badge từ [shields.io](https://shields.io/).

## Lịch sử sao

<a href="https://star-history.com/#maihathm/wishbench&Date">
  <img src="https://api.star-history.com/svg?repos=maihathm/wishbench&type=Date" alt="Biểu đồ lịch sử sao" width="600">
</a>

<a id="license"></a>

## Giấy phép

Wishbench dùng giấy phép [Apache License 2.0](LICENSE). Bạn được dùng, sửa và phân phối lại, kể cả trong sản phẩm thương mại hay mã đóng, miễn là giữ thông báo giấy phép và bản quyền ([`NOTICE`](NOTICE)) và đánh dấu các file đã sửa. Giấy phép cũng cấp quyền về bằng sáng chế từ người đóng góp. Phần mềm được cung cấp **NGUYÊN TRẠNG**, không bảo hành (xem [cảnh báo](#disclaimer)).
