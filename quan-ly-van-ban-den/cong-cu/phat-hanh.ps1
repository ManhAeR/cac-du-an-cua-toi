# Phát hành một phiên bản: tăng số -> dựng exe -> chạy mọi bộ kiểm thử -> đóng gói, ký -> commit, push -> đăng lên GitHub Releases.
# Sai ở bước nào thì dừng ở đó, chưa đăng gì. Máy chủ đang dùng phần mềm tự thấy bản mới trong vòng 6 giờ.
#   powershell -ExecutionPolicy Bypass -File cong-cu\phat-hanh.ps1 -LoiNhan "Noi dung commit" -GhiChu "- Nội dung hiện cho quản trị viên"
#   -Thu: chỉ tới hết bước đóng gói (không commit, không push, không đăng)
# Hai loại bản đăng (kho mã chứa nhiều dự án nên có tiền tố riêng):  qlvb-v<phiên bản> = gói .zip;  qlvb-moi-nhat = phien-ban.json và
# quan-ly-van-ban-den-moi-nhat.zip của bản mới nhất (tên cố định). Trang https://manh.info.vn/update-qlvb in trong phần mềm tự lấy gói qlvb-v… mới nhất
param([Parameter(Mandatory)][string]$LoiNhan, [Parameter(Mandatory)][string]$GhiChu, [switch]$Thu)
$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$goc = Split-Path $PSScriptRoot; Set-Location -LiteralPath $goc; $exe = Join-Path $goc 'Quản lý văn bản đến.exe'
function Buoc([string]$t) { Write-Host "`n>> $t" -ForegroundColor Cyan }
function Dung([string]$t) { Write-Host "DỪNG: $t" -ForegroundColor Red; exit 1 }
$sh = (Resolve-Path (Join-Path (git --exec-path) '..\..\..\bin\sh.exe')).Path

Buoc 'Kiểm tra trước'
if (-not ((& "$PSScriptRoot\tao-khoa.ps1") -and [IO.File]::ReadAllText("$goc\src\KhoaCapNhat.cs").Contains((& "$PSScriptRoot\tao-khoa.ps1")))) { Dung 'khóa ký trên máy này không khớp src\KhoaCapNhat.cs, máy chủ đang dùng sẽ không nhận bản này' }
if ((git branch --show-current) -ne 'main') { Dung 'không ở nhánh main' }
git fetch -q origin; if ($LASTEXITCODE) { Dung 'không kết nối được GitHub' }
if ([int](git rev-list --count 'HEAD..origin/main')) { Dung 'GitHub có commit mới hơn, hãy git pull trước' }
cmd /c 'gh auth status >nul 2>&1'; if ($LASTEXITCODE) { Dung 'gh chưa đăng nhập' }
if (Get-Process | Where-Object { $_.Path -eq $exe }) { Dung 'máy chủ đang chạy từ thư mục này, hãy tắt trước' }

