#!/bin/sh
# Tăng số phiên bản trong src/PhienBan.cs, mỗi lần commit một số: 1.0.0, 1.0.1 … 1.0.9, 1.1.0 … 1.9.9, 2.0.0 …
# Chạy TRƯỚC khi dựng exe để exe mang đúng số của lần commit sắp tới. Quên chạy thì hook pre-commit (--hook) tự tăng.
# Số đã khác lần commit trước (đã tăng, hoặc tự đặt tay) thì giữ nguyên, nên chạy nhiều lần không tăng nhiều lần.
cd "$(dirname "$0")/.." || exit 1
if [ "$1" = --hook ] && git grep --cached -lE '<InverseQ>[A-Za-z0-9+/=]{40}' -- :/ >&2; then echo 'DỪNG: tệp trên chứa khóa ký bí mật, không được đưa vào kho mã (git reset để bỏ ra)' >&2; exit 1; fi
if [ "$1" = --hook ]; then git diff --cached --quiet -- . && exit 0; fi   # commit của dự án khác trong cùng kho: không tăng
so() { sed -n 's/.*AssemblyVersion("\([0-9.]*\)").*/\1/p'; }
cu=$(git show HEAD:./src/PhienBan.cs 2>/dev/null | so); nay=$(so < src/PhienBan.cs)
[ -n "$nay" ] || { echo "Không đọc được số phiên bản trong src/PhienBan.cs" >&2; exit 1; }
if [ "$cu" = "$nay" ]; then
  n=$(echo "$nay" | awk -F. '{ n = $1 * 100 + $2 * 10 + $3 + 1; print int(n / 100) "." int(n / 10) % 10 "." n % 10 }')
  sed "s/AssemblyVersion(\"$nay\")/AssemblyVersion(\"$n\")/" src/PhienBan.cs > src/PhienBan.tmp && mv src/PhienBan.tmp src/PhienBan.cs || exit 1
  nay=$n
  [ "$1" = --hook ] && echo "Phiên bản tự tăng lên $nay: chạy lại src/build.bat để tệp exe mang số này." >&2
fi
if [ "$1" = --hook ]; then git add src/PhienBan.cs; else echo "Phiên bản $nay"; fi
