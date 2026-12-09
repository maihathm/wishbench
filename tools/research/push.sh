#!/bin/sh
# Chạy TRÊN SERVER PIPELINE. Đẩy thư mục xuất kết quả sang Wishbench trên PC lab.
#   push.sh <thư-mục-xuất> <user@máy-pc-lab>
# Thư mục xuất chứa: status.json (bắt buộc), docs/*.md, papers.json (tùy chọn).
# Khóa SSH: ~/.ssh/mynas_push (đổi bằng MYNAS_KEY). Tùy chọn ssh thêm: MYNAS_SSH_OPTS
# (ví dụ đi qua tailscaled chạy userspace trong container: -o ProxyCommand="tailscale --socket=$HOME/.tailscale/tailscaled.sock nc %h %p"). Phía PC lab, khóa này chỉ ghi được vào research/<tên>/.
set -eu
SRC=${1:?Thiếu thư mục xuất}
DEST=${2:?Thiếu user@máy-pc-lab}
KEY=${MYNAS_KEY:-$HOME/.ssh/mynas_push}
OPTS=${MYNAS_SSH_OPTS:-}
[ -f "$SRC/status.json" ] || { echo "Không thấy $SRC/status.json" >&2; exit 1; }
# Kiểm tra JSON trước khi gửi, để Hub không nhận bản hỏng.
python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$SRC/status.json"
# Chỉ gửi đúng các file cần; không gửi symlink, không gửi file > 80 MB.
exec rsync -rtz --no-links --chmod=D755,F644 --max-size=80m --timeout=120 \
  -e "ssh -i $KEY -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 $OPTS" \
  --include=/status.json --include=/papers.json --include=/docs/ --include='/docs/*.md' --exclude='*' \
  "$SRC/" "$DEST:"
