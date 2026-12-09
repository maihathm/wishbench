# Wishbench

Thư viện paper + chat với agent local, chạy trên PC lab. Dữ liệu là file thường trong `Wishbench/` (xem `Wishbench/CLAUDE.md`).

## Chạy

Service người dùng systemd, tự khởi động cùng máy:

```bash
systemctl --user status research-hub
systemctl --user restart research-hub
journalctl --user -u research-hub -f
```

Lắng nghe `127.0.0.1:8787`. Truy cập từ xa qua Tailscale Serve (chỉ thiết bị trong tailnet của bạn):

```bash
sudo tailscale set --operator=$USER   # chỉ cần một lần
tailscale serve --bg 8787
```

Sau đó mở `https://<máy>.<tailnet>.ts.net` (tên máy của bạn trong tailnet, xem `tailscale status`). **Không dùng `tailscale funnel` cho app này.**

## Cấu hình (biến môi trường trong file service)

| Biến | Ý nghĩa |
|---|---|
| `HUB_ROOT` | Thư mục dữ liệu (Wishbench) |
| `PORT`, `HOST` | Cổng và địa chỉ lắng nghe |
| `HUB_AUTH` | `tailscale` \| `password` \| `none`. Mặc định: `tailscale` nếu có `HUB_OWNER`, ngược lại `password` |
| `HUB_OWNER` | Chế độ `tailscale`: Tailscale login được phép vào; người khác trong tailnet bị chặn |
| `HUB_OWNER_NAME` | Tên hiện trong lời chào và tiêu đề `memory/MEMORY.md` (để trống = không gọi tên) |
| `HUB_USERS` | File người dùng (mặc định `~/.config/mynas-hub/users.json`, quyền 600) |
| `HUB_SESSIONS` | File phiên đăng nhập (mặc định `~/.config/mynas-hub/sessions.json`, quyền 600) |
| `HUB_SECRETS` | Khóa API của trang Kết nối (mặc định `~/.config/mynas-hub/secrets.json`, quyền 600) |
| `CLAUDE_ACCOUNTS_DIR` | Tài khoản Claude phụ (mặc định `~/.config/mynas-hub/claude-accounts/`) |
| `CODEX_ACCOUNTS_DIR` | Tài khoản Codex phụ, mỗi tài khoản một `CODEX_HOME` (mặc định `~/.config/mynas-hub/codex-accounts/`) |
| `HUB_PREFS_DIR` | Tùy chọn giao diện và ảnh nền của từng người dùng (mặc định `~/.config/mynas-hub/prefs/`) |
| `SHARE_BASE_URL` | Địa chỉ công khai của share service (Funnel), dùng để tạo link |

Danh sách đầy đủ ở `README.md` gốc của repo.

## Đăng nhập

- `tailscale`: như trước, danh tính lấy từ header `tailscale-user-login` của Tailscale Serve, chỉ `HUB_OWNER` vào được, người đó là chủ.
- `none`: không đăng nhập, chỉ để phát triển/test. Server in cảnh báo lớn nếu `HOST` không phải localhost.
- `password`:
  - **Lần chạy đầu** (chưa có chủ): server in một **mã thiết lập** 8 ký tự ra log (`journalctl --user -u research-hub` hoặc `docker compose logs research-hub`). Mở Hub, nhập mã, đặt tên và mật khẩu cho tài khoản chủ. Mã hết hiệu lực khi đã có chủ. Hoặc tạo bằng CLI: `node apps/tools/hub-user.mjs add <tên> --owner`.
  - Mật khẩu băm bằng scrypt (N=16384, r=8, p=1, salt 32 byte). Phiên là token ngẫu nhiên 32 byte trong cookie `hub_s` (HttpOnly, SameSite=Strict, Secure khi HTTPS); server chỉ lưu sha256 của token. Hết hạn trượt 30 ngày, tối đa 90 ngày. Đổi/đặt lại mật khẩu thì đăng xuất các phiên khác của người đó.
  - Sai 5 lần (theo IP hoặc theo tên) thì khóa 15 phút. Cùng một thông báo lỗi cho tên không tồn tại và sai mật khẩu.
  - Chưa đăng nhập: `/api/*` trả 401, trang web hiện màn hình đăng nhập; chỉ file tĩnh của giao diện là công khai. Request ghi vẫn cần header `x-hub: 1`.
  - Vai trò: **thành viên** dùng thư viện, ghi chú, chat, việc agent, tệp (chỉ hoàn tác được việc của mình). Chỉ **chủ** quản lý Kết nối, người dùng, xuất bản, link chia sẻ, duyệt/tắt plugin và memory.
  - Quản lý người dùng: trang **Cài đặt** (chủ) hoặc CLI trên máy chủ:

