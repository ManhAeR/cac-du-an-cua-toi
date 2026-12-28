# =====================================================================================
#  KIỂM THỬ TỰ CẬP NHẬT – chạy:  powershell -ExecutionPolicy Bypass -File cong-cu\kiem-thu\kiem-tra-cap-nhat.ps1
#  Dựng exe thử từ src\ với KHÓA THỬ và máy chủ tải giả trên máy này (node), trong thư mục tạm. Không vào Internet,
#  không đụng khóa thật, data\ thật hay máy chủ đang chạy. Khoảng 3 phút.  -Chi <tên nhóm>: chỉ chạy một nhóm.
# =====================================================================================
param([string]$Chi = '', [int]$Cong = 19000)
$ErrorActionPreference = 'Stop'
if (-not $Chi) {
  # Các nhóm độc lập (thư mục tạm, cổng riêng): chạy song song, mỗi nhóm một tiến trình
  $i = 0; $ds = foreach ($n in 'gói xấu', 'Mạng lỗi', 'thành công', 'đang tải lên', 'bỏ quên', 'Quay lui', 'Mất điện 1', 'Mất điện 2', 'Mất điện 3', 'ban đêm') {
    $psi = New-Object Diagnostics.ProcessStartInfo 'powershell.exe', "-NoProfile -ExecutionPolicy Bypass -Command `"[Console]::OutputEncoding=[Text.Encoding]::UTF8; & '$PSCommandPath' -Chi '$n' -Cong $(19000 + 40 * $i++); exit `$LASTEXITCODE`""
    $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $p = [Diagnostics.Process]::Start($psi); @{ p = $p; ra = $p.StandardOutput.ReadToEndAsync(); ten = $n }
  }
  $loi = 0; foreach ($d in $ds) { $d.p.WaitForExit(); Write-Host $d.ra.Result.TrimEnd(); if ($d.p.ExitCode) { $loi++ } }
  Write-Host $(if ($loi) { "`n$loi NHÓM CÓ MỤC SAI" } else { "`nCẢ $($ds.Count) NHÓM ĐẠT" }); exit [int]($loi -gt 0)
}
$goc = Split-Path (Split-Path $PSScriptRoot); $TEPEXE = 'Quản lý văn bản đến.exe'
$TAM = Join-Path $env:TEMP ('qlvb-cn-' + [guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory $TAM | Out-Null
$CONG0 = $Cong; $CongTai = $CONG0
$dat = 0; $sai = New-Object Collections.ArrayList
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem, System.Net.Http

function Check([bool]$ok, [string]$ten) { if ($ok) { $script:dat++; Write-Host "  ĐẠT  $ten" -ForegroundColor Green } else { [void]$script:sai.Add($ten); Write-Host "  SAI  $ten" -ForegroundColor Red } }
function Nhom([string]$t, [scriptblock]$viec) {
  if ($Chi -and $t -notlike "*$Chi*") { return }
  Write-Host "`n== $t ==" -ForegroundColor Cyan; $dh = [Diagnostics.Stopwatch]::StartNew()
  try { & $viec } catch { Check $false "$t - lỗi: $($_.Exception.Message) $($_.InvocationInfo.ScriptLineNumber)" } finally { TatHet; Write-Host "  ($([int]$dh.Elapsed.TotalSeconds) giây)" }
}
function TatHet { Get-Process | Where-Object { "$($_.Path)".StartsWith("$TAM\may", 'OrdinalIgnoreCase') } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 300 }
function ChoToi([scriptblock]$dk, [double]$giay = 40) { $h = (Get-Date).AddSeconds($giay); while ((Get-Date) -lt $h) { try { if (& $dk) { return $true } } catch {}; Start-Sleep -Milliseconds 100 }; $false }

# ---------- Dựng exe thử ----------
$khoa = "$TAM\khoa\k.xml"; $pub = & "$goc\cong-cu\tao-khoa.ps1" -Tep $khoa
$khoaLa = "$TAM\khoa2\k.xml"; [void](& "$goc\cong-cu\tao-khoa.ps1" -Tep $khoaLa)
# Nhóm này gọi nhiều lệnh trong lúc máy chủ khóa mà chưa tắt: máy đang nghẽn thì 2 giây không đủ, lệnh sau rơi vào lúc không ai nghe cổng
$choTram = $(if ('Cập nhật thành công' -like "*$Chi*") { 20 } else { 2 })
function Dung([string]$pb, [string]$ra, [string]$them = '') {
  $s = "$TAM\src-" + [guid]::NewGuid().ToString('N'); New-Item -ItemType Directory $s | Out-Null
  $u = [Text.Encoding]::UTF8
  $sv = [IO.File]::ReadAllText("$goc\src\Server.cs", $u).Replace("Launcher.Launch(args[1]);", '').Replace("if (Launcher.FindAppBrowser() != null) AppWindowIcon.RunUntilClosed();", '')
  # cửa sổ chọn tệp / thư mục: thay bằng đứng chờ mãi (như người dùng mở rồi bỏ quên), không hiện lên màn hình máy đang thử
  $mo = [regex]'static string Pick(BackupFile|Folder)\(\)\s*\{'; if ($mo.Matches($sv).Count -ne 2) { throw 'Không thay được cửa sổ chọn tệp' }; $sv = $mo.Replace($sv, '$0 Thread.Sleep(-1);')
  if ($them) { $k = ' MigrateFileLayout();'; if (-not $sv.Contains($k)) { throw 'Không chèn được mã hỏng' }; $sv = $sv.Replace($k, "$k $them") }
  [IO.File]::WriteAllText("$s\Server.cs", $sv, $u)
  [IO.File]::WriteAllText("$s\PhienBan.cs", "[assembly: System.Reflection.AssemblyVersion(`"$pb`")]", $u)
  $kc = [IO.File]::ReadAllText("$goc\src\KhoaCapNhat.cs", $u)
  $kc = $kc -replace 'GOC = "[^"]*"', "GOC = `"http://127.0.0.1:$CongTai/`"" -replace 'KHOA = "[^"]*"', "KHOA = `"$pub`"" -replace 'CHO_DAU = 60', 'CHO_DAU = 1' -replace 'CHU_KY = 6 \* 3600', 'CHU_KY = 2' `
    -replace 'CHO_TRAM = 15', "CHO_TRAM = $choTram" -replace 'CHO_XONG = 60', 'CHO_XONG = 6' -replace 'CHO_KHOE = 60', 'CHO_KHOE = 10' -replace 'THU = false', 'THU = true'
  [IO.File]::WriteAllText("$s\KhoaCapNhat.cs", $kc, $u)
  $o = & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe "/out:$ra" "/resource:$goc\src\app.ico,AppIcon.ico" /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "$s\Server.cs" "$s\PhienBan.cs" "$s\KhoaCapNhat.cs" "$goc\src\CapNhat.cs"
  if ($LASTEXITCODE) { throw "Dựng $ra lỗi: $o" }
}
New-Item -ItemType Directory "$TAM\exe", "$TAM\moi", "$TAM\tai" | Out-Null
Dung '1.0.0' "$TAM\exe\cu.exe"; Dung '1.0.1' "$TAM\exe\tot.exe"
Dung '1.0.1' "$TAM\exe\tat.exe" 'if (args.Contains("--sau-cap-nhat")) { db.Exec("DELETE FROM docs"); db.Exec("DROP TABLE log"); Environment.Exit(7); }'
Dung '1.0.1' "$TAM\exe\treo.exe" 'db.Exec("DELETE FROM docs"); Thread.Sleep(-1);'
Copy-Item "$goc\www", "$goc\HUONG-DAN.txt" "$TAM\moi" -Recurse; Set-Content "$TAM\moi\www\dau-hieu-moi.txt" 'moi'
$goi = @{}
foreach ($k in 'tot', 'tat', 'treo') { $goi[$k] = & "$goc\cong-cu\dong-goi.ps1" -Exe "$TAM\exe\$k.exe" -Goc "$TAM\moi" -Ra "$TAM\goi-$k" -GhiChu 'Bản thử' -Khoa $khoa }
$goi.bang = & "$goc\cong-cu\dong-goi.ps1" -Exe "$TAM\exe\cu.exe" -Goc "$TAM\moi" -Ra "$TAM\goi-bang" -Khoa $khoa
$goi.khoaLa = & "$goc\cong-cu\dong-goi.ps1" -Exe "$TAM\exe\tot.exe" -Goc "$TAM\moi" -Ra "$TAM\goi-la" -Khoa $khoaLa

# ---------- Máy chủ tải giả: chế độ đọc từ tai\che-do.txt (tot | loi500 | cat) ----------
Set-Content "$TAM\tai.js" @"
const http=require('http'),fs=require('fs'),p=require('path'),d=process.argv[2];
http.createServer((q,r)=>{const cd=fs.readFileSync(p.join(d,'che-do.txt'),'utf8').trim(),f=p.join(d,q.url.replace(/\.\./g,''));
 if(cd==='loi500'){r.writeHead(500);return r.end();} if(!fs.existsSync(f)){r.writeHead(404);return r.end();}
 const b=fs.readFileSync(f);r.writeHead(200,{'Content-Length':b.length});
 if(cd==='cat'&&f.endsWith('.zip')){r.write(b.subarray(0,b.length>>1));setTimeout(()=>r.destroy(),200);}else r.end(b);
}).listen(+process.argv[3],'127.0.0.1');
"@
function DatTai([string]$cheDo, [string]$g = '') {
  Set-Content "$TAM\tai\che-do.txt" $cheDo
  if ($g) {
    New-Item -ItemType Directory -Force "$TAM\tai\qlvb-moi-nhat", "$TAM\tai\qlvb-v1.0.1" | Out-Null
    Copy-Item "$(Split-Path $goi[$g])\phien-ban.json" "$TAM\tai\qlvb-moi-nhat" -Force; Copy-Item $goi[$g] "$TAM\tai\qlvb-v1.0.1\quan-ly-van-ban-den-1.0.1.zip" -Force
  }
}
DatTai 'tot'
$tai = Start-Process node -ArgumentList "`"$TAM\tai.js`"", "`"$TAM\tai`"", $CongTai -WindowStyle Hidden -PassThru

# ---------- Một máy chủ thử ----------
$soMay = 0; $pw = 'Kt@' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$TS = '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong'
function Chay($m) { [void](Start-Process -FilePath "$($m.dir)\$TEPEXE" -ArgumentList (@($m.cong, 'local') + $TS) -WorkingDirectory $m.dir -WindowStyle Hidden) }
function TrangThai($m) { Invoke-RestMethod "$($m.B)/api/trang-thai" -TimeoutSec 5 }
function San($m, [string]$pb, [double]$giay = 45) { ChoToi { $t = TrangThai $m; $t.phienBan -eq $pb -and -not $t.dangCapNhat -and -not (Test-Path "$($m.dir)\data\cap-nhat\dang-thay.json") } $giay }
function MayMoi {
  $script:soMay++; $m = @{ dir = "$TAM\may $soMay - Thử"; cong = $CONG0 + $soMay }; $m.B = "http://127.0.0.1:$($m.cong)"
  New-Item -ItemType Directory $m.dir | Out-Null; Copy-Item "$TAM\exe\cu.exe" "$($m.dir)\$TEPEXE"; Copy-Item "$goc\www", "$goc\HUONG-DAN.txt" $m.dir -Recurse
  Chay $m; if (-not (San $m '1.0.0')) { throw 'Máy chủ thử không chạy' }
  $m.ad = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $r = Api $m.ad $m POST '/api/setup' @{ username = 'quantri'; fullname = 'Quản Trị'; password = $pw; password2 = $pw }
  if ($r.code -ne 200) { throw "setup: $($r.text)" }
  $r = Api $m.ad $m POST '/api/docs' (VB 1); if ($r.code -ne 200) { throw "thêm văn bản: $($r.text)" }
  $m.doc = (Api $m.ad $m GET '/api/docs').json[0].id
  $m
}
function VB($n) { @{ soDen = $n; ngayDen = (Get-Date -Format 'yyyy-MM-dd'); soKyHieu = "$n/TB"; coQuan = 'Sở Thử'; trichYeu = "Văn bản $n" } }
function Api($s, $m, $pt, $path, $body, [byte[]]$tho) {
  $a = @{ Uri = "$($m.B)$path"; Method = $pt; Headers = @{ 'X-VBD' = '1' }; UseBasicParsing = $true; TimeoutSec = 60 }; if ($s) { $a.WebSession = $s }
  if ($tho) { $a.Body = $tho; $a.ContentType = 'application/octet-stream' } elseif ($pt -ne 'GET') { $a.ContentType = 'application/json; charset=utf-8'; $a.Body = [Text.Encoding]::UTF8.GetBytes(($(if ($body) { $body } else { @{} }) | ConvertTo-Json -Compress)) }
  try { $r = Invoke-WebRequest @a; $t = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()); $c = [int]$r.StatusCode }
  catch { if (-not $_.Exception.Response) { throw }; $c = [int]$_.Exception.Response.StatusCode; $t = $_.ErrorDetails.Message }
  $j = $null; try { $j = $t | ConvertFrom-Json } catch {}
  @{ code = $c; json = $j; text = $t }
}
function TT($m) { (Api $m.ad $m GET '/api/cap-nhat').json }
function CaiTep($m, $g) { Api $m.ad $m POST '/api/cap-nhat/tep' $null ([IO.File]::ReadAllBytes($goi[$g])) }
# exe, www, dữ liệu, phiên đăng nhập đều đúng với phiên bản $pb
function Nguyen($m, [string]$pb, [string]$ten) {
  $exe = (Get-FileHash "$($m.dir)\$TEPEXE").Hash -eq (Get-FileHash $(if ($pb -eq '1.0.0') { "$TAM\exe\cu.exe" } else { "$TAM\exe\tot.exe" })).Hash
  $www = (Test-Path "$($m.dir)\www\index.html") -and ((Test-Path "$($m.dir)\www\dau-hieu-moi.txt") -eq ($pb -ne '1.0.0'))
  $d = Api $m.ad $m GET '/api/docs'; $l = Api $m.ad $m GET '/api/log'
  $ok = $exe -and $www -and $d.code -eq 200 -and @($d.json).Count -eq 1 -and $l.code -eq 200
  Check $ok "$ten (exe=$exe www=$www văn bản=$(@($d.json).Count) nhật ký=$($l.code))"
}

try {
  Nhom 'Quyền và gói xấu' {
    $m = MayMoi
    foreach ($v in @('GET', ''), @('PUT', ''), @('POST', '/kiem-tra'), @('POST', '/cai'), @('POST', '/tep')) { Check ((Api $null $m $v[0] "/api/cap-nhat$($v[1])").code -eq 401) "chưa đăng nhập: $($v -join ' /api/cap-nhat') bị từ chối" }
    foreach ($vt in 'vanthu', 'canbo') {
      $ten = "mnt_$($vt)_1"; $r = Api $m.ad $m POST '/api/users' @{ username = $ten; fullname = "Người $vt"; role = $vt; password = $pw }; if ($r.code -ne 200) { throw $r.text }
      $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession; [void](Api $s $m POST '/api/login' @{ username = $ten; password = $pw })
      $ds = foreach ($v in @('GET', ''), @('PUT', ''), @('POST', '/kiem-tra'), @('POST', '/cai'), @('POST', '/tep')) { (Api $s $m $v[0] "/api/cap-nhat$($v[1])").code }
      Check (@($ds | Where-Object { $_ -ne 403 }).Count -eq 0) "$vt bị từ chối cả 5 chức năng ($ds)"
    }
    $r = Api $m.ad $m PUT '/api/cap-nhat' @{ tuKiem = $false; tuCai = $false }; Check ($r.json.tuKiem -eq $false) 'tắt tự kiểm tra'
    Check ((Api $m.ad $m PUT '/api/cap-nhat' @{ tuCai = 'x' }).code -eq 400) 'cài đặt sai kiểu: 400'
    Check ((Api $m.ad $m POST '/api/cap-nhat/cai').code -eq 400) 'chưa có bản mới mà bấm cài: 400'
    Check ((Api $null $m GET '/api/may-tram/exe').code -eq 404) 'máy chủ không cài từ gói phát hành: máy trạm không có gì để tải'
    Copy-Item "$TAM\goi-tot\phien-ban.json" $m.dir; $x = (Api $null $m GET '/api/phien-ban').json; Remove-Item "$($m.dir)\phien-ban.json"
    Check ($x.phienBan -eq '1.0.0' -and -not $x.ngay -and -not $x.ghiChu) 'trang Giới thiệu: ghi chú của phiên bản khác thì không hiện'
    # gói bị sửa: chép gói tốt rồi đổi
    function Sua($ten, [scriptblock]$f) { $x = "$TAM\sua-$ten.zip"; Copy-Item $goi.tot $x; $z = [IO.Compression.ZipFile]::Open($x, 'Update'); try { & $f $z } finally { $z.Dispose() }; $goi[$ten] = $x }
    function Ghi($z, $e, $chu) { $w = New-Object IO.StreamWriter ($z.CreateEntry($e).Open()); $w.Write($chu); $w.Dispose() }
    Sua 'suaByte' { param($z) $e = $z.GetEntry('www/404.html'); $s = $e.Open(); $b = $s.ReadByte(); $s.Position = 0; $s.WriteByte($b -bxor 1); $s.Dispose() }
    Sua 'raNgoai' { param($z) Ghi $z '../../ra-ngoai.txt' 'x' }
    Sua 'thieu' { param($z) $z.GetEntry('www/404.html').Delete() }
    # danh sách ký đúng khóa nhưng đòi ghi vào data / ra ngoài
    function KyTay($ten, $tepLa) {
      $rsa = New-Object Security.Cryptography.RSACryptoServiceProvider; $rsa.PersistKeyInCsp = $false; $rsa.FromXmlString([IO.File]::ReadAllText($khoa))
      $tep = [ordered]@{ $TEPEXE = 'AA'; 'www/index.html' = 'AA' }; $tep[$tepLa] = 'AA'
      $nd = [Text.Encoding]::UTF8.GetBytes((@{ phanMem = 'quan-ly-van-ban-den'; phienBan = '1.0.1'; ngay = ''; ghiChu = ''; tep = $tep } | ConvertTo-Json -Compress))
      $script:ttLa = @{ noiDung = [Convert]::ToBase64String($nd); chuKy = [Convert]::ToBase64String($rsa.SignData($nd, 'SHA256')) } | ConvertTo-Json -Compress
      Sua $ten { param($z) $z.GetEntry('phien-ban.json').Delete(); Ghi $z 'phien-ban.json' $script:ttLa }
    }
    KyTay 'ghiData' 'data/vanban.db'; KyTay 'ghiNgoai' 'www/../../x.txt'
    [IO.File]::WriteAllText("$TAM\rac.zip", 'khong phai zip'); $goi.rac = "$TAM\rac.zip"
    # phien-ban.json bung ra 5 MB nhưng mục lục zip khai 9 byte
    Sua 'khaiSai' { param($z) $z.GetEntry('phien-ban.json').Delete(); Ghi $z 'phien-ban.json' (' ' * 5MB) }
    $b = [IO.File]::ReadAllBytes($goi.khaiSai); $v = [Text.Encoding]::GetEncoding(28591).GetString($b).LastIndexOf('phien-ban.json') - 46
    [BitConverter]::GetBytes(9).CopyTo($b, $v + 24); [IO.File]::WriteAllBytes($goi.khaiSai, $b)
    $r = CaiTep $m 'khaiSai'; Check ($r.code -eq 400 -and $r.json.error -like '*quá lớn*') "gói khai sai kích thước: dừng khi vượt giới hạn - $($r.json.error)"
    foreach ($g in @('rac', 'không phải gói'), @('khoaLa', 'ký bằng khóa khác'), @('suaByte', 'sửa 1 byte'), @('bang', 'không mới hơn'), @('raNgoai', 'tệp lạ ra ngoài thư mục'), @('thieu', 'thiếu tệp'), @('ghiData', 'đòi ghi vào data'), @('ghiNgoai', 'đường dẫn www/../..')) {
      $r = CaiTep $m $g[0]; Check ($r.code -eq 400) "gói $($g[1]): từ chối - $($r.json.error)"
    }
    Check (-not (Get-ChildItem $TAM -Recurse -Filter 'ra-ngoai.txt') -and -not (TrangThai $m).dangCapNhat -and (Api $m.ad $m POST '/api/docs' (VB 2)).code -eq 200) 'sau các gói xấu: không có tệp lạ, máy chủ vẫn làm việc bình thường'
  }

  Nhom 'Mạng lỗi' {
    DatTai 'tot' 'tot'; $m = MayMoi
    Check (ChoToi { (TT $m).moi.phienBan -eq '1.0.1' }) 'tự thấy bản mới, không cần bấm'
    Check ((TT $m).moi.ghiChu -eq 'Bản thử') 'có nội dung thay đổi'
    DatTai 'cat'; [void](Api $m.ad $m POST '/api/cap-nhat/cai')
    Check (ChoToi { (TT $m).loiCai }) "đứt mạng giữa lúc tải: báo lỗi - $((TT $m).loiCai)"
    DatTai 'loi500'; [void](Api $m.ad $m POST '/api/cap-nhat/kiem-tra')
    $t = TT $m; Check ($t.loiKiem -and $t.moi.phienBan -eq '1.0.1') "nơi tải lỗi 500: báo lỗi, vẫn nhớ bản mới - $($t.loiKiem)"
    [void](Api $m.ad $m PUT '/api/cap-nhat' @{ tuKiem = $false })
    Nguyen $m '1.0.0' 'không đổi gì'
  }

  Nhom 'Cập nhật thành công' {
    DatTai 'tot' 'tot'; $m = MayMoi
    $nd = New-Object byte[] 300000; (New-Object Random 1).NextBytes($nd)
    $r = Api $m.ad $m POST "/api/docs/$($m.doc)/files?name=dinh-kem.pdf" $null $nd; if ($r.code -ne 200) { throw "tải tệp: $($r.text)" }
    [void](ChoToi { (TT $m).moi })
    # một máy trạm hỏi trạng thái liên tục suốt lúc cập nhật
    $hoi = Start-Job { param($B, $het) $kq = @(); $h = (Get-Date).AddSeconds(300); while ((Get-Date) -lt $h -and -not (Test-Path $het)) { try { $t = Invoke-RestMethod "$B/api/trang-thai" -TimeoutSec 3; $kq += "$($t.dangCapNhat)" + $(if ($t.phienBan) { '' } else { '-tam' }) } catch { $kq += 'loi' }; Start-Sleep -Milliseconds 100 }; $kq } -ArgumentList $m.B, "$TAM\het-hoi"
    Start-Sleep 2
    $a = Api $m.ad $m POST '/api/cap-nhat/cai'; $b = Api $m.ad $m POST '/api/cap-nhat/cai'
    Check ($a.code -eq 200 -and $b.code -in 409, 503) "bấm hai lần: lần hai bị từ chối ($($b.code))"
    Check (ChoToi { (TrangThai $m).dangCapNhat }) 'báo đang cập nhật'
    $r = Api $m.ad $m POST '/api/docs' (VB 9); Check ($r.code -eq 503 -and $r.json.error -eq 'Máy chủ đang cập nhật, vui lòng chờ ít phút') "gọi thẳng API lúc khóa: $($r.code) - $($r.json.error)"
    Check ((Api $m.ad $m GET '/api/docs').code -eq 503) 'đọc dữ liệu lúc khóa cũng bị từ chối'
    Check (San $m '1.0.1' 90) 'chạy bản 1.0.1'
    Nguyen $m '1.0.1' 'dữ liệu và phiên đăng nhập còn nguyên, lệnh lúc khóa không ghi gì'
    $f = (Api $m.ad $m GET "/api/docs/$($m.doc)").json.files[0].id
    $x = Invoke-WebRequest "$($m.B)/api/files/$f" -WebSession $m.ad -UseBasicParsing; Check ([Convert]::ToBase64String($x.RawContentStream.ToArray()) -eq [Convert]::ToBase64String($nd)) 'tệp đính kèm đúng từng byte'
    # Chép tệp đính kèm / USB có thể mất nhiều phút: không làm trong lúc khóa mọi người, máy chủ bản mới chép ngay sau đó
    $nk = Join-Path $m.dir 'data\nhat-ky-may-chu.txt'; [void](ChoToi { (Get-Content $nk -Raw -Encoding UTF8) -like '*tệp đính kèm mới*' } 10)
    $n = Get-Content $nk -Raw -Encoding UTF8; $tat = $n.IndexOf('máy chủ tạm tắt'); $chep = $n.IndexOf('tệp đính kèm mới')
    Check ($tat -gt 0 -and $chep -gt $tat) "không chép tệp đính kèm trong lúc khóa, chép sau khi mở lại (tắt: $tat, chép: $chep)"
    $k = (TT $m).ketQua; Check ($k.ok -and $k.tu -eq '1.0.0' -and $k.den -eq '1.0.1') 'ghi kết quả'
    $x = (Api $null $m GET '/api/phien-ban').json; Check ($x.phienBan -eq '1.0.1' -and $x.tu -eq '1.0.0' -and $x.ngay -eq $k.luc.Substring(0, 10) -and $x.ghiChu -eq 'Bản thử') "trang Giới thiệu: phiên bản, ngày cài, nội dung lần cập nhật gần nhất ($($x.ngay))"
    Check ([bool](@((Api $m.ad $m GET '/api/log').json) | Where-Object { $_.action -eq 'Cập nhật phần mềm' })) 'ghi nhật ký thao tác'
    Start-Sleep 1; Set-Content "$TAM\het-hoi" ''; $h = @(Receive-Job (Wait-Job $hoi)); Remove-Job $hoi
    $i1 = [Array]::IndexOf($h, 'True'); $loi = @($h | Where-Object { $_ -eq 'loi' }).Count
    Check ($h -contains 'True' -and $h[-1] -eq 'False') "máy trạm thấy: mở, khóa, mở lại (mất kết nối $loi lần trong $($h.Count)): $(($h | Get-Unique) -join ' ')"
    Check ($h[0] -eq 'False' -and [Array]::IndexOf($h, 'loi') -notin 0..($i1 - 1)) 'thấy khóa trước khi máy chủ tắt'

    Write-Host '  -- máy trạm' ; $mt = "$TAM\may tram"; New-Item -ItemType Directory $mt | Out-Null; Copy-Item "$TAM\exe\cu.exe" "$mt\$TEPEXE"
    function MoTram($url) { $p = Start-Process "$mt\$TEPEXE" -ArgumentList 'mo-app', $url -PassThru; [void]$p.WaitForExit(20000); (Get-FileHash "$mt\$TEPEXE").Hash }
    $cu = (Get-FileHash "$TAM\exe\cu.exe").Hash; $tot = (Get-FileHash "$TAM\exe\tot.exe").Hash
    Check ((MoTram 'http://127.0.0.1:1') -eq $cu) 'máy chủ tắt: giữ bản cũ, không báo lỗi'
    # máy chủ giả đưa tệp exe không khớp chữ ký
    New-Item -ItemType Directory -Force "$TAM\tai\api\may-tram" | Out-Null; Copy-Item "$TAM\goi-tot\phien-ban.json" "$TAM\tai\api\may-tram\phien-ban"; Copy-Item "$TAM\exe\tat.exe" "$TAM\tai\api\may-tram\exe"
    Check ((MoTram "http://127.0.0.1:$CongTai") -eq $cu) 'exe giả không khớp chữ ký: không thay'
    Copy-Item "$TAM\goi-la\phien-ban.json" "$TAM\tai\api\may-tram\phien-ban" -Force; Copy-Item "$TAM\exe\tot.exe" "$TAM\tai\api\may-tram\exe" -Force
    Check ((MoTram "http://127.0.0.1:$CongTai") -eq $cu) 'thông tin ký bằng khóa khác: không thay'
    Check ((MoTram $m.B) -eq $tot) 'lấy bản mới từ máy chủ và tự thay'
    Check ((MoTram $m.B) -eq $tot -and -not (Test-Path "$mt\$TEPEXE.cu") -and -not (Test-Path "$mt\$TEPEXE.moi")) 'mở lần sau: dọn bản cũ, không tải lại'
    Check (-not (Test-Path "$mt\data")) 'không tạo gì thêm trên máy trạm'
    # giải nén cả gói (có www) trên máy trạm: theo lựa chọn đã ghi nhớ, không theo thư mục www
    foreach ($x in @('may-tram', $tot, 'máy trạm có thư mục www: vẫn tự cập nhật'), @('may-chu', $cu, 'thư mục của máy chủ: máy trạm không thay tệp')) {
      $mt = "$TAM\may $($x[0]) www"; New-Item -ItemType Directory "$mt\www" | Out-Null; Copy-Item "$TAM\exe\cu.exe" "$mt\$TEPEXE"; Set-Content "$mt\che-do.txt" $x[0]
      Check ((MoTram $m.B) -eq $x[1]) $x[2]
    }
  }

  Nhom 'Tệp đang tải lên' {
    $m = MayMoi; $ck = $m.ad.Cookies.GetCookies($m.B)['vbd'].Value
    function TaiCham([double]$giay) {
      Start-Job { param($cong, $ck, $doc, $giay)
        $c = New-Object Net.Sockets.TcpClient '127.0.0.1', $cong; $s = $c.GetStream(); $n = 400000
        $h = [Text.Encoding]::ASCII.GetBytes("POST /api/docs/$doc/files?name=cham.pdf HTTP/1.1`r`nHost: x`r`nX-VBD: 1`r`nCookie: vbd=$ck`r`nContent-Length: $n`r`n`r`n"); $s.Write($h, 0, $h.Length)
        $b = New-Object byte[] ($n / 20); try { 1..20 | ForEach-Object { $s.Write($b, 0, $b.Length); Start-Sleep -Milliseconds ($giay * 50) }; (New-Object IO.StreamReader $s).ReadToEnd().Split("`r")[0] } catch { "loi $_" }
      } -ArgumentList $m.cong, $ck, $m.doc, $giay
    }
    $la = MayMoi; $c = New-Object Net.Sockets.TcpClient '127.0.0.1', $la.cong
    $h = [Text.Encoding]::ASCII.GetBytes("POST /api/login HTTP/1.1`r`nHost: x`r`nX-VBD: 1`r`nContent-Length: 1000`r`n`r`n{"); $c.GetStream().Write($h, 0, $h.Length); Start-Sleep 1
    [void](CaiTep $la 'tot'); Check (San $la '1.0.1' 25) 'người chưa đăng nhập gửi dữ liệu nhỏ giọt: không chặn được cập nhật'; $c.Close()
    $j = TaiCham 20; Start-Sleep 3
    Check ((CaiTep $m 'tot').code -eq 200 -and (ChoToi { (TrangThai $m).dangCapNhat } 5)) 'bắt đầu cập nhật khi có tệp đang tải lên rất chậm'
    Check (ChoToi { -not (TrangThai $m).dangCapNhat } 12) 'chờ quá lâu: hủy cập nhật, mở khóa'
    Check ((TT $m).loiCai -like '*đã hủy cập nhật*') "báo quản trị viên - $((TT $m).loiCai)"
    $kq = Receive-Job (Wait-Job $j); Check ($kq -like '*200*') "tệp đang tải lên không hỏng ($kq)"
    $j = TaiCham 6; Start-Sleep 3; [void](CaiTep $m 'tot'); $kq = Receive-Job (Wait-Job $j)
    Check ($kq -like '*200*') "tải lên xong trong lúc khóa ($kq)"
    Check (San $m '1.0.1') 'rồi mới cập nhật'
    $fs = (Api $m.ad $m GET "/api/docs/$($m.doc)").json.files; Check (@($fs).Count -eq 2 -and @($fs | Where-Object { $_.size -ne 400000 }).Count -eq 0) 'cả hai tệp còn đủ sau cập nhật'
  }

  Nhom 'Cửa sổ bỏ quên' {
    $la = MayMoi; $ckLa = $la.ad.Cookies.GetCookies($la.B)['vbd'].Value
    $mo = foreach ($d in 'pick', 'noi-them') {
      $c = New-Object Net.Sockets.TcpClient '127.0.0.1', $la.cong; $c
      $h = [Text.Encoding]::ASCII.GetBytes("POST /api/backup/$d HTTP/1.1`r`nHost: x`r`nX-VBD: 1`r`nCookie: vbd=$ckLa`r`nContent-Length: 2`r`n`r`n{}"); $c.GetStream().Write($h, 0, $h.Length)
    }
    Start-Sleep 1; Check (@($mo | Where-Object { $_.Available }).Count -eq 0) 'hai cửa sổ chọn tệp, chọn thư mục đang mở trên máy chủ'
    [void](CaiTep $la 'tot'); Check (San $la '1.0.1' 25) "cửa sổ chọn bị bỏ quên: không chặn được cập nhật $((TT $la).loiCai)"; $mo | ForEach-Object { $_.Close() }
  }

  Nhom 'Quay lui' {
    foreach ($g in @('tat', 'bản mới phá CSDL rồi tự tắt'), @('treo', 'bản mới phá CSDL rồi treo')) {
      $m = MayMoi; [void](CaiTep $m $g[0]); [void](ChoToi { (TrangThai $m).dangCapNhat })
      Check (San $m '1.0.0') "$($g[1]): chạy lại bản cũ"
      Nguyen $m '1.0.0' 'dữ liệu, exe, www như trước'
      $k = (TT $m).ketQua; Check ($k.ok -eq $false -and $k.loi) "báo quản trị viên - $($k.loi)"; TatHet
    }
    $m = MayMoi; $giu = [IO.File]::Open("$($m.dir)\www\index.html", 'Open', 'Read', 'Read')
    [void](CaiTep $m 'tot')
    Check (ChoToi { $t = TrangThai $m; $t.dangCapNhat -and -not $t.phienBan }) 'máy chủ tắt: tiến trình phụ trả lời thay, vẫn báo đang cập nhật'
    $r = Api $m.ad $m POST '/api/docs' (VB 5); Check ($r.code -eq 503 -and $r.json.error -eq 'Máy chủ đang cập nhật, vui lòng chờ ít phút') "lưu văn bản lúc này: $($r.code) - $($r.json.error)"
    $r = Api $null $m GET '/'; Check ($r.code -eq 503 -and $r.text -like '*Máy chủ đang cập nhật, vui lòng chờ ít phút*') 'mở phần mềm lúc này: thấy trang chờ'
    Check (San $m '1.0.0') 'tệp www bị phần mềm khác giữ: chạy lại bản cũ'; $giu.Dispose()
    Nguyen $m '1.0.0' 'dữ liệu, exe, www như trước'
    Set-ItemProperty "$($m.dir)\data\backup\so_thu_tu.txt" IsReadOnly $true
    [void](CaiTep $m 'tot'); Check (ChoToi { (TT $m).loiCai }) "không sao lưu được: dừng, không cập nhật - $((TT $m).loiCai)"
    Nguyen $m '1.0.0' 'vẫn dùng bình thường'
  }

  # tắt ngang mọi tiến trình sau số mili giây kể từ lúc bắt đầu thay tệp, rồi khởi động lại
  $matDien = {
    foreach ($ms in $args) {
      $g = $(if ($ms % 200) { 'tot' } else { 'tat' }); $m = MayMoi; [void](CaiTep $m $g)
      [void](ChoToi { Test-Path "$($m.dir)\data\cap-nhat\dang-thay.json" }); Start-Sleep -Milliseconds $ms
      Get-Process | Where-Object { "$($_.Path)".StartsWith($m.dir, 'OrdinalIgnoreCase') } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 300
      $do = Test-Path "$($m.dir)\data\cap-nhat\dang-thay.json"
      Chay $m; $pb = $(if ($g -eq 'tot') { '1.0.1' } else { '1.0.0' })
      if (-not (San $m $pb)) { Check $false "tắt ngang sau $ms ms ($g): không lên được bản $pb"; continue }
      Nguyen $m $pb "tắt ngang sau $ms ms, gói $g, còn dở=$do"; TatHet
    }
  }
  Nhom 'Mất điện 1' { & $matDien 0 150 600 1300 }
  Nhom 'Mất điện 2' { & $matDien 300 800 1700 2200 }
  Nhom 'Mất điện 3' {
    & $matDien 450 1000 3000
    # tiến trình phụ chết khi bản mới đã chạy: bản mới tự chốt, không để lần sau quay lui mất dữ liệu
    $m = MayMoi; [void](CaiTep $m 'tot'); $dir = $m.dir
    [void](ChoToi { (TrangThai $m).phienBan -eq '1.0.1' })
    Get-CimInstance Win32_Process -Filter "CommandLine LIKE '%cap-nhat-phu%'" | Where-Object { $_.ExecutablePath -like "$TAM\*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Check (San $m '1.0.1') 'tiến trình phụ bị tắt khi bản mới đã chạy: bản mới tự chốt và mở khóa'
    # số tiến trình của máy chủ cũ đã được Windows cấp cho chương trình khác
    # máy nghẽn: có khi cập nhật xong hẳn (hoặc đang quay lui) rồi mới tắt được, không còn gì dở để thử: dựng máy khác
    foreach ($lan in 1..6) {
      TatHet; $m = MayMoi; $do = "$($m.dir)\data\cap-nhat\dang-thay.json"; [void](CaiTep $m 'tot'); [void](ChoToi { Test-Path $do }); TatHet; TatHet   # hai lần: tiến trình phụ có thể vừa mới mở
      if ((Test-Path $do) -and [IO.File]::ReadAllText($do).Contains('"buoc":"thay"')) { break }
    }
    $la = Start-Process ping -ArgumentList '-n', '120', '127.0.0.1' -WindowStyle Hidden -PassThru
    [void](Start-Process "$($m.dir)\$TEPEXE" -ArgumentList 'cap-nhat-phu', $la.Id -WorkingDirectory $m.dir)
    Check ((San $m '1.0.1' 60) -and -not $la.HasExited) 'số tiến trình đã thuộc chương trình khác: không chờ, không tắt nhầm'
    if (-not $la.HasExited) { Stop-Process -Id $la.Id -Force }
  }

  Nhom 'Tự cài ban đêm' {
    DatTai 'tot' 'tot'; $m = MayMoi; [void](Api $m.ad $m PUT '/api/cap-nhat' @{ tuCai = $true })
    Check (San $m '1.0.1') 'bật tự cài: tự lên bản mới, không ai bấm'
    TatHet; DatTai 'tot' 'tat'; $m = MayMoi; [void](Api $m.ad $m PUT '/api/cap-nhat' @{ tuCai = $true })
    Check (ChoToi { (Get-Content "$($m.dir)\data\cap-nhat\ket-qua.json" -Raw) -match '"ok":false' }) 'bản lỗi: đã quay lui'
    [void](San $m '1.0.0'); Start-Sleep 6; Check (-not (TrangThai $m).dangCapNhat -and (TT $m).moi) 'không tự cài lại bản đã lỗi'
  }
}
finally {
  try { Stop-Process -Id $tai.Id -Force } catch {}
  # tiến trình phụ có thể vừa mở lại máy chủ thử đúng lúc đang tắt: lặp tới khi xóa được thư mục
  [void](ChoToi { TatHet; Remove-Item -LiteralPath $TAM -Recurse -Force -ErrorAction SilentlyContinue; -not (Test-Path -LiteralPath $TAM) } 15)
}
Write-Host ''
if ($sai.Count -eq 0) { Write-Host "TẤT CẢ ĐẠT ($dat mục)" -ForegroundColor Green; exit 0 }
Write-Host "CÓ $($sai.Count) MỤC SAI (đạt $dat):" -ForegroundColor Red; $sai | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
exit 1
