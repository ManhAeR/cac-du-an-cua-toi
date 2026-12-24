# Đóng gói và ký một bản cập nhật: tạo <Ra>\phien-ban.json và <Ra>\quan-ly-van-ban-den-<phiên bản>.zip
# Gói gồm tệp exe, www\, HUONG-DAN.txt và phien-ban.json (danh sách SHA-256 của mọi tệp, có chữ ký). Máy chủ kiểm tra trong src\CapNhat.cs.
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Goc, [Parameter(Mandatory)][string]$Ra, [string]$GhiChu = '',
  [string]$Khoa = (Join-Path $env:USERPROFILE '.qlvb-khoa\khoa-ky.xml'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$Goc = (Resolve-Path -LiteralPath $Goc).ProviderPath.TrimEnd('\')
$pb = ([version][Diagnostics.FileVersionInfo]::GetVersionInfo($Exe).FileVersion).ToString(3)
$tep = [ordered]@{ 'Quản lý văn bản đến.exe' = $Exe; 'HUONG-DAN.txt' = "$Goc\HUONG-DAN.txt" }
Get-ChildItem -LiteralPath "$Goc\www" -Recurse -File | Sort-Object FullName | ForEach-Object { $tep[$_.FullName.Substring($Goc.Length + 1).Replace('\', '/')] = $_.FullName }
$bam = [ordered]@{}; foreach ($k in $tep.Keys) { $bam[$k] = (Get-FileHash -LiteralPath $tep[$k] -Algorithm SHA256).Hash }
$nd = [Text.Encoding]::UTF8.GetBytes(([ordered]@{ phanMem = 'quan-ly-van-ban-den'; phienBan = $pb; ngay = (Get-Date -Format 'yyyy-MM-dd'); ghiChu = $GhiChu; tep = $bam } | ConvertTo-Json -Compress))
$rsa = New-Object Security.Cryptography.RSACryptoServiceProvider; $rsa.PersistKeyInCsp = $false
$rsa.FromXmlString([IO.File]::ReadAllText($Khoa))
$tt = [ordered]@{ noiDung = [Convert]::ToBase64String($nd); chuKy = [Convert]::ToBase64String($rsa.SignData($nd, 'SHA256')) } | ConvertTo-Json -Compress
New-Item -ItemType Directory -Force $Ra | Out-Null; $Ra = (Resolve-Path -LiteralPath $Ra).ProviderPath
[IO.File]::WriteAllText("$Ra\phien-ban.json", $tt)
$zip = "$Ra\quan-ly-van-ban-den-$pb.zip"; if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
$z = [IO.Compression.ZipFile]::Open($zip, 'Create')
try {
  [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, "$Ra\phien-ban.json", 'phien-ban.json')
  foreach ($k in $tep.Keys) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $tep[$k], $k) }
} finally { $z.Dispose() }
$zip