```bash
node apps/tools/hub-user.mjs list
node apps/tools/hub-user.mjs add <tên> [--owner]   # mật khẩu nhập không hiện, hoặc qua stdin
node apps/tools/hub-user.mjs passwd <tên>
node apps/tools/hub-user.mjs remove <tên>          # chuyển vào mục "removed", không xóa
```

CLI `mynas` (dành cho agent) cố ý không có lệnh quản lý người dùng.

## Trang Kết nối (`#/connections`)

- **Claude Code, Codex, Antigravity**: đã cài chưa (`<lệnh> --version`, cache 60 giây), đã đăng nhập chưa (chỉ kiểm tra file đăng nhập có tồn tại: `$CLAUDE_CONFIG_DIR` hoặc `~/.claude/.credentials.json`, `$CODEX_HOME` hoặc `~/.codex/auth.json`; agy: không rõ), quota từ `/api/usage`, và lệnh cài/đăng nhập để chép. Hub không cài hay đăng nhập thay bạn.
- **Tài khoản agent** (chỉ chủ):
  - Claude: dán token từ `claude setup-token` (khuyên dùng), lưu ở `<CLAUDE_ACCOUNTS_DIR>/<tên>/oauth-token`; hoặc tải lên `.credentials.json` (phải có `claudeAiOauth.accessToken` và `refreshToken` dạng chuỗi) → `<CLAUDE_ACCOUNTS_DIR>/<tên>/.credentials.json`. Thành agent `claude@<tên>` (`CLAUDE_CONFIG_DIR`).
  - Codex: tải lên `auth.json` (phải có `tokens.id_token/access_token/refresh_token` hoặc `OPENAI_API_KEY`) → `<CODEX_ACCOUNTS_DIR>/<tên>/auth.json`. Thành agent `codex@<tên>` chạy với `CODEX_HOME` là thư mục đó (bỏ `OPENAI_API_KEY`/`CODEX_API_KEY` của máy chủ); sổ quota đọc log trong đúng `CODEX_HOME` này; bàn giao dùng được.
  - Nhập hàng loạt: kéo thả nhiều file; loại nhận theo **nội dung**, tên gợi ý từ tên file (`claude_2.json` → `claude-2`, `auth_codex_work.json` → `codex-work`), sửa được từng dòng; tên `[a-z0-9-]{1,21}`, không trùng trong cùng loại. `POST /api/connections/accounts/import` (multipart `files`, `?dry=1` để xem trước, `names` = mảng JSON tên đã sửa) trả kết quả từng file, không bao giờ trả nội dung file. File 600, thư mục 700, ghi qua file tạm rồi đổi tên. Thông báo lỗi JSON là câu cố định (thông báo của `JSON.parse` trích nội dung file).
  - CLI: `node apps/tools/agent-account.mjs list | import <file> [--name x] | remove <claude|codex> <tên>` (không in nội dung).
  - Gỡ = đổi tên thư mục thành `<tên>.removed-<thời điểm>` (`POST /api/connections/accounts/<loại>/<tên>/remove`).
  - Khung **Hướng dẫn** trên trang: vị trí file trên Linux/macOS/Windows, cảnh báo file cho toàn quyền tài khoản, làm mới token có thể đăng xuất máy kia, điều khoản nhà cung cấp; Antigravity không nhập được (đăng nhập bằng `agy`).
