#!/bin/sh
# Chạy TRÊN SERVER PIPELINE. Lấy các góp ý người dùng gửi từ Wishbench về thư mục <inbox>,
# mỗi góp ý một file <id>.json {id, at, kind, idea, text}, rồi báo Hub là đã nhận.
#   MYNAS_URL=https://<máy>.<tailnet>.ts.net:10000/ingest pull-inbox.sh <thư-mục-inbox> <tên>
# MYNAS_URL là bắt buộc. Dùng chung ~/.mynas-netrc (đổi bằng MYNAS_NETRC) với push-https.sh. Supervisor đọc <inbox>/ mỗi lần kiểm tra,
# và trả lời bằng mục "replies" trong status.json ({to: <id>, at, text}).
set -eu
INBOX=${1:?Thiếu thư mục inbox}
NAME=${2:?Thiếu tên pipeline}
URL=${MYNAS_URL:?Thiếu biến MYNAS_URL, ví dụ https://<máy>.<tailnet>.ts.net:10000/ingest}
NETRC=${MYNAS_NETRC:-$HOME/.mynas-netrc}
mkdir -p "$INBOX"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
curl -fsS --retry 3 --max-time 60 --netrc-file "$NETRC" "$URL/$NAME/inbox" -o "$TMP"
IDS=$(python3 - "$TMP" "$INBOX" <<'PY'
import json, os, re, sys
msgs = json.load(open(sys.argv[1]))
ids = []
for m in msgs:
    mid = str(m.get('id', ''))
    if not re.fullmatch(r'[a-z0-9-]{4,40}', mid):
        continue
    path = os.path.join(sys.argv[2], mid + '.json')
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    ids.append(mid)
print(json.dumps({'ids': ids}))
PY
)
case "$IDS" in *'[]'*) exit 0;; esac
curl -fsS --retry 3 --max-time 60 --netrc-file "$NETRC" -X POST -H 'Content-Type: application/json' --data "$IDS" "$URL/$NAME/inbox/ack" >/dev/null