Buoc 'Tăng phiên bản, dựng exe'
& $sh cong-cu/tang-phien-ban.sh; if ($LASTEXITCODE) { Dung 'không tăng được phiên bản' }
cmd /c 'src\build.bat < nul' | Out-Null
$pb = ([version][Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion).ToString(3)
if (-not [IO.File]::ReadAllText("$goc\src\PhienBan.cs").Contains("`"$pb`"")) { Dung 'dựng exe không thành công (chạy src\build.bat để xem lỗi)' }

Buoc "Kiểm thử bản $pb (khoảng 3 phút)"
$ps = 'powershell -NoProfile -ExecutionPolicy Bypass -File cong-cu\kiem-thu\'
$ds = foreach ($l in "${ps}chay-kiem-thu.ps1", "${ps}kiem-tra-cua-so.ps1", "${ps}kiem-tra-cap-nhat.ps1", 'node cong-cu\kiem-thu\kiem-tra-giao-dien.js', 'node cong-cu\kiem-thu\kiem-tra-qr.js', "`"$sh`" cong-cu/kiem-thu/kiem-tra-phien-ban.sh", 'node cong-cu\kiem-thu\kiem-tra-cong-cu.js') {
  $psi = New-Object Diagnostics.ProcessStartInfo 'cmd.exe', "/c `"chcp 65001 >nul & $l 2>&1`""; $psi.WorkingDirectory = $goc
  $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
  $p = [Diagnostics.Process]::Start($psi); @{ p = $p; ra = $p.StandardOutput.ReadToEndAsync(); l = ($l -split '[\\/]')[-1] }
}
$loi = $false
foreach ($d in $ds) { $d.p.WaitForExit(); if ($d.p.ExitCode) { $loi = $true; Write-Host $d.ra.Result }; Write-Host "  $(if ($d.p.ExitCode) { 'SAI' } else { 'ĐẠT' })  $($d.l)" }
if ($loi) { Dung 'có bộ kiểm thử không đạt' }

Buoc 'Đóng gói và ký'
$ra = Join-Path $env:TEMP "qlvb-phat-hanh-$pb"; $zip = & "$PSScriptRoot\dong-goi.ps1" -Exe $exe -Goc $goc -Ra $ra -GhiChu $GhiChu
Write-Host "$zip ($([math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 2)) MB)"
if ($Thu) { Write-Host "`nChạy thử xong, chưa commit và chưa đăng gì."; exit 0 }

Buoc 'Commit, push'
git add -A .
if (git diff --cached --name-only | Select-String '/data/|\.exe$|\.db$|khoa-ky') { git reset -q; Dung 'có tệp dữ liệu / exe / khóa trong lần commit' }
$tm = Join-Path $ra 'loi-nhan.txt'; [IO.File]::WriteAllText($tm, $LoiNhan)
git commit -q -F $tm; if ($LASTEXITCODE) { Dung 'commit không thành công' }
git push -q origin main; if ($LASTEXITCODE) { Dung 'push không thành công (đã commit; sửa xong thì push rồi đăng gói bằng tay)' }

Buoc 'Đăng lên GitHub'
$gc = Join-Path $ra 'ghi-chu.txt'; [IO.File]::WriteAllText($gc, $GhiChu)
# --latest=false: nhãn Latest của kho dành cho trang chung tat-ca-phan-mem
gh release create "qlvb-v$pb" $zip --latest=false --target (git rev-parse HEAD) --title "Quản lý văn bản đến $pb" --notes-file $gc; if ($LASTEXITCODE) { Dung 'không đăng được gói' }
cmd /c 'gh release view qlvb-moi-nhat >nul 2>&1'
if ($LASTEXITCODE) { gh release create qlvb-moi-nhat --latest=false --title 'Quản lý văn bản đến – thông tin bản mới nhất' --notes 'Phần mềm tự đọc tệp phien-ban.json ở đây để biết có bản mới. Tải phần mềm ở các bản qlvb-v….' }
$co = "$ra\quan-ly-van-ban-den-moi-nhat.zip"; Copy-Item -LiteralPath $zip $co
gh release upload qlvb-moi-nhat $co --clobber; if ($LASTEXITCODE) { Dung "không đăng được gói cho đường dẫn tải cố định: chạy lại gh release upload cho $co rồi phien-ban.json" }
# đăng sau cùng: máy chủ thấy số mới thì gói đã có sẵn để tải
gh release upload qlvb-moi-nhat "$ra\phien-ban.json" --clobber; if ($LASTEXITCODE) { Dung 'không đăng được thông tin phiên bản: chạy lại lệnh gh release upload' }
# đường dẫn tải cố định: tải thử, phải ra đúng gói vừa đăng (https://manh.info.vn/update-qlvb là trang giới thiệu có nút tải, không phải tệp .zip)
$url = 'https://github.com/ManhAeR/cac-du-an-cua-toi/releases/download/qlvb-moi-nhat/quan-ly-van-ban-den-moi-nhat.zip'
$tai = "$ra\tai-thu.zip"; curl.exe -sfL -m 120 -o $tai $url
if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $tai).Hash -ne (Get-FileHash -LiteralPath $zip).Hash) { Write-Host "CHÚ Ý: $url chưa tải về đúng bản này" -ForegroundColor Yellow }
# máy chủ chạy từ chính thư mục này: trang Giới thiệu đọc được lần cập nhật gần nhất, máy trạm lấy được exe mới
Copy-Item -LiteralPath "$ra\phien-ban.json" $goc
Write-Host "`nĐã phát hành $pb." -ForegroundColor Green