- **Kết nối API**: `anthropic` (SDK `@anthropic-ai/sdk`, model mặc định `claude-opus-5-5`) hoặc `openai` (mọi endpoint Chat Completions: OpenAI, OpenRouter, DeepSeek, Gemini, Ollama/LM Studio/vLLM trên máy). Khóa lưu ở `HUB_SECRETS`, API chỉ trả `keyHint` (4 ký tự cuối); sửa mà không nhập khóa thì giữ khóa cũ. Base URL chỉ http(s), `http://` chỉ cho localhost. Nút **Kiểm tra** gửi một request rất nhỏ. Mỗi kết nối thành agent `api:<id>` dùng được trong Chat, Việc agent, Bàn giao.

## Chọn model (`core/models.mjs`)

Ô chọn model và effort nằm cạnh ô chọn agent: trong chat, ô hỏi ở Tổng quan, và bước hai của Bàn giao. Lưu ở `chat.model` / `chat.effort` (`null` = mặc định của agent), áp dụng từ tin nhắn kế tiếp. Model hiện dưới mỗi câu trả lời và trên thẻ Việc agent.

| Agent | Cờ | Gợi ý |
|---|---|---|
| Claude Code | `--model <m>`, `--effort low\|medium\|high\|xhigh\|max` | danh sách cố định + bí danh `opus`/`sonnet`/`haiku` |
| Codex | `-m <m>`, `-c model_reasoning_effort=low\|medium\|high` (đặt trước `resume`) | `$CODEX_HOME/models_cache.json` |
| Antigravity | `--model <m>`, `--effort …` | `agy models` (timeout 5 giây, cache 10 phút) |
| API | thay `model` của provider cho riêng chat đó | Anthropic: danh sách cố định; OpenAI-compatible: `GET <baseURL>/models` (cache 10 phút), không có thì gõ tay |

Tên model phải khớp `^[A-Za-z0-9._:/@-]{1,80}$` và luôn là một phần tử argv riêng (spawn không qua shell). `GET /api/agents/:id/models` trả `{ kind, default, models, efforts, free }`.

## Giao diện (Cài đặt → Giao diện, `core/prefs.mjs`)

Mỗi người dùng tự chọn: chủ đề (theo hệ thống / sáng / tối), màu nhấn (6 màu hoặc mã `#rrggbb`), mật độ (thoáng / gọn), nền (không, 6 gradient có bản sáng và tối, hoặc ảnh riêng) với độ phủ (20–90%) và độ mờ (0–30 px). Khi có nền, khung nội dung và thẻ là kính mờ đủ đặc, chữ phụ đậm hơn, để chữ đạt WCAG AA trên mọi ảnh.

- Lưu ở `<HUB_PREFS_DIR>/<người dùng>.json` (600, thư mục 700). Tên không an toàn cho tên file (email Tailscale…) được băm.
- Ảnh nền: PNG/JPG/WebP ≤ 5 MB, nhận theo magic bytes; lưu `<người dùng>-bg.<đuôi>`; phục vụ ở `GET /api/prefs/background` (cần đăng nhập, `Cache-Control: private`, `nosniff`). Ảnh cũ đổi tên thành `.removed-<thời điểm>`.
- API: `GET/PUT /api/prefs`, `POST /api/prefs/background` (multipart `image`), `POST /api/prefs/background/remove`. Mọi người đã đăng nhập sửa được tùy chọn của chính mình.
- `public/boot.js` áp bản lưu trong `localStorage` trước khi trang vẽ lần đầu (không nháy sáng/tối), rồi app.js cập nhật theo server.

## Agent API (`api:<id>`, `core/api-agent.mjs`)

Chạy ngay trong tiến trình Hub, cùng vòng đời với agent CLI: chụp trước/sau, sự kiện `changes`, Cần xem, nút Dừng, giới hạn 30 phút, nhật ký. Không có shell, không có mạng. Công cụ (đầu vào từ model luôn được kiểm tra lại):

