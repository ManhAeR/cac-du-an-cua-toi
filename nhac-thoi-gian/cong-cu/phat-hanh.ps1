# Phát hành một phiên bản: nâng số -> dựng exe và chạy test -> ký -> commit, push -> đăng lên GitHub Releases.
# Sai ở bước nào thì dừng ở đó; chưa đăng gì thì số phiên bản được trả về như cũ.
#   powershell -ExecutionPolicy Bypass -File cong-cu\phat-hanh.ps1 -GhiChu "- Nội dung thay đổi"
#   -Thu: chỉ tới hết bước ký (không commit, không push, không đăng), rồi trả số phiên bản về như cũ
# Mỗi lần phát hành tăng một số: 1.0.2, 1.0.3 ... 1.0.9, 1.1.0 ... Số hiện tại chưa từng phát hành thì giữ nguyên, không cần -GhiChu.
# Bản đăng: thẻ nhac-het-gio gồm phien-ban.json (có chữ ký, phần mềm tự đọc), NhacHetGio-<phiên bản>.exe (phần mềm tự tải khi cập nhật)
# và NhacHetGio-moi-nhat.zip (gói cho máy mới, tên cố định nên đường dẫn tải không đổi).
# Khóa ký dùng chung với quan-ly-van-ban-den (xem cong-cu\tao-khoa.ps1 ở đó); KHÔNG in ra, KHÔNG chép vào kho mã.
param([string]$GhiChu = '', [switch]$Thu, [string]$Khoa = (Join-Path $env:USERPROFILE '.qlvb-khoa\khoa-ky.xml'))
$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8
$goc = Split-Path $PSScriptRoot; Set-Location -LiteralPath $goc
$the = 'nhac-het-gio'
$fTxt = "$goc\phien-ban.txt"; $fCs = "$goc\src\PhienBan.cs"; $bom = New-Object Text.UTF8Encoding $true
$cuTxt = [IO.File]::ReadAllText($fTxt); $cuCs = [IO.File]::ReadAllText($fCs)
function Buoc([string]$t) { Write-Host "`n>> $t" -ForegroundColor Cyan }
function TraSo { [IO.File]::WriteAllText($fTxt, $cuTxt, $bom); [IO.File]::WriteAllText($fCs, $cuCs) }
function Dung([string]$t) { Write-Host "DỪNG: $t" -ForegroundColor Red; exit 1 }

Buoc 'Kiểm tra trước'
$rsa = New-Object Security.Cryptography.RSACryptoServiceProvider; $rsa.PersistKeyInCsp = $false
if (-not (Test-Path -LiteralPath $Khoa)) { Dung 'không thấy khóa ký trên máy này' }
$rsa.FromXmlString([IO.File]::ReadAllText($Khoa))
if (-not [IO.File]::ReadAllText("$goc\src\KhoaCapNhat.cs").Contains($rsa.ToXmlString($false))) { Dung 'khóa ký không khớp src\KhoaCapNhat.cs, phần mềm đang dùng sẽ không nhận bản này' }
if (-not $Thu) {
  if ((git branch --show-current) -ne 'main') { Dung 'không ở nhánh main' }
  if (git status --porcelain -- .) { Dung 'còn thay đổi chưa commit trong thư mục này' }
  git fetch -q origin; if ($LASTEXITCODE) { Dung 'không kết nối được GitHub' }
  if ([int](git rev-list --count 'HEAD..origin/main')) { Dung 'GitHub có commit mới hơn, hãy git pull trước' }
  cmd /c 'gh auth status >nul 2>&1'; if ($LASTEXITCODE) { Dung 'gh chưa đăng nhập' }
}

Buoc 'Phiên bản'
$pb = [regex]::Match($cuCs, 'AssemblyVersion\("([\d.]+)"\)').Groups[1].Value
# Đọc bằng gh, không qua đường dẫn công khai: GitHub giữ bản cũ ở đó một lúc sau khi đăng, đọc phải thì số không tăng.
$da = $null
$tep = cmd /c "gh release view $the --json assets --jq .assets[].name 2>&1"
if ($LASTEXITCODE) { if ("$tep" -notmatch 'release not found') { Dung "không đọc được bản đã phát hành: $tep" } }
elseif ($tep -contains 'phien-ban.json') {
  $tt = gh release download $the -p phien-ban.json -O -; if ($LASTEXITCODE) { Dung 'không đọc được bản đã phát hành' }
  $da = ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(("$tt" | ConvertFrom-Json).noiDung)) | ConvertFrom-Json).phienBan
}
if ($da -and [version]$pb -le [version]$da) {
  if (-not $GhiChu.Trim()) { Dung "bản $pb đã phát hành rồi, cần -GhiChu cho bản tiếp theo" }
  $v = [version]$da; $so = $v.Major * 100 + $v.Minor * 10 + $v.Build + 1
  $pb = '{0}.{1}.{2}' -f [math]::Floor($so / 100), ([math]::Floor($so / 10) % 10), ($so % 10)
  $ngay = (Get-Date).ToUniversalTime().AddHours(7).ToString('dd/MM/yyyy', [Globalization.CultureInfo]::InvariantCulture)
  [IO.File]::WriteAllText($fTxt, "$pb - $ngay`n$($GhiChu.Trim() -replace "`r", '')`n`n$cuTxt", $bom)
  [IO.File]::WriteAllText($fCs, ($cuCs -replace 'AssemblyVersion\("[\d.]+"\)', "AssemblyVersion(`"$pb`")"))
}
Write-Host "Đã phát hành: $(if ($da) { $da } else { 'chưa có' }). Bản này: $pb"

