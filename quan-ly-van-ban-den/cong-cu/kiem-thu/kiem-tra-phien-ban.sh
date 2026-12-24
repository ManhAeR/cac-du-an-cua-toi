#!/bin/sh
# Kiểm tra bộ tăng phiên bản (cong-cu/tang-phien-ban.sh) trên một kho git tạm. Chạy: sh cong-cu/kiem-thu/kiem-tra-phien-ban.sh
goc=$(cd "$(dirname "$0")/../.." && pwd); tam=$(mktemp -d) || exit 1; trap 'rm -rf "$tam"' EXIT
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
da="$tam/quan-ly-van-ban-den"; mkdir -p "$da/src" "$da/cong-cu" "$tam/khac"
cp "$goc/src/PhienBan.cs" "$da/src/" && cp "$goc/cong-cu/tang-phien-ban.sh" "$goc/cong-cu/pre-commit" "$da/cong-cu/" || exit 1
cd "$tam" && git init -q . && git config user.name t && git config user.email t@t && git config core.autocrlf false
cp "$da/cong-cu/pre-commit" .git/hooks/pre-commit; chmod +x .git/hooks/pre-commit
sai=0
so() { git show HEAD:quan-ly-van-ban-den/src/PhienBan.cs | sed -n 's/.*AssemblyVersion("\([0-9.]*\)").*/\1/p'; }
dat() { sed "s/AssemblyVersion(\"[0-9.]*\")/AssemblyVersion(\"$1\")/" "$da/src/PhienBan.cs" > x && mv x "$da/src/PhienBan.cs"; }
sua() { echo "$1" >> "$1"; git add "$1"; git commit -qm t >/dev/null 2>&1; }
kt() { if [ "$2" = "$3" ]; then echo "  ĐẠT  $1"; else echo "  SAI  $1: $2, đúng ra $3"; sai=1; fi; }
dat 1.0.0; git add . && git commit -qm t >/dev/null 2>&1; kt 'commit đầu tiên giữ nguyên' "$(so)" 1.0.0
sua quan-ly-van-ban-den/a; kt 'commit sau tăng 1' "$(so)" 1.0.1
sua khac/a; kt 'commit của dự án khác không tăng' "$(so)" 1.0.1
sh "$da/cong-cu/tang-phien-ban.sh" >/dev/null; sh "$da/cong-cu/tang-phien-ban.sh" >/dev/null; sua quan-ly-van-ban-den/a
kt 'đã tăng tay trước khi dựng exe: commit không tăng thêm' "$(so)" 1.0.2
for c in 1.0.9:1.1.0 1.9.9:2.0.0 9.9.9:10.0.0; do dat "${c%:*}"; sua quan-ly-van-ban-den/a; sua quan-ly-van-ban-den/a; kt "sau ${c%:*}" "$(so)" "${c#*:}"; done
echo '<InverseQ>'$(printf 'A%.0s' $(seq 80))'==</InverseQ>' > khac/k.xml; truoc=$(git rev-parse HEAD); git add . ; git commit -qm t >/dev/null 2>&1
kt 'chặn commit có khóa ký bí mật, dù đặt tên gì' "$(git rev-parse HEAD)" "$truoc"; git reset -q; rm khac/k.xml
kt 'không còn tệp nào chưa commit' "$(git status --porcelain)" ''
[ $sai = 0 ] && echo 'TẤT CẢ ĐẠT' || { echo 'CÓ MỤC SAI'; exit 1; }
