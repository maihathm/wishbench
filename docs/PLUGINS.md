# Viết plugin cho Wishbench

Plugin thêm tính năng mà không sửa mã lõi. Plugin có thể thêm trang giao diện, lệnh cho agent hoặc cả hai:

- **Trên giao diện**: một trang trong Hub (mục Tiện ích), chạy trong iframe sandbox.
- **Qua agent hoặc terminal**: `mynas plugin run <id> <lệnh> [tham số]`.

## Quy trình

1. `mynas plugin new <id> --name "Tên tiếng Việt"` tạo khung trong `plugins/_proposed/<id>/`.
2. Viết mã. Chỉ dùng Node có sẵn và `ctx`, **không thêm thư viện npm**.
3. `mynas plugin check <id>` nạp mã trong sandbox và chạy `test()`. Sửa cho tới khi ĐẠT.
4. Người dùng đọc mã và quyền ở trang **Tiện ích**, bấm *Duyệt & bật*. Mã băm của mọi file được ghi vào sổ duyệt ngoài Wishbench.
5. Muốn sửa plugin đã cài: chép sang `plugins/_proposed/<id>/` rồi sửa ở đó. Sửa thẳng `plugins/<id>/` sẽ làm plugin tắt cho tới khi được duyệt lại.

Agent **không** sửa `apps/`, `plugins/<id>/` đã cài, hay `plugins/_data/`.

## Cấu trúc

```
plugins/_proposed/<id>/
├── plugin.json
├── server.mjs        (không bắt buộc) route + lệnh + test
└── ui/index.html     (không bắt buộc) giao diện
```

`plugin.json`:

```json
{
  "id": "deadlines",
  "name": "Deadline hội nghị",
  "version": "0.1.0",
  "description": "Một câu nói plugin làm gì.",
  "icon": "clock",
  "permissions": ["read:notes"],
  "server": "server.mjs",
  "ui": "ui/index.html"
}
```

`id` gồm a-z, 0-9 và gạch nối, phải trùng tên thư mục. `icon` lấy tên trong bộ icon của Hub (`grid`, `book`, `flask`, `chat`, `folder`, `brain`, `clock`, `pulse`, `chip`…).

## Quyền

Xin ít nhất có thể. Quyền được Node permission model thực thi: plugin chạy trong tiến trình con `--permission`, không chạy được lệnh con.

| Quyền | Cho phép |
|---|---|
| `read:<vùng>` | Đọc `papers`, `notes`, `research`, `inbox`, `blog`, `cv`, `views`, `shares`, `memory` |
| `write:notes`, `write:inbox`, `write:views`, `write:drafts` | Ghi vào `notes/`, `inbox/`, `views/`, `blog/_drafts/` |
| `write:papers` | Ghi vào `papers/` (kể cả ghi chú của người dùng, nên tránh) |
| `net` | Gọi internet. Không có quyền này thì mọi kết nối bị chặn; có thì chỉ ra internet công khai, không vào máy này, mạng LAN hay Tailscale |
| `agent` | `mynas.ask({ direct: true })` chạy agent ngay, không hiện hộp xác nhận |

Plugin chỉ đọc được các file của nó đã hiện cho người duyệt. File ẩn và thư mục `data/` trong plugin không được băm nên không đọc hay `import` được; để dữ liệu ở `@data/`.

Rào mạng nằm trong tiến trình plugin (`core/net-guard.mjs`), không phải sandbox của hệ điều hành: nó chặn các đường thường gặp, không thay cho việc đọc mã.

Luôn có sẵn: thư mục dữ liệu riêng `@data/` (thật ra là `plugins/_data/<id>/`). Không bao giờ có: `private/`, `.share/`, `chats/`, `apps/`.

## server.mjs

```js
export default {
  // Giao diện gọi qua mynas.api('/items'); Hub chuyển tới /api/plugins/<id>/x/items
  routes: {
    'GET /items': async (req, ctx) => ({ items: await ctx.readJson('@data/items.json', []) }),
    'POST /items/:id/done': async (req, ctx) => { /* req.params.id, req.body, req.query */ return { ok: true }; },
  },
  // Agent gọi qua: mynas plugin run <id> <lệnh> [args]; trả chuỗi ngắn gọn
  commands: {
    list: { description: 'Liệt kê việc', run: async (args, ctx) => 'dòng 1\ndòng 2' },
  },
  // mynas plugin check chạy hàm này; ném lỗi nếu sai. Không gọi mạng trong test.
  async test(ctx) { return 'đạt'; },
};
```

