# Đóng gói NhacHetGio.exe và HUONG-DAN.txt thành NhacHetGio-<phiên bản>.zip để đưa sang máy khác. In ra đường dẫn gói.
# Chạy riêng: đóng gói file .exe đang có, ghi vào thư mục build. phat-hanh.ps1 cũng gọi script này.
param([string]$Exe, [string]$Ra)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$goc = Split-Path $PSScriptRoot
if (-not $Exe) { $Exe = "$goc\NhacHetGio.exe" }
if (-not $Ra) { $Ra = "$goc\build" }
$pb = ([version][Diagnostics.FileVersionInfo]::GetVersionInfo($Exe).FileVersion).ToString(3)
New-Item -ItemType Directory -Force $Ra | Out-Null
$zip = "$Ra\NhacHetGio-$pb.zip"; if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
$z = [IO.Compression.ZipFile]::Open($zip, 'Create')
try {
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $Exe, 'NhacHetGio.exe')
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, "$goc\HUONG-DAN.txt", 'HUONG-DAN.txt')
} finally { $z.Dispose() }
$zip
