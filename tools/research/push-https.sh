#!/bin/sh
# Chạy TRÊN SERVER PIPELINE. Đẩy thư mục xuất sang Wishbench qua HTTPS (không cần Tailscale hay LAN).
#   MYNAS_URL=https://<máy>.<tailnet>.ts.net:10000/ingest push-https.sh <thư-mục-xuất> <tên>
# MYNAS_URL là bắt buộc: địa chỉ Funnel của dịch vụ ingest trên PC chạy Wishbench.
# Mật khẩu nằm trong ~/.mynas-netrc (chmod 600, đổi bằng MYNAS_NETRC), không ghi trên dòng lệnh để `ps` không thấy:
#   machine <máy>.<tailnet>.ts.net login <tên> password <mật khẩu>
# Chỉ gửi file đã đổi kể từ lần đẩy trước (so mtime với ~/.mynas-push-<tên>.stamp).
set -eu
SRC=${1:?Thiếu thư mục xuất}
NAME=${2:?Thiếu tên pipeline}
URL=${MYNAS_URL:?Thiếu biến MYNAS_URL, ví dụ https://<máy>.<tailnet>.ts.net:10000/ingest}
NETRC=${MYNAS_NETRC:-$HOME/.mynas-netrc}
STAMP=$HOME/.mynas-push-$NAME.stamp
[ -f "$SRC/status.json" ] || { echo "Không thấy $SRC/status.json" >&2; exit 1; }
python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$SRC/status.json"
NEW=$HOME/.mynas-push-$NAME.new
touch "$NEW"
cd "$SRC"
for f in status.json papers.json docs/*.md pdf/*.pdf paper-notes/*.md; do
  [ -f "$f" ] && [ ! -L "$f" ] || continue
  if [ -f "$STAMP" ] && [ ! "$f" -nt "$STAMP" ] && [ "$f" != status.json ]; then continue; fi
  curl -fsS --retry 3 --max-time 300 --netrc-file "$NETRC" -T "$f" "$URL/$NAME/$f" >/dev/null
done
mv "$NEW" "$STAMP"