Route trả object (thành JSON), chuỗi (thành text), hoặc `{ status, json }` để đặt mã lỗi. Ném `Object.assign(new Error('…'), { status: 404 })` để báo lỗi.

`ctx`:

| | |
|---|---|
| `ctx.read(rel)`, `ctx.readJson(rel, fallback)` | Đọc file (đường dẫn tương đối với Wishbench, hoặc `@data/...`) |
| `ctx.write(rel, text)`, `ctx.writeJson(rel, obj)` | Ghi nguyên tử, cần quyền `write:*` hoặc trong `@data/` |
| `ctx.append(rel, text)` | Ghi thêm vào cuối file, cần quyền `write:*` hoặc trong `@data/` |
| `ctx.list(rel)`, `ctx.exists(rel)` | Liệt kê thư mục `[{name, dir, size, mtime}]` |
| `ctx.yaml.parse / stringify` | YAML (đọc `meta.yaml` của paper) |
| `ctx.fold(s)` | Bỏ dấu, chữ thường, để so khớp tiếng Việt |
| `ctx.today()`, `ctx.log(msg)` | Ngày `YYYY-MM-DD`; ghi một dòng vào `activity.log` |

`console.log` đi vào log lỗi của plugin, không ra màn hình.

## ui/index.html

Trang chạy trong iframe sandbox: origin riêng, không có cookie, không `fetch` trực tiếp được (`connect-src 'none'`). Mọi thứ đi qua cầu nối:

```html
<!doctype html><meta charset="utf-8"><script src="/plugin-bridge.js"></script>
<div id="out"></div>
<button id="load">Xem</button><script src="app.js"></script>
```

Trong `ui/app.js`:

```js
document.querySelector('#load').onclick = async () => {
  const items = await mynas.api('/items');
  document.querySelector('#out').textContent = JSON.stringify(items);
};
```

Các thao tác khác qua cầu nối: `mynas.cmd(name, args)` chạy lệnh của plugin; `mynas.agents()` và `mynas.models(agent)` liệt kê agent và model. `mynas.ask({title, text, agent, model, effort, context, direct})` gửi việc tới agent. Hub hiện lời nhắc đầy đủ để người dùng xác nhận; chỉ plugin đã được cấp quyền `agent` mới có thể yêu cầu chạy ngay bằng `direct: true`. Dùng `mynas.toast(text)` để báo trạng thái và `mynas.go('#/plugins')` để mở trang trong Hub.

Màu và font theo Hub (sáng/tối) có sẵn qua `var(--bg)`, `var(--surface)`, `var(--text)`, `var(--muted)`, `var(--border)`, `var(--accent)`, `var(--accent-bg)`, `var(--font)`, `var(--mono)`. Nút, input đã có kiểu cơ bản. Escape mọi chữ lấy từ dữ liệu trước khi chèn vào HTML.

## Ví dụ

`apps/research-hub/plugins/radar/` (Radar arXiv) là plugin mẫu đầy đủ: có quyền `net` + `write:inbox`, có route, lệnh, test không cần mạng và giao diện.

## Ngôn ngữ, mạng và xét duyệt

`plugin.json` có thể thêm `"i18n": {"en": {"name": "Reading list", "description": "Papers to read"}, "vi": {"name": "Danh sách đọc", "description": "Paper cần đọc"}}`. Khi thiếu bản dịch, Hub dùng name/description gốc. Trong iframe, `mynas.lang` có ngay khi script chạy. `mynas.onTheme(({dark, vars}) => …)` nhận bảng màu hiện tại và các thay đổi, trả về hàm ngừng theo dõi. Route trả text/plain thì `mynas.api()` trả chuỗi.

Với quyền net, khai `"hosts": ["export.arxiv.org"]` để giới hạn kết nối theo đúng tên miền, kể cả khi phân giải DNS. Không dùng ký tự đại diện, URL hay địa chỉ IP. Danh sách rỗng chặn mọi đích. Thiếu hosts nghĩa là mọi trang công khai. Dùng `dns.lookup` nếu cần tra địa chỉ; trình phân giải DNS tuỳ chỉnh không được hỗ trợ. Trên Node 22, rào này nằm trong tiến trình plugin, không phải cách ly mạng của hệ điều hành.

