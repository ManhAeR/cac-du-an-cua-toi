# Đóng gói bản phát hành: chạy test -> build exe -> tạo video-downloader\dist\ManhNT-Video-Downloader-v<phiên bản>.zip + .sha256
# Chạy:  powershell -ExecutionPolicy Bypass -File release.ps1
# Test lỗi hoặc số phiên bản không khớp thì dừng, không đóng gói.
param([string]$Python = "$env:LOCALAPPDATA\FBTikTokDownloader\python\python.exe")  # Python của app (đã có Flask, yt-dlp)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$utf8Bom = New-Object System.Text.UTF8Encoding($true)

# 1. Phiên bản: lấy từ Launcher.cs, phải khớp dòng "Phiên bản" trong giao diện
$cs = [IO.File]::ReadAllText("$root\launcher\Launcher.cs")
if ($cs -notmatch 'AssemblyVersion\("(\d+\.\d+\.\d+)\.\d+"\)') { throw "Không đọc được AssemblyVersion trong Launcher.cs." }
$ver = $Matches[1]
if (-not ([IO.File]::ReadAllText("$root\static\index.html")).Contains("Phiên bản $ver")) {
    throw "static\index.html chưa ghi 'Phiên bản $ver' (phải khớp AssemblyVersion trong Launcher.cs)."
}
Write-Host "Phiên bản: $ver" -ForegroundColor Cyan

# 2. Test (pytest cài riêng vào thư mục tạm, không lẫn vào Python của app)
if (-not (Test-Path $Python)) { throw "Không thấy Python: $Python (chạy app một lần để cài, hoặc truyền -Python <đường dẫn python.exe>)." }
$lib = Join-Path $env:TEMP "video-downloader-pytest"
if (-not (Test-Path "$lib\pytest")) {
    & $Python -m pip install -q --disable-pip-version-check --target $lib pytest
    if ($LASTEXITCODE -ne 0) { throw "Không cài được pytest." }
}
$code = "import sys; sys.path[:0]=[sys.argv[1], sys.argv[2]]; import pytest; sys.exit(pytest.main(['-q','-p','no:cacheprovider', sys.argv[3]]))"
& $Python -B -c $code $lib $root "$root\tests"
if ($LASTEXITCODE -ne 0) { throw "Test thất bại -> dừng, không đóng gói." }

# 3. Build exe
& "$root\build.ps1"
$exe = Join-Path (Split-Path $root -Parent) "Video-Downloader.exe"

# 4. Đóng gói ZIP: exe + README + LICENSES (CRLF + UTF-8 BOM để Notepad nào cũng đọc đúng tiếng Việt)
$dist = Join-Path (Split-Path $root -Parent) "dist"
$name = "ManhNT-Video-Downloader-v$ver"
$stage = Join-Path $dist $name
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null
Copy-Item $exe $stage
foreach ($f in "README.txt", "LICENSES.txt") {
    $text = [IO.File]::ReadAllText("$root\release\$f").Replace("{VERSION}", $ver) -replace "`r?`n", "`r`n"
    [IO.File]::WriteAllText((Join-Path $stage $f), $text, $utf8Bom)
}
$zip = Join-Path $dist "$name.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path "$stage\*" -DestinationPath $zip
Remove-Item $stage -Recurse -Force

# 5. Mã SHA256 để người nhận kiểm tra file không bị chỉnh sửa
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$zip.sha256", "$hash  $name.zip`r`n", (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Đã đóng gói: $zip ($([math]::Round((Get-Item $zip).Length / 1KB)) KB)" -ForegroundColor Green
Write-Host "SHA256: $hash"