| Công cụ | Giới hạn |
|---|---|
| `list_dir {path}`, `read_file {path, offset?, limit?}` | Qua cùng hàm kiểm tra của trang Tệp: chỉ các thư mục được duyệt, không file ẩn, không `..`, không symlink; không bao giờ `private/`, `.share/`, `chats/`, `apps/`. `read_file`: văn bản, tối đa 200 KB mỗi lần, không đọc PDF |
| `search {query}` | `core/search.mjs` |
| `write_file {path, content}` | Chỉ vùng ghi được của trình sửa file, tối đa 1 MB, ghi nguyên tử, giữ bản cũ trong `.trash/edits/`. `papers/*/notes.md`: chỉ được thêm mục mới bắt đầu bằng `## <ngày> · agent` ở cuối |
| `append_log {text}` | Một dòng vào `activity.log` |

Tối đa 40 vòng gọi công cụ mỗi lần chạy. Lời dặn hệ thống gồm `CLAUDE.md` của workspace và mục lục memory đã duyệt. Lịch sử hội thoại trung lập (tin người dùng, câu trả lời cuối, một dòng tóm tắt công cụ) lưu trong file chat ở `apiHistory` (tối đa 40 lượt / 200 KB). Token vào/ra ghi thành sự kiện `usage`. Agent API chưa nhận ảnh đính kèm.

## Bảo mật

- Chỉ lắng nghe localhost; ra ngoài chỉ qua Tailscale Serve. Ở chế độ `password`, mọi thứ trừ file tĩnh của giao diện cần đăng nhập.
- Request ghi phải có header `x-hub: 1` (chặn CSRF).
- Chỉ phục vụ PDF và ảnh trong `papers/`, chặn path traversal.
- Agent chạy trong `Wishbench/` với danh sách công cụ giới hạn (Antigravity: xem mục Agent): không `curl`/`wget`, không `git push`, không `rm`, không `sudo`, không đọc `private/` và `.share/`. Tải file chỉ qua `apps/tools/fetch-file.mjs` (chặn địa chỉ nội bộ, nên agent không gọi được API của Hub).
- Xuất bản (`/api/publish/*`) và tạo link chia sẻ chỉ làm từ giao diện.

## Agent

- Claude Code: `claude -p --output-format stream-json`, giữ phiên bằng `--resume`.
- Codex: `codex exec --json`, giữ phiên bằng `codex exec resume`.
- Antigravity: `agy -p --output-format stream-json --mode accept-edits`, giữ phiên bằng `--conversation`.
  - Quyền được kiểm soát bằng hook `PreToolUse` trong `Wishbench/.agents/hooks.json`, chạy `apps/tools/agy-guard.mjs`. Hook chỉ bật khi Hub gọi (biến `MYNAS_HUB=1`), nên khi bạn tự chạy `agy` qua SSH thì không bị giới hạn.
  - Guard mặc định cấm. Được phép: đọc/ghi file trong Wishbench, trừ `private/` và `.share/`; không ghi vào `.agents/`, `.claude/`, `apps/`, `CLAUDE.md`. Được chạy vài lệnh shell đơn giản (`ls`, `cat`, `head`, `cp` không đệ quy, `mv`, `mkdir`, `pdftotext`, `fetch-file.mjs`), tìm web, và đọc URL công khai. Bị cấm: trình duyệt, MCP, subagent, `curl`, nối lệnh.
  - Trước mỗi lần chạy, Hub gọi thử hook với yêu cầu đọc `private/`. Nếu hook không trả `deny`, Hub từ chối chạy agy.
  - Đổi phiên bản node thì phải sửa đường dẫn node trong `.agents/hooks.json`.
  - agy lưu đăng nhập trong keyring của phiên desktop. Sau khi khởi động lại máy mà chưa đăng nhập desktop, agy có thể báo chưa đăng nhập.

Lịch sử chat lưu ở `Wishbench/chats/`. Agent chạy tiếp khi trình duyệt mất kết nối; mở lại sẽ phát lại sự kiện.
