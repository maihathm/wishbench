# Kiến trúc Wishbench

Wishbench là không gian làm việc tự host cho một người làm nghiên cứu dùng nhiều AI agent. Nguyên tắc:

1. **File là nguồn sự thật.** Paper, ghi chú, memory, kết quả pipeline đều là file thường (Markdown, YAML, JSON). Đổi agent hay đổi nhà cung cấp AI không mất gì.
2. **Agent là thợ thay được.** Claude Code, Codex, Antigravity (và nhiều tài khoản của chúng) làm việc trên cùng file, cùng luật (`CLAUDE.md`/`AGENTS.md`), cùng CLI.
3. **Agent đề xuất, người dùng duyệt** cho mọi thứ lâu dài: memory (`memory/_proposed/`), plugin (`plugins/_proposed/`). Sổ duyệt nằm ngoài Wishbench, agent không ghi được.
4. **Rẻ trước, đắt sau** về token: xem phần tầng công cụ.

## Thành phần

| Thành phần | Mã | Vai trò |
|---|---|---|
| Wishbench | `apps/research-hub/server.js`, `public/` | Web UI (chỉ qua Tailscale): thư viện, nghiên cứu, chat với agent, tệp, memory, chia sẻ, tiện ích, Ctrl+K |
| Lõi dùng chung | `apps/research-hub/core/` | Tìm kiếm không dấu, quản lý plugin, quota, GPU. Hub, CLI, MCP cùng dùng |
| CLI `mynas` | `apps/research-hub/bin/mynas.mjs` | Tầng 1 cho agent và người: tìm, bối cảnh, ghi chú, plugin |
| MCP | `apps/research-hub/bin/mynas-mcp.mjs` | Tầng cuối: 1 tool gọi lại CLI, cho agent không có shell |
| Plugin host | `apps/research-hub/plugin-host.mjs` | Chạy mã plugin trong tiến trình con `--permission` |
| Share service | `apps/share-service/` | Cổng duy nhất ra internet: link có token, mật khẩu, phiên bản |
| Ingest | `apps/ingest/` | Nhận kết quả pipeline từ GPU server qua HTTPS |

## Tầng công cụ cho agent

| Tầng | Dùng khi | Chi phí |
|---|---|---|
| 0. File + luật | Luôn luôn: đọc/ghi file theo `CLAUDE.md` | Không thêm gì |
| 1. Bash + `mynas` | Tìm kiếm, bối cảnh pipeline, kết quả âm tính, thêm paper/ghi chú, dùng plugin | Trợ giúp chỉ in khi hỏi (`mynas help <lệnh>`), kết quả gọn |
| 2. Trình duyệt (CLI/DevTools) | Trang web động, cần đăng nhập | Ảnh chụp cây accessibility, chỉ khi cần |
| 3. Điều khiển desktop | Ứng dụng không có cách có cấu trúc | Ảnh màn hình, đắt nhất |
| 4. MCP | Agent không chạy được shell | Wishbench chỉ có 1 tool (~150 token) |

Lý do: định nghĩa tool MCP nằm trong mọi lượt hội thoại. Anthropic đo một cấu hình 58 tool tốn khoảng 55K token trước khi bắt đầu (xem `docs/research/survey-2026-12-09-codex.md`). CLI thì agent chỉ tốn token khi thật sự gọi.

Kết quả lớn (log, bảng): ghi ra file rồi trả đường dẫn và tóm tắt.

## Mở rộng

- **Người dùng không biết code:** mô tả tính năng ở trang Tiện ích, agent viết plugin, bạn duyệt.
- **Agent:** `mynas plugin new/check`, xem `docs/PLUGINS.md`.
- **Sửa lõi:** sửa `apps/` qua git và chạy `apps/research-hub/tests/e2e.mjs`.

An toàn plugin: mã chạy trong tiến trình con, Node permission model giới hạn đọc/ghi theo quyền đã duyệt và chặn lệnh con. Giao diện chạy trong iframe sandbox (origin riêng, không fetch), chỉ gọi được route của chính nó qua `plugin-bridge.js`. Plugin bị sửa sau khi duyệt sẽ tắt. Bản cũ khi cập nhật vào `.trash/plugins/`. Giới hạn đã biết: Node 22 chưa chặn mạng.

## Nhiều tài khoản Claude

`node apps/tools/claude-account.mjs add|login|token|check <tên>` thêm tài khoản phụ vào `~/.config/mynas-hub/claude-accounts/<tên>/` (một `CLAUDE_CONFIG_DIR` riêng, ngoài Wishbench). Hub hiện thành agent "Claude Code (<tên>)". Khi một agent hết quota, nút **⇄ Bàn giao** trong chat tạo cuộc mới cho agent/tài khoản khác với gói bối cảnh (yêu cầu, trả lời gần nhất, file đã đụng tới).

## Lộ trình (từ khảo sát dự án liên quan)

Đã có: Ctrl+K, plugin có duyệt và sandbox, CLI phân tầng, MCP một tool, bàn giao khi hết quota, Radar arXiv, hộp Cần xử lý, bảng Việc agent (chụp trước/sau bằng kho git ẩn `~/.config/mynas-hub/shadow.git`, diff, hoàn tác từng file), sổ quota (`/api/usage`, `mynas usage`), trang GPU (`#/gpu`, `/api/gpu`, `mynas gpu`: máy cục bộ + máy SSH khai báo trong `~/.config/mynas-hub/gpu-hosts.json`, GPU rảnh, VRAM, job; chỉ đọc, lệnh cố định qua `execFile`, `core/gpu.mjs`).

Tiếp theo, theo giá trị/công sức:

2. Biên nhận mỗi lần chạy thí nghiệm (mã, dữ liệu, tham số, máy) do pipeline ghi.
6. Thu thập từ điện thoại (PWA share sheet), OCR, phát hiện trùng.
7. Trình duyệt trực tiếp có nút giành quyền (khi làm computer use).
8. Đóng gói open-source: repo riêng cho `apps/`, Docker Compose, README tiếng Anh, workspace mẫu.