`mynas plugin check` chạy với bản sao tạm của examples/workspace, dữ liệu riêng tạm và không cấp quyền net. UI mới dùng script ngoài. UI cũ có script nội tuyến dùng CSP tương thích và được đánh dấu khi xem mã.

Chợ có thể ghim thêm `sha256` (hashDir của thư mục plugin). Sai mã băm thì Hub từ chối tải. Tạo danh sách không cần mạng: `node research-hub/tools/registry.mjs <repo-cục-bộ> <commit> [chủ/repo]`. Công cụ đọc các file đã commit. Nhãn tác giả dựa trên nguồn tải và mã băm. Chỉ repo maihathm/wishbench-plugins qua chợ mặc định mới có nhãn của nhóm phát triển. Chủ Hub vẫn phải tự duyệt. Sổ nguồn cũ không có mã băm cần tải lại và duyệt trước khi nhận nhãn tác giả. Plugin cũ có file nhị phân cần xem lại một lần do cách băm mới phân tách độ dài file. Nút xem bản cập nhật tải đề xuất mới. Gỡ tiện ích chuyển mã vào .trash và giữ dữ liệu riêng. Khôi phục trả lại mã ở trạng thái tắt.

## Chia sẻ qua chợ plugin

Hub đọc chợ mặc định ở `registry/plugins.json` của repo Wishbench (thêm chợ khác bằng `HUB_PLUGIN_MARKETS`, `off` để tắt). Muốn đưa plugin lên: đặt plugin trong một repo GitHub công khai rồi mở pull request thêm một mục vào `registry/plugins.json`, ghim đúng một commit (xem [registry/README.md](../registry/README.md)).

**Chợ không kiểm duyệt gì.** Mọi plugin từ chợ mang nhãn *Chợ không thẩm định mã nguồn* trên Hub, cả trước lẫn sau khi bật. Bấm *Tải về Chờ duyệt* chỉ tải đúng commit đã ghim, kiểm tra (không symlink, tối đa 200 file và 2 MB, `plugin.json` hợp lệ, quyền khớp với chợ) rồi đặt vào `plugins/_proposed/<id>/`. Chưa có gì chạy cho tới khi chủ Hub đọc mã và bấm duyệt. Nguồn bản chờ duyệt nằm trong `plugin-sources.json`; khi duyệt, Hub lưu nguồn của đúng mã băm vào `plugins-approved.json`. Hai sổ đều nằm ngoài workspace.

## Skill viết plugin (cách code)

Skill là một file Markdown mô tả **cách code** mà agent phải theo khi viết hoặc sửa plugin. Trên trang Tiện ích, ô *Cách code* cho chọn skill. Nội dung skill được gửi kèm lời giao việc cho agent, và Hub nhớ lựa chọn của bạn.

| Skill có sẵn | Dùng khi |
|---|---|
| `chuan` Chuẩn | Mặc định: tách logic khỏi đọc/ghi, test phần chính, ít quyền |
| `pdca-hop-dong` PDCA + hợp đồng | Muốn kỹ: requirement đánh số, phân rã, hàm thuần + Result, Design by Contract, vòng PLAN → DO → CHECK → ACT, transaction/migration/undo khi ghi dữ liệu, test biên và test API |
| `nhanh` Nhanh (bản thử) | Thử ý tưởng, chấp nhận mã sơ sài |

- **Xem:** bấm *Xem* để đọc nội dung trước khi chọn.
- **Tuỳ biến:** bấm *Tuỳ biến* để chép skill đang chọn ra `skills/plugin/<id>-cua-toi.md` trong workspace, rồi sửa trên trang Tệp. Bản gốc vẫn giữ nguyên.
- **Tự viết:** thả bất kỳ file `.md` nào vào `skills/plugin/` (ví dụ ghi chú phương pháp code của môn học). Front matter tùy chọn:

```markdown
---
name: Cách code của môn X
description: Một dòng mô tả hiện cạnh ô chọn
---
Nội dung agent phải làm theo…
```

Skill có sẵn nằm ở `apps/research-hub/skills/plugin/`. File trong `skills/plugin/` trùng id sẽ thay skill có sẵn. Mỗi skill tối đa 20 000 ký tự.

