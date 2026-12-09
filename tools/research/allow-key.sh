#!/bin/sh
# Chạy TRÊN PC LAB (người dùng tự chạy). Cho một khóa SSH của server pipeline quyền
# CHỈ GHI vào Wishbench/research/<tên>/ qua rrsync: không có shell, không xóa file, không đọc được gì.
#   allow-key.sh <tên> '<nội dung file mynas_push.pub>' [IP server]
set -eu
NAME=${1:?Thiếu tên (chữ thường, số, gạch nối)}
KEY=${2:?Thiếu public key}
FROM=${3:-}
# Thư mục Wishbench: MYNAS_ROOT nếu có, không thì suy từ vị trí script (<workspace>/apps/tools/research/).
ROOT=${MYNAS_ROOT:-$(cd "$(dirname "$0")/../../.." && pwd -P)}
[ -f "$ROOT/CLAUDE.md" ] || { echo "Không thấy $ROOT/CLAUDE.md. Đặt MYNAS_ROOT=<thư mục Wishbench>" >&2; exit 1; }
echo "$NAME" | grep -Eq '^[a-z0-9][a-z0-9-]{0,40}$' || { echo "Tên chỉ gồm a-z, 0-9, -" >&2; exit 1; }
echo "$KEY" | grep -Eq '^ssh-ed25519 [A-Za-z0-9+/]+=*( [A-Za-z0-9@._-]*)?$' || { echo "Cần đúng một dòng public key ssh-ed25519" >&2; exit 1; }
[ -z "$FROM" ] || echo "$FROM" | grep -Eq '^[0-9a-fA-F.:/,]+$' || { echo "IP không hợp lệ" >&2; exit 1; }
DIR="$ROOT/research/$NAME"
mkdir -p "$DIR"
AUTH="$HOME/.ssh/authorized_keys"
BODY=$(echo "$KEY" | cut -d' ' -f2)
if grep -qF "$BODY" "$AUTH" 2>/dev/null; then echo "Khóa này đã có trong $AUTH, không thêm lại."; exit 0; fi
OPTS="command=\"/usr/bin/rrsync -wo -no-del -munge $DIR\",restrict"
[ -n "$FROM" ] && OPTS="from=\"$FROM\",$OPTS"
cp "$AUTH" "$AUTH.bak-$(date +%Y%m%d%H%M%S)" 2>/dev/null || true
printf '%s %s\n' "$OPTS" "$KEY" >> "$AUTH"
chmod 600 "$AUTH"
echo "Đã cho phép. Khóa chỉ ghi được vào $DIR"
