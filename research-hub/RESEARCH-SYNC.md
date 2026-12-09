# Nối pipeline nghiên cứu với Wishbench

Server chạy pipeline tự đẩy kết quả sang PC lab. Wishbench đọc rồi hiện ở trang **Nghiên cứu**, thẻ **Pipeline nghiên cứu** ở Tổng quan và nhật ký **Hoạt động**.

```
server pipeline                                   PC lab (Wishbench)
supervisor ghi export/status.json  ──rsync/SSH──▶  research/<tên>/status.json
             export/docs/*.md                      research/<tên>/docs/*.md
             export/papers.json                    research/<tên>/papers.json
                                                    └─ Hub đọc mỗi phút, ghi thay đổi vào activity.log
```

- **Một chiều, chỉ ghi.** Khóa SSH của server bị ép chạy `rrsync -wo -no-del -munge research/<tên>/`. Nó không có shell và không đọc được gì trên PC lab. Nó không xóa được file, và cũng không ghi được ra ngoài thư mục đó.
- **Hub coi dữ liệu là không tin cậy.** Hub bỏ qua symlink, giới hạn kích thước file, escape mọi chữ và chỉ giữ link `http(s)`.
- **Agent trong Hub chỉ đọc `research/`.** Với Claude, các lệnh `Edit` và `Write` vào đó bị chặn. Với Antigravity, guard chặn ghi. Với Codex, luật nằm trong `CLAUDE.md`.

## Cách nhanh: đẩy qua HTTPS bằng tên và mật khẩu (đang dùng)

Server pipeline chỉ cần `curl` ra internet: không cần Tailscale, LAN hay khóa SSH. PC lab mở thêm **một đường dẫn** `/ingest` trên Funnel cổng 10000, trỏ tới dịch vụ `mynas-ingest` (`apps/ingest/server.js`, cổng 127.0.0.1:8789).

Dịch vụ nhận được giữ nhỏ nhất có thể:
- Chỉ nhận `PUT` các file `status.json`, `papers.json`, `docs/*.md`, `pdf/*.pdf`, `paper-notes/*.md`, và cho server lấy góp ý (`GET <tên>/inbox`, `POST <tên>/inbox/ack`). Không đọc file nào khác, không liệt kê, không xóa.
- Mỗi tài khoản chỉ ghi được vào `research/<tên>/` cùng tên.
- JSON phải hợp lệ. Giới hạn kích thước: 10 MB cho status, 80 MB cho papers, 4 MB cho mỗi doc.
- Ghi ra file tạm rồi đổi tên, không bao giờ ghi xuyên qua symlink.
- Mật khẩu ngẫu nhiên 192 bit, lưu dạng scrypt ở `~/.config/mynas-ingest/users.json`, ngoài Wishbench nên agent không đọc được.
- Một IP sai 10 lần trong 15 phút bị khóa 15 phút.

**Trên PC lab (một lần):**

```bash
tailscale funnel --bg --https=10000 --set-path=/ingest http://127.0.0.1:8789
```
```bash
node $MYNAS_ROOT/apps/ingest/server.js add lab
```

(`$MYNAS_ROOT` là thư mục Wishbench của bạn; dịch vụ ingest ghi vào `research/` dưới `HUB_ROOT`.)

Lệnh `add` in mật khẩu **một lần**. Đổi mật khẩu thì chạy lại `add lab`, thu hồi thì chạy `remove lab`.

**Trên server pipeline:** chép `apps/tools/research/push-https.sh` vào `~/bin/`, rồi tạo `~/.mynas-netrc` với quyền `chmod 600`:

```
machine <máy>.<tailnet>.ts.net login lab password <mật khẩu>
```

Script cần biến `MYNAS_URL` (địa chỉ Funnel của ingest); thiếu thì dừng với thông báo lỗi. Chạy thử:

```bash
export MYNAS_URL=https://<máy>.<tailnet>.ts.net:10000/ingest
~/bin/push-https.sh /đường/dẫn/pipeline/export lab
```

Rồi thêm vào cron để đẩy 5 phút một lần (đặt `MYNAS_URL` ở đầu crontab):

```
MYNAS_URL=https://<máy>.<tailnet>.ts.net:10000/ingest
*/5 * * * * $HOME/bin/push-https.sh /đường/dẫn/pipeline/export lab >> $HOME/mynas-push.log 2>&1
```

`status.json` lần nào cũng được gửi. `papers.json` và các doc chỉ được gửi khi đổi so với lần đẩy trước.