$xong = $false
try {
  Buoc 'Dựng exe, chạy test'
  cmd /c '.\build.cmd'; if ($LASTEXITCODE) { Dung 'dựng hoặc test không đạt' }
  $exe = "$goc\NhacHetGio.exe"
  if (([version][Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileVersion).ToString(3) -ne $pb) { Dung 'file exe không mang đúng số phiên bản' }

  Buoc 'Đóng gói, ký'
  $muc = (([IO.File]::ReadAllText($fTxt) -replace "`r", '') -split "`n`n")[0]
  $ghi = ($muc -split "`n", 2)[1].Trim()
  $nd = [Text.Encoding]::UTF8.GetBytes(([ordered]@{ phanMem = 'nhac-het-gio'; phienBan = $pb; ghiChu = $ghi; sha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash } | ConvertTo-Json -Compress))
  $ra = Join-Path $env:TEMP "nhac-het-gio-$pb"; New-Item -ItemType Directory -Force $ra | Out-Null
  Copy-Item -LiteralPath $exe "$ra\NhacHetGio-$pb.exe" -Force
  [IO.File]::WriteAllText("$ra\phien-ban.json", ([ordered]@{ noiDung = [Convert]::ToBase64String($nd); chuKy = [Convert]::ToBase64String($rsa.SignData($nd, 'SHA256')) } | ConvertTo-Json -Compress))
  Copy-Item -LiteralPath (& "$PSScriptRoot\dong-goi.ps1" -Exe $exe -Ra $ra) "$ra\NhacHetGio-moi-nhat.zip" -Force
  Write-Host $ra
  if ($Thu) { Write-Host "`nChạy thử xong, chưa commit và chưa đăng gì."; exit 0 }

  Buoc 'Commit, push'
  if (git status --porcelain -- phien-ban.txt src/PhienBan.cs) {
    git add phien-ban.txt src/PhienBan.cs
    git commit -q -m "Nhac het gio $pb" -- phien-ban.txt src/PhienBan.cs; if ($LASTEXITCODE) { git reset -q -- phien-ban.txt src/PhienBan.cs; Dung 'commit không thành công' }
  }
  $xong = $true
  git push -q origin main; if ($LASTEXITCODE) { Dung 'push không thành công (đã commit; sửa xong thì chạy lại lệnh này, số phiên bản giữ nguyên)' }

  Buoc 'Đăng lên GitHub'
  cmd /c "gh release view $the >nul 2>&1"
  # --latest=false: nhãn Latest của kho dành cho trang chung tat-ca-phan-mem
  if ($LASTEXITCODE) { gh release create $the --latest=false --title 'Nhắc thời gian' --notes 'Máy mới: tải NhacHetGio-moi-nhat.zip, giải nén rồi làm theo HUONG-DAN.txt. Phần mềm tự đọc phien-ban.json ở đây để biết có bản mới.'; if ($LASTEXITCODE) { Dung 'không tạo được bản phát hành' } }
  gh release upload $the "$ra\NhacHetGio-$pb.exe" --clobber; if ($LASTEXITCODE) { Dung 'không đăng được file exe (chạy lại lệnh này)' }
  gh release upload $the "$ra\NhacHetGio-moi-nhat.zip" --clobber; if ($LASTEXITCODE) { Dung 'không đăng được gói .zip (chạy lại lệnh này)' }
  # đăng sau cùng: phần mềm thấy số mới thì file đã có sẵn để tải
  gh release upload $the "$ra\phien-ban.json" --clobber; if ($LASTEXITCODE) { Dung 'không đăng được thông tin phiên bản (chạy lại lệnh này)' }
  Write-Host "`nĐã phát hành $pb." -ForegroundColor Green
}
finally { if (-not $xong) { TraSo } }