Các cách bên dưới (rsync qua SSH, theo LAN hoặc Tailscale) vẫn dùng được nếu sau này muốn đóng `/ingest`. Lệnh đóng:

```bash
tailscale funnel --https=10000 --set-path=/ingest off
```

## Cách qua SSH

## 1. Đường mạng

Server pipeline phải SSH được tới PC lab, theo một trong hai cách:

- **Tailscale (khuyên dùng):** cài Tailscale trên server và đăng nhập cùng tài khoản. Địa chỉ đích là `<user>@<máy>.<tailnet>.ts.net`.
- **Mạng LAN của lab:** đích là `<user>@<IP LAN của PC lab>`, cổng 22, với `sshd` bật đăng nhập bằng khóa. Nếu IP do DHCP cấp, nhờ quản trị lab giữ cố định. Khi IP đổi, cron sẽ đẩy lỗi và Hub cảnh báo sau 2 giờ; lúc đó chỉ cần sửa IP trong crontab.

### Chỉ cho container của pipeline vào tailnet

Không cần cài gì lên máy host, không cần root hay `/dev/net/tun`. `tailscaled` chạy ở chế độ userspace bên trong container, và chỉ tiến trình nào chủ động gọi qua nó (ở đây là ssh) mới đi vào tailnet.

1. **Tạo auth key có tag** ở trang admin Tailscale (Settings → Keys): *Reusable* tắt, *Ephemeral* tắt, *Pre-approved* bật, *Tags* là `tag:pipeline`. Node có tag sẽ không hết hạn khóa và chỉ có những quyền mà ACL cho.
2. **Sửa ACL** (Access controls). Chỉ thay phần `acls`/`grants`; **giữ nguyên `nodeAttrs` có `funnel`**, nếu không link chia sẻ ở cổng 10000 sẽ ngừng chạy:
   ```jsonc
   "tagOwners": { "tag:pipeline": ["autogroup:admin"] },
   "hosts": { "pclab": "<IP Tailscale của PC lab, 100.x.y.z>" },
   "grants": [
     // Thiết bị của bạn vẫn vào được mọi thứ như trước.
     { "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
     // Container pipeline chỉ được SSH tới PC lab; không vào được Hub, Nextcloud hay điện thoại.
     { "src": ["tag:pipeline"], "dst": ["pclab"], "ip": ["tcp:22"] }
   ]
   ```
3. **Trong container**, dùng bản tĩnh từ pkgs.tailscale.com, không cần quyền root:
   ```bash
   mkdir -p ~/.tailscale ~/bin && cd ~/.tailscale
   curl -fsSL https://pkgs.tailscale.com/stable/tailscale_latest_amd64.tgz | tar xz --strip-components=1
   ```
   ```bash
   nohup ~/.tailscale/tailscaled --tun=userspace-networking --statedir=$HOME/.tailscale/state --socket=$HOME/.tailscale/tailscaled.sock > ~/.tailscale/log 2>&1 &
   ```
   ```bash
   ~/.tailscale/tailscale --socket=$HOME/.tailscale/tailscaled.sock up --authkey=tskey-auth-... --hostname=pipeline
   ```
   `statedir` phải nằm trên ổ còn lại sau khi container khởi động lại. Để `tailscaled` tự chạy lại, thêm dòng `@reboot` trong crontab hoặc đặt nó vào entrypoint của container.
4. **Đẩy bằng tailnet.** Gọi `allow-key.sh` với IP Tailscale của container (xem bằng `tailscale ip -4`) làm tham số thứ ba. Trong cron:
   ```
   */5 * * * * MYNAS_SSH_OPTS='-o ProxyCommand="$HOME/.tailscale/tailscale --socket=$HOME/.tailscale/tailscaled.sock nc \%h \%p"' $HOME/bin/mynas-push.sh /đường/dẫn/export <user>@<máy> >> $HOME/mynas-push.log 2>&1
   ```
   Trong crontab, ký tự `%` phải viết thành `\%`. Khi chạy tay trong shell thì viết `%h %p` bình thường.

## 2. Trên server pipeline: tạo khóa riêng

```bash
ssh-keygen -t ed25519 -N '' -C mynas-push -f ~/.ssh/mynas_push
```
```bash
cat ~/.ssh/mynas_push.pub
```

## 3. Trên PC lab: cho phép khóa đó

Thay `lab` bằng tên ngắn cho pipeline. Tên này thành thư mục `research/lab/` và đường dẫn `#/research/lab`. Tham số thứ ba là IP của server; nó không bắt buộc, nhưng khi có thì khóa chỉ dùng được từ IP đó.

```bash
$MYNAS_ROOT/apps/tools/research/allow-key.sh lab 'ssh-ed25519 AAAA... mynas-push'
```

Script tự suy thư mục Wishbench từ vị trí của nó (`<workspace>/apps/tools/research/`); nếu `apps/` nằm chỗ khác thì đặt `MYNAS_ROOT=<workspace>`.

Script sao lưu `~/.ssh/authorized_keys` trước khi thêm một dòng dạng:

```
command="/usr/bin/rrsync -wo -no-del -munge <workspace>/research/lab",restrict ssh-ed25519 AAAA... mynas-push
```

Muốn thu hồi thì xóa dòng đó khỏi `~/.ssh/authorized_keys`.

## 4. Trên server: chép script đẩy, chạy thử, rồi cài cron

Chép `apps/tools/research/push.sh` sang server, ví dụ vào `~/bin/mynas-push.sh`. Chạy thử với thư mục xuất của pipeline:

```bash
~/bin/mynas-push.sh /đường/dẫn/pipeline/export <user>@<máy-pc-lab>
```

Lần đầu, SSH sẽ hỏi xác nhận host key. Sau đó cài cron đẩy 5 phút một lần (`crontab -e`):

```
*/5 * * * * $HOME/bin/mynas-push.sh /đường/dẫn/pipeline/export <user>@<máy-pc-lab> >> $HOME/mynas-push.log 2>&1
```

`push.sh` kiểm tra `status.json` là JSON hợp lệ rồi mới gửi. Nó chỉ gửi `status.json`, `papers.json` và `docs/*.md`, không gửi symlink và không gửi file lớn hơn 80 MB. Nếu Hub hơn 2 giờ không nhận được bản mới, trang sẽ hiện cảnh báo.

## 5. Định dạng `status.json` (schema 1)

Xem ví dụ đầy đủ ở `apps/tools/research/status.example.json`. Mọi trường đều không bắt buộc; trường lạ bị bỏ qua.

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `name` | chuỗi | Tên pipeline hiện trên Hub |
| `updated` | ISO 8601 có múi giờ | Lúc supervisor viết file |
| `state` | `{level: ok\|warn\|bad, text}` | Một dòng "bây giờ" |
| `summary` | markdown | Tóm tắt ngắn |
| `blockers[]` | `{id, who, title, detail}` | Việc đang chặn. `who`: `me` (bạn), `gpu`, `codex`, `claude`, `lab`, `nas`. Nên có `id` cố định để nút **Đã xong** trên Hub trỏ đúng việc |
| `questions[]` | `{id, title, detail, options[], default}` | Câu hỏi chờ người dùng chọn. Hub hiện mỗi lựa chọn thành một nút, thêm nút "Khác…" để gõ tự do. Tối đa 20 câu, 8 lựa chọn. Bỏ câu hỏi khỏi danh sách sau khi đã xử lý câu trả lời |
| `milestones[]` | `{what, at, note}` | Mốc sắp tới, Hub đếm ngược |
| `stats[]` | `{label, value}` | Vài con số tổng |
| `lanes[]` | `{lane, account, idea, title, stage 0–5, now, next}` | `stage`: 0 Seed, 1 B0, 2 Prereg, 3 Confirm, 4 Final, 5 Kết luận |
| `ideas[]` | `{id, at, status, title, idea, result, cost}` | `status`: `run`, `pos`, `kill`, `stop`, `hold`. `cost` không bắt buộc: `{gpu_h, cpu_h, colab_cu, claude, codex}` (hai trường cuối là số lượt builder) |
| `timeline[]` | `{at, kind, title, text}` | `kind`: `res` (kết quả), `quota`, `nas`, `user`, hoặc rỗng |
| `charts[]` | `{title, unit, lower_better, labels[], series[{name, values[]}], note}` | Biểu đồ cột nhóm: tối đa 8 biểu đồ, 4 chuỗi, 24 nhãn |
| `sections[]` | `{title, markdown}` | Mục văn bản tự do, ví dụ "Vì sao phần lớn idea dừng" |
| `replies[]` | `{to, at, text}` | Trả lời góp ý: `to` là `id` của góp ý lấy từ inbox |

`papers.json` là một mảng `{id, title, authors, year, area, venue, summary, limits, code, url, verified, ideas[]}`, dùng cho tab Paper. Hub lọc phía server nên file lớn vẫn mở nhanh trên điện thoại.

`docs/*.md` là các tài liệu như `FINDINGS.md` và `IDEAS.md`, hiện ở tab Tài liệu. Thư mục phẳng, không có thư mục con. Tài liệu của một idea đặt tên `I10-DECISION_26.md`; Hub tự gom theo mã idea và gắn link vào thẻ idea.

`paper-notes/<id>.md` (mỗi file tối đa 1 MB) là note đầy đủ của một paper, `<id>` trùng `id` trong `papers.json` (ví dụ `paper-notes/2401.02051.md`). Thẻ paper trên Hub có nút **Xem note đầy đủ** khi file tồn tại. `papers.json` chỉ nên giữ tóm tắt ngắn.

Biểu đồ phễu Seed → B0 → Prereg → Confirm → Kết luận không cần trường riêng: gửi như một mục trong `charts[]` với `labels` là các bước và một chuỗi số idea.

Hub sắp tài liệu theo số tự nhiên, nên `I10-DECISION_2.md` đứng trước `I10-DECISION_10.md` và thẻ idea hiện đủ chuỗi DECISION theo thứ tự.

`pdf/*.pdf` (mỗi file tối đa 60 MB) là bản thảo hoặc báo cáo, ví dụ `pdf/I12-main.pdf`. Hub cho mở ngay trên trình duyệt.

## Góp ý từ Hub cho researcher

Ở tab **Góp ý cho researcher**, hoặc nút **Góp ý** trên từng idea, người dùng gửi đề xuất, câu hỏi hoặc thông tin cho pipeline. Server lấy góp ý về bằng `apps/tools/research/pull-inbox.sh`, dùng chung tài khoản và `~/.mynas-netrc` với lệnh đẩy:

```
*/5 * * * * $HOME/bin/pull-inbox.sh /đường/dẫn/pipeline/mynas_inbox lab >> $HOME/mynas-push.log 2>&1
```

- Mỗi góp ý thành một file `mynas_inbox/<id>.json` dạng `{id, at, kind, idea, text, ref}`. `ref` chỉ có khi cần:

| `kind` | Nghĩa | `ref` |
|---|---|---|
| `suggest`, `question`, `info`, `priority` | Góp ý tự do | có thể có `{pdf, page}` khi góp ý gắn một trang bản thảo |
| `answer` | Người dùng trả lời một mục trong `questions[]` | `{question, choice}` |
| `done` | Người dùng báo một blocker đã xong | `{blocker}` (là `id` của blocker) |
| `read` | Nhờ đọc một paper mới | `{url}` |
| `seed` | Gợi ý tạo idea từ một paper trong thư viện | `{paper}` (là `id` trong `papers.json`) |

- Sau khi tải về, script báo Hub "đã nhận".
- Researcher tự quyết định làm theo hay không, rồi trả lời bằng mục `replies` trong `status.json`. Hub hiện câu trả lời dưới góp ý và ghi vào Hoạt động.

Hub ghi vào `activity.log` dưới tên `pipeline:<tên>` khi có idea mới, khi idea đổi trạng thái, khi có sự kiện `kind: res` mới, khi có câu hỏi mới, hoặc blocker mới với `who: me`. Mỗi lần ghi tối đa 8 dòng.

## 6. Lời nhắn cho supervisor trên server

Dán đoạn này vào hướng dẫn của supervisor (CLAUDE.md hoặc AGENTS.md của pipeline):

> Sau mỗi lần kiểm tra định kỳ, cập nhật `export/status.json` theo schema 1 trong `RESEARCH-SYNC.md`: trạng thái, việc đang chặn, mốc sắp tới, mỗi lane đang ở idea và bước nào, toàn bộ idea kèm kết luận, và các sự kiện mới vào `timeline`. Ghi vào file tạm rồi đổi tên để file không bao giờ dở dang. Chép `FINDINGS.md` và `IDEAS.md` vào `export/docs/`. Khi thư viện note thay đổi, xuất lại `export/papers.json` và các note đầy đủ vào `export/paper-notes/<id>.md`. Cần người dùng quyết định thì thêm vào `questions[]` thay vì chờ. Đọc `mynas_inbox/*.json`: `answer` và `done` là quyết định của người dùng, xử lý rồi trả lời trong `replies`. Không đưa token, mật khẩu, tên tài khoản đăng nhập hay đường dẫn credential vào thư mục export.
