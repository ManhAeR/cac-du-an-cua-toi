# =====================================================================================
#  BỘ KIỂM THỬ API – Quản lý văn bản
#  Chạy:  powershell -ExecutionPolicy Bypass -File cong-cu\kiem-thu\chay-kiem-thu.ps1
#  Tùy chọn: -Exe <đường dẫn tệp exe>  (mặc định: "Quản lý văn bản đến.exe" của thư mục phần mềm)
#
#  An toàn với dữ liệu thật: bộ test chép tệp exe + www\ sang một thư mục TẠM trong %TEMP%,
#  chạy máy chủ ở đó với dữ liệu TRỐNG trên một cổng riêng, kiểm thử, rồi tắt máy chủ đó và xóa thư mục tạm.
#  Thư mục data\ thật và máy chủ đang chạy (cổng 8080) KHÔNG bị đụng tới.
#  Kết quả: mỗi mục ĐẠT / SAI; cuối cùng "TẤT CẢ ĐẠT" (mã thoát 0) hoặc số mục sai (mã thoát 1).
# =====================================================================================
param([string]$Exe = (Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'Quản lý văn bản đến.exe'))
$ErrorActionPreference = 'Stop'
$goc = Split-Path $Exe; $tenExe = Split-Path $Exe -Leaf
if (-not (Test-Path $Exe)) { throw "Không thấy $Exe" }

# ---------- Dựng máy chủ tạm ----------
$tmp = Join-Path $env:TEMP ('qlvb-kiem-thu-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item $Exe $tmp
Copy-Item (Join-Path $goc 'www') $tmp -Recurse
$usb = $tmp + '-o-khac'; New-Item -ItemType Directory $usb | Out-Null   # giả làm ổ USB cho "Sao lưu thêm" (ngoài thư mục phần mềm)
$port = Get-Random -Minimum 18100 -Maximum 18900
$p = Start-Process -FilePath (Join-Path $tmp $tenExe) -ArgumentList $port, 'local', '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong' `
  -WorkingDirectory $tmp -WindowStyle Hidden -PassThru
$B = "http://localhost:$port"

$sai = New-Object System.Collections.ArrayList
$dat = 0
function Check([bool]$ok, [string]$ten) {
  if ($ok) { $script:dat++; Write-Host "  ĐẠT  $ten" -ForegroundColor Green }
  else { [void]$script:sai.Add($ten); Write-Host "  SAI  $ten" -ForegroundColor Red }
}
function Nhom([string]$t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }
# Gọi API; trả về @{ code; json; headers }. Mặc định gửi X-VBD: 1 (bắt buộc với yêu cầu khác GET)
function Api($sess, $m, $path, $body, [hashtable]$hdr = @{ 'X-VBD' = '1' }) {
  $a = @{ Uri = "$B$path"; Method = $m; WebSession = $sess; Headers = $hdr; UseBasicParsing = $true }
  if ($m -ne 'GET') { $a.ContentType = 'application/json; charset=utf-8'; $a.Body = [Text.Encoding]::UTF8.GetBytes(($(if ($null -eq $body) { @{} } else { $body }) | ConvertTo-Json -Depth 6 -Compress)) }
  try {
    $r = Invoke-WebRequest @a
    $j = $null; try { $j = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()) | ConvertFrom-Json } catch {}
    return @{ code = [int]$r.StatusCode; json = $j; headers = $r.Headers }
  } catch {
    $resp = $_.Exception.Response
    if ($null -eq $resp) { throw }
    $t = $_.ErrorDetails.Message; $j = $null; try { $j = $t | ConvertFrom-Json } catch {}
    return @{ code = [int]$resp.StatusCode; json = $j; text = $t; headers = $resp.Headers }
  }
}
function Phien { New-Object Microsoft.PowerShell.Commands.WebRequestSession }

try {
  # chờ máy chủ tạm sẵn sàng
  for ($i = 0; $i -lt 50; $i++) { try { Invoke-WebRequest "$B/api/me" -UseBasicParsing | Out-Null; break } catch { Start-Sleep -Milliseconds 200 } }
  Write-Host "Máy chủ thử: $B  (thư mục tạm $tmp)"
  $pw = 'Kt@' + [guid]::NewGuid().ToString('N').Substring(0, 10)   # mật khẩu ngẫu nhiên chỉ dùng cho lần chạy này

  Nhom 'Khởi tạo và đăng nhập'
  $an = Phien
  Check ((Api $an GET '/api/me').json.setup -eq $true) 'CSDL trống: /api/me báo cần khởi tạo'
  $pb = ([version][Diagnostics.FileVersionInfo]::GetVersionInfo($Exe).FileVersion).ToString(3)
  Check ($pb -match '^[1-9]\d*\.\d\.\d$' -and (Api $an GET '/api/me').json.phienBan -eq $pb) "/api/me trả số phiên bản của tệp exe ($pb)"
  # Trang Giới thiệu: lần cập nhật gần nhất (có ghi chú phát hành: xem kiem-tra-cap-nhat.ps1)
  $r = Api $an GET '/api/phien-ban'
  Check ($r.code -eq 200 -and $r.json.phienBan -eq $pb -and -not $r.json.ngay -and -not $r.json.ghiChu) 'chưa đăng nhập xem được phiên bản; không cài từ gói phát hành thì không có ngày, ghi chú'
  $tk = "$tmp\data\cap-nhat"; New-Item -ItemType Directory -Force $tk | Out-Null; Set-Content "$tmp\phien-ban.json" 'hỏng'
  $kqCn = foreach ($x in @('true', $pb), @('true', '0.0.9'), @('false', $pb)) { [IO.File]::WriteAllText("$tk\ket-qua.json", "{`"ok`":$($x[0]),`"tu`":`"0.0.8`",`"den`":`"$($x[1])`",`"loi`":null,`"luc`":`"2026-01-05 10:00:00`"}"); $r = Api $an GET '/api/phien-ban'; "$($r.code) $($r.json.ngay) $($r.json.tu)".Trim() }
  Check (($kqCn -join '|') -eq '200 2026-01-05 0.0.8|200|200') "chỉ lấy lần cập nhật thành công lên đúng bản đang chạy, tệp phien-ban.json hỏng không gây lỗi ($($kqCn -join '|'))"
  Remove-Item "$tk\ket-qua.json", "$tmp\phien-ban.json"
  $ad = Phien
  $r = Api $ad POST '/api/setup' @{ fullname = 'Quản Trị Thử'; username = 'quantri'; password = $pw }
  Check ($r.code -eq 200) 'POST /api/setup tạo quản trị viên đầu tiên'
  Check ((Api (Phien) POST '/api/setup' @{ fullname = 'X'; username = 'xyz'; password = $pw }).code -eq 403) 'khởi tạo lần 2 -> 403'
  # Gọi thẳng hàm với địa chỉ của máy khác (bộ thử chỉ có một máy); 203.0.113.0/24 là dải dành cho ví dụ, không máy nào có
  $asmS = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)); $rq = [Activator]::CreateInstance($asmS.GetType('Req')); $rq.Ip = '203.0.113.5'; $loiS = $null
  try { [void]$asmS.GetType('App').GetMethod('Setup', [Reflection.BindingFlags]'NonPublic,Static').Invoke($null, @($rq)) } catch { $loiS = $_.Exception.GetBaseException() }
  Check ($loiS.Status -eq 403 -and $loiS.Message -like '*máy chủ*') "tạo quản trị viên đầu tiên từ máy khác -> 403 (được $($loiS.GetType().Name): $($loiS.Message))"
  Check ((Api $an GET '/api/docs').code -eq 401) 'chưa đăng nhập -> 401'
  $r = Api (Phien) POST '/api/docs' @{} @{ 'X-Khac' = '1' }   # phiên mới: WebSession giữ lại header X-VBD của các lần gọi trước
  Check ($r.code -eq 403) "thiếu header X-VBD -> 403 (được $($r.code))"
  Check ((Api (Phien) POST '/api/login' @{ username = 'quantri'; password = 'sai-mat-khau' }).code -eq 401) 'sai mật khẩu -> 401'

  # Đổi cách băm mà ra kết quả khác là mọi người không đăng nhập được nữa
  $bam = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('App').GetMethod('HashPw', [Reflection.BindingFlags]'NonPublic,Static')
  $muoi = [byte[]](1..16); $khac = @('abc12345', 'Mật khẩu có dấu', '', ('dài ' * 30) | Where-Object { $k = New-Object Security.Cryptography.Rfc2898DeriveBytes($_, $muoi, 100000); [Convert]::ToBase64String($k.GetBytes(32)) -cne $bam.Invoke($null, @([string]$_, [Convert]::ToBase64String($muoi))) })
  Check ($khac.Count -eq 0) 'băm mật khẩu đúng chuẩn PBKDF2 (mật khẩu đã lưu của bản trước vẫn dùng được)'

  Nhom 'Tài khoản'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_vanthu_1'; fullname = 'Văn Thư Thử'; password = $pw; role = 'vanthu' }).code -eq 200) 'tạo tài khoản văn thư'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_canbo_1'; fullname = 'Cán Bộ Thử'; password = $pw; role = 'canbo' }).code -eq 200) 'tạo tài khoản cán bộ'
  Check ((Api $ad POST '/api/users' @{ username = 'SaiCauTruc'; fullname = 'Y'; password = $pw; role = 'canbo' }).code -eq 400) 'tên đăng nhập sai cấu trúc -> 400'
  # Nhập danh sách tài khoản từ Excel: giao diện gọi POST /api/users từng dòng với mật khẩu mặc định 123456
  Check ((Api $ad POST '/api/users' @{ username = 'tst_nhapds_1'; fullname = 'Người Nhập Danh Sách'; password = '123456'; role = 'vanthu'; toCongTac = 'Tổ Thử'; phaiDoiMatKhau = $true }).code -eq 200) 'nhập danh sách: tạo tài khoản với mật khẩu mặc định 123456, phải đổi mật khẩu'
  $nd = Phien; $r = Api $nd POST '/api/login' @{ username = 'tst_nhapds_1'; password = '123456' }
  Check ($r.code -eq 200 -and $r.json.user.doiMk -eq $true) 'tài khoản nhập theo danh sách đăng nhập bằng 123456, được báo phải đổi mật khẩu'
  Check ((Api $nd GET '/api/me').json.user.doiMk -eq $true) '/api/me báo phải đổi mật khẩu'
  Check ((Api $nd GET '/api/docs').code -eq 403) 'chưa đổi mật khẩu mặc định: xem danh sách văn bản -> 403'
  Check ((Api $nd GET '/api/names').code -eq 403) 'chưa đổi mật khẩu mặc định: các API khác -> 403'
  Check ((Api $nd GET '/api/theme').code -eq 200) 'chưa đổi mật khẩu mặc định: vẫn đọc được giao diện'
  Check ((Api $nd PUT '/api/theme' @{ s = @{} }).code -eq 403) 'chưa đổi mật khẩu mặc định: không sửa được giao diện mặc định'
  # Lần đăng nhập đầu: tự cập nhật thông tin cá nhân được (trước khi đổi mật khẩu), nhưng không sửa tài khoản khác
  $r = Api $nd PUT '/api/profile' @{ fullname = 'Người Nhập Danh Sách'; chucDanh = 'Chuyên viên'; soDienThoai = '0912345678' }
  Check ($r.code -eq 200 -and (Api $nd GET '/api/profile').json.chucDanh -eq 'Chuyên viên') 'chưa đổi mật khẩu mặc định: tự cập nhật thông tin cá nhân được'
  Check ((Api $nd PUT '/api/users/1' @{ fullname = 'X' }).code -eq 403) 'chưa đổi mật khẩu mặc định: không sửa được tài khoản khác'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_nhapqt_1'; fullname = 'Quản Trị Nhập'; password = '123456'; role = 'admin'; phaiDoiMatKhau = $true }).code -eq 400) 'không tạo Quản trị viên bằng mật khẩu mặc định -> 400'
  Check ((Api $nd POST '/api/password' @{ old = '123456'; new = '123456' }).code -eq 400) 'mật khẩu mới trùng mật khẩu mặc định -> 400'
  Check ((Api $nd POST '/api/password' @{ old = '123456'; new = $pw }).code -eq 200) 'đổi mật khẩu mặc định'
  Check ((Api $nd GET '/api/me').json.user.doiMk -eq $false -and (Api $nd GET '/api/docs').code -eq 200) 'đổi xong: dùng phần mềm bình thường'
  [void](Api $ad POST '/api/users' @{ username = 'tst_taotay_1'; fullname = 'Tạo Tay Thử'; password = $pw; role = 'canbo' })
  $tt = Phien; Check ((Api $tt POST '/api/login' @{ username = 'tst_taotay_1'; password = $pw }).json.user.doiMk -eq $false) 'tài khoản tạo từng người: không bắt đổi mật khẩu'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_nhapds_2'; fullname = 'người nhập  danh sách'; password = '123456'; role = 'canbo' }).code -eq 409) 'nhập danh sách: họ tên trùng (khác hoa/thường, khoảng trắng) -> 409'
  Check ((Api $nd POST '/api/users' @{ username = 'tst_nhapds_3'; fullname = 'Z'; password = '123456'; role = 'canbo' }).code -eq 403) 'văn thư tạo tài khoản -> 403'
  $vt = Phien; Check ((Api $vt POST '/api/login' @{ username = 'tst_vanthu_1'; password = $pw }).code -eq 200) 'văn thư đăng nhập'
  $cb = Phien; Check ((Api $cb POST '/api/login' @{ username = 'tst_canbo_1'; password = $pw }).code -eq 200) 'cán bộ đăng nhập'
  Check ((Api $cb GET '/api/users').code -eq 403) 'cán bộ xem danh sách tài khoản -> 403'
  $r = Api $cb GET '/api/names'
  $nm = @($r.json)
  Check ($r.code -eq 200 -and ($nm | Where-Object { $_.fullname -eq 'Cán Bộ Thử' -and $_.role -eq 'canbo' }) -and $nm[0].role -eq 'canbo') 'GET /api/names: danh sách cán bộ đang hoạt động, cán bộ xếp trước'
  Check (-not ($nm[0].PSObject.Properties.Name | Where-Object { $_ -in 'pwhash', 'salt', 'soDienThoai', 'email' })) 'GET /api/names không kèm mật khẩu / thông tin cá nhân'
  Check ((Api $an GET '/api/names').code -eq 401) 'GET /api/names khi chưa đăng nhập -> 401'
  $cbId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_canbo_1' }).id
  Check ((Api $ad PUT "/api/users/$cbId" @{ active = 'abc' }).code -eq 400) 'trạng thái hoạt động không hợp lệ -> 400'
  Check ((Api $ad GET "/api/users/$cbId").json.active -eq 1) 'tài khoản không bị khóa nhầm'
  Check ((Api $vt POST '/api/backup/pick').code -eq 403) 'văn thư mở cửa sổ chọn bản sao lưu -> 403'
  Check ((Api $vt POST '/api/backup/thu-muc').code -eq 403) 'văn thư mở thư mục sao lưu -> 403'

  Nhom 'Văn bản đến'
  $nam = (Get-Date).Year; $nay = (Get-Date).ToString('yyyy-MM-dd')
  $d1 = @{ soDen = 1; ngayDen = $nay; soKyHieu = '12/UBND-VP'; ngayVB = $nay; coQuan = 'UBND Xã Thử'; trichYeu = 'V/v kiểm thử'; nguoiXL = 'Cán Bộ Thử'; hanXL = $nay }
  $r = Api $vt POST '/api/docs' $d1
  Check ($r.code -eq 200 -and $r.json.id -gt 0) 'văn thư vào sổ văn bản'
  $id1 = $r.json.id
  Check ((Api $vt POST '/api/docs' $d1).code -eq 409) 'trùng số đến trong năm -> 409'
  Check ((Api $vt POST '/api/docs' @{ soDen = 2; ngayDen = $nay; soKyHieu = 'x'; coQuan = 'y' }).code -eq 400) 'thiếu trích yếu -> 400'
  $d5 = $d1.Clone(); $d5.soDen = 5
  Check ((Api $cb POST '/api/docs' $d5).code -eq 403) 'cán bộ vào sổ -> 403'
  Check ((Api $vt GET "/api/docs/next?nam=$nam").json.soDen -eq 2) 'số đến tiếp theo = 2'
  $r = Api $vt POST '/api/docs' @{ soDen = 2; ngayDen = $nay; soKyHieu = '99/BC'; coQuan = 'Sở Thử'; trichYeu = 'Không giao' }
  $id2 = $r.json.id
  Check ((Api $cb GET "/api/docs/$id2").code -eq 403) 'cán bộ xem văn bản không giao cho mình -> 403'
  Check ((Api $cb GET "/api/docs/$id1").code -eq 200) 'cán bộ xem văn bản được giao'
  Check (@((Api $cb GET '/api/docs').json).Count -eq 1) 'danh sách của cán bộ chỉ có văn bản được giao'
  $r = Api $cb PUT "/api/docs/$id1" @{ trangThai = 'Đang xử lý'; nguoiXL = 'Người Khác' }
  Check ($r.code -eq 200 -and $r.json.trangThai -eq 'Đang xử lý' -and $r.json.nguoiXL -eq 'Cán Bộ Thử') 'cán bộ sửa trạng thái, không đổi được người xử lý'

  Nhom 'Văn bản trùng (cảnh báo khi vào sổ)'
  $q = '/api/docs/trung?soKyHieu=' + [uri]::EscapeDataString(' 12/ubnd-vp ') + '&coQuan=' + [uri]::EscapeDataString('ubnd  xã thử') + "&ngayVB=$nay"
  $r = Api $vt GET $q
  Check (@($r.json).Count -eq 1 -and @($r.json)[0].id -eq $id1) 'tìm thấy văn bản trùng (không phân biệt hoa/thường, khoảng trắng)'
  Check (@((Api $vt GET "$q&id=$id1").json).Count -eq 0) 'bỏ qua chính văn bản đang sửa'
  Check (@((Api $vt GET ($q -replace 'ngayVB=[^&]*', 'ngayVB=2000-01-01')).json).Count -eq 0) 'khác ngày ban hành -> không trùng'
  Check ((Api $cb GET $q).code -eq 403) 'cán bộ gọi kiểm tra trùng -> 403'

  Nhom 'Lịch sử thay đổi'
  $r = Api $ad GET "/api/docs/$id1/lich-su"
  $acts = @($r.json | ForEach-Object { $_.action })
  Check ($r.code -eq 200 -and $acts -contains 'Vào sổ' -and $acts -contains 'Sửa') 'có "Vào sổ" và "Sửa"'
  Check ((@($r.json) | Where-Object { $_.action -eq 'Sửa' }).fullname -eq 'Cán Bộ Thử') 'ghi đúng họ tên người sửa'
  Check ((Api $cb GET "/api/docs/$id2/lich-su").code -eq 403) 'cán bộ xem lịch sử văn bản không giao -> 403'

  Nhom 'Ý kiến trao đổi'
  Check ((Api $cb POST "/api/docs/$id1/y-kien" @{ noiDung = '   ' }).code -eq 400) 'ý kiến rỗng -> 400'
  Check ((Api $cb POST "/api/docs/$id1/y-kien" @{ noiDung = ('x' * 2001) }).code -eq 400) 'ý kiến quá 2000 ký tự -> 400'
  $r = Api $cb POST "/api/docs/$id1/y-kien" @{ noiDung = 'Đã nhận, đang xử lý' }
  Check ($r.code -eq 200 -and @($r.json).Count -eq 1 -and @($r.json)[0].fullname -eq 'Cán Bộ Thử') 'cán bộ gửi ý kiến'
  $r = Api $vt POST "/api/docs/$id1/y-kien" @{ noiDung = 'Đề nghị báo cáo trước thứ Sáu' }
  $ykVt = @($r.json)[1].id; $ykCb = @($r.json)[0].id
  Check (@($r.json).Count -eq 2) 'văn thư trả lời'
  Check ((Api $cb POST "/api/docs/$id2/y-kien" @{ noiDung = 'x' }).code -eq 403) 'cán bộ gửi ý kiến vào văn bản không giao -> 403'
  Check ((Api $cb DELETE "/api/y-kien/$ykVt").code -eq 403) 'cán bộ xóa ý kiến của người khác -> 403'
  Check ((Api $cb DELETE "/api/y-kien/$ykCb").code -eq 200) 'cán bộ xóa ý kiến của mình'
  Check ((Api $ad DELETE "/api/y-kien/$ykVt").code -eq 200) 'quản trị viên xóa ý kiến bất kỳ'
  Check ((Api $ad POST "/api/docs/999999/y-kien" @{ noiDung = 'x' }).code -eq 404) 'văn bản không có -> 404'
  $r = Api $cb POST "/api/docs/$id1/y-kien" @{ khac = 'x' }
  Check ($r.code -eq 400) "gửi ý kiến thiếu trường noiDung -> 400 (được $($r.code))"
  $ykRac = @((Api $vt POST "/api/docs/$id2/y-kien" @{ noiDung = 'sẽ bị xóa cùng văn bản' }).json)[-1].id
  Nhom 'Thùng rác'
  $r = Api $ad DELETE "/api/docs/$id2"
  Check ($r.code -eq 200 -and $r.json.thungRac -eq $true) 'xóa lần 1: chuyển vào Thùng rác'
  Check (-not (@((Api $ad GET '/api/docs').json) | Where-Object { $_.id -eq $id2 })) 'văn bản trong Thùng rác không hiện ở danh sách'
  $r = Api $ad GET '/api/thung-rac'
  Check ($r.code -eq 200 -and (@($r.json.ds) | Where-Object { $_.id -eq $id2 }).xoaBoiTen -eq 'Quản Trị Thử') 'GET /api/thung-rac có văn bản, đúng người xóa'
  Check ((Api $vt GET '/api/thung-rac').code -eq 403) 'văn thư xem Thùng rác -> 403'
  Check ((Api $vt GET "/api/docs/$id2").code -eq 404) 'văn thư mở văn bản trong Thùng rác -> 404'
  Check ((Api $ad GET "/api/docs/$id2").code -eq 200) 'quản trị viên vẫn xem được'
  Check ((Api $ad PUT "/api/docs/$id2" @{ ghiChu = 'x' }).code -eq 400) 'sửa văn bản trong Thùng rác -> 400'
  Check ((Api $ad DELETE "/api/y-kien/$ykRac").code -eq 400) 'xóa ý kiến của văn bản trong Thùng rác -> 400'
  $r = Api $vt POST '/api/docs' @{ soDen = 2; ngayDen = $nay; soKyHieu = 'k'; coQuan = 'k'; trichYeu = 'k' }
  Check ($r.code -eq 409 -and $r.json.error -like '*Thùng rác*') 'số đến của văn bản trong Thùng rác vẫn giữ -> 409, có hướng dẫn'
  Check ((Api $vt POST "/api/docs/$id2/khoi-phuc").code -eq 404) 'văn thư khôi phục (không thấy văn bản trong Thùng rác) -> 404'
  Check ((Api $ad POST "/api/docs/$id2/khoi-phuc").code -eq 200) 'quản trị viên khôi phục'
  Check ((@((Api $ad GET '/api/docs').json) | Where-Object { $_.id -eq $id2 }) -ne $null) 'đã khôi phục: hiện lại ở danh sách'
  Check ((Api $ad POST "/api/docs/$id2/khoi-phuc").code -eq 400) 'khôi phục văn bản không ở Thùng rác -> 400'
  [void](Api $ad DELETE "/api/docs/$id2")
  Check ((Api $ad DELETE "/api/docs/$id2").code -eq 409) 'xóa lần nữa không chọn cách xử lý tệp (màn hình cũ) -> 409, không xóa hẳn'
  Check ((Api $ad GET "/api/docs/$id2").code -eq 200) 'văn bản vẫn còn trong Thùng rác'
  Check ((Api $ad DELETE "/api/docs/$($id2)?tep=xoa").code -eq 200) 'xóa văn bản đang ở Thùng rác (đã chọn cách xử lý tệp): xóa vĩnh viễn'
  Check ((Api $ad GET "/api/docs/$id2/y-kien").code -eq 404) 'ý kiến của văn bản đã xóa vĩnh viễn không còn'
  $acts = @((Api $ad GET '/api/log').json | Where-Object { $_.docId -eq $id2 } | ForEach-Object { $_.action })
  Check ($acts -contains 'Chuyển vào thùng rác' -and $acts -contains 'Khôi phục từ thùng rác' -and $acts -contains 'Xóa vĩnh viễn') 'nhật ký ghi đủ các bước Thùng rác'

  Nhom 'Chống ghi đè khi hai người cùng sửa'
  $cu = (Api $vt GET "/api/docs/$id1").json.capNhat
  Check ((Api $ad PUT "/api/docs/$id1" @{ ghiChu = 'A sửa'; _capNhat = $cu }).code -eq 200) 'người A lưu (đúng bản đang mở)'
  $r = Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'B sửa trên bản cũ'; _capNhat = $cu }
  Check ($r.code -eq 409 -and $r.json.error -like '*Quản Trị Thử*') 'người B lưu trên bản cũ -> 409, báo tên người vừa sửa'
  Check ((Api $vt GET "/api/docs/$id1").json.ghiChu -eq 'A sửa') 'thay đổi của A được giữ nguyên'
  Check ((Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'B sửa lại'; _capNhat = (Api $vt GET "/api/docs/$id1").json.capNhat }).code -eq 200) 'B mở lại rồi lưu -> 200'
  Check ((Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'không gửi capNhat' }).code -eq 200) 'không gửi _capNhat (bản cũ) vẫn lưu được'

  Nhom 'Tệp đính kèm'
  function Tai($sess, $ten) {
    try { $r = Invoke-WebRequest "$B/api/docs/$id1/files?name=$([uri]::EscapeDataString($ten))" -Method POST -WebSession $sess -Headers @{ 'X-VBD' = '1' } -Body ([Text.Encoding]::UTF8.GetBytes('noi dung thu')) -ContentType 'application/octet-stream' -UseBasicParsing
      return @{ code = [int]$r.StatusCode; json = ($r.Content | ConvertFrom-Json) } }
    catch { return @{ code = [int]$_.Exception.Response.StatusCode; text = $_.ErrorDetails.Message } }
  }
  $r = Tai $vt 'hoa-don.pdf.exe'
  Check ($r.code -eq 400 -and $r.text -like '*mã độc*') 'tệp chương trình (.exe) -> 400'
  foreach ($t in 'msc', 'chm', 'application', 'msp', 'url', 'xll', 'appinstaller', 'settingcontent-ms') { Check ((Tai $vt "tai-lieu.$t").code -eq 400) "tệp chạy được khi bấm đúp (.$t) -> 400" }
  Check ((Tai $vt 'macro.VBS').code -eq 400) 'đuôi viết hoa (.VBS) cũng bị chặn'
  $r = Tai $vt 'cong van.pdf'
  Check ($r.code -eq 200 -and $r.json.id -gt 0) 'tệp PDF tải lên được'
  $fid = $r.json.id
  $r = Api $vt GET "/api/files/$fid"
  Check ($r.code -eq 200 -and $r.headers['Content-Disposition'] -like 'inline*') 'tải về PDF: mở xem trực tiếp'
  Check ((Api $cb DELETE "/api/files/$fid").code -eq 403) 'cán bộ xóa tệp người khác tải lên -> 403'
  $r = Api $vt DELETE "/api/files/$fid"
  Check ($r.code -eq 200 -and $null -eq $r.json.canhBao) 'văn thư xóa tệp (xóa được cả tệp trên đĩa, không cảnh báo)'
  Check (@(Get-ChildItem (Join-Path $tmp 'data\files') -Recurse -File -Filter '*cong_van.pdf').Count -eq 0) 'tệp đã xóa không còn trong data\files'
  $r = Tai $vt 'bao "cao" <A|B>.pdf'
  Check ($r.code -eq 200 -and $r.json.name -eq 'bao _cao_ _A_B_.pdf') "tên tệp có ký tự cấm của Windows -> 200, đổi thành '_' (được $($r.code) $($r.json.name))"
  [void](Api $vt DELETE "/api/files/$($r.json.id)")
  Check ((Api $ad POST '/api/files/999999/thu-muc').code -eq 404) 'mở thư mục của tệp không có -> 404'
  Check ((Api $an POST '/api/files/1/thu-muc').code -eq 401) 'mở thư mục tệp khi chưa đăng nhập -> 401'
  $r = Api $vt POST '/api/docs' @{ soDen = 7; ngayDen = $nay; soKyHieu = '7/TM'; coQuan = 'Sở Thử'; trichYeu = 'Tệp không giao' }
  $id7 = $r.json.id
  $r = Invoke-WebRequest "$B/api/docs/$id7/files?name=rieng.pdf" -Method POST -WebSession $vt -Headers @{ 'X-VBD' = '1' } -Body ([Text.Encoding]::UTF8.GetBytes('x')) -ContentType 'application/octet-stream' -UseBasicParsing
  $f7 = ($r.Content | ConvertFrom-Json).id
  Check ((Api $cb POST "/api/files/$f7/thu-muc").code -eq 403) 'cán bộ mở thư mục tệp của văn bản không giao -> 403'
  [void](Api $ad DELETE "/api/docs/$id7"); [void](Api $ad DELETE "/api/docs/$($id7)?tep=xoa")

  Nhom 'Đã xem'
  [void](Api $cb GET "/api/docs/$id1")
  $x = @((Api $ad GET "/api/docs/$id1").json.xem)
  Check ($x.Count -eq 1 -and $x[0].fullname -eq 'Cán Bộ Thử' -and $x[0].at) 'chi tiết văn bản: cán bộ được giao đã xem, có thời điểm'
  $uid = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_canbo_1' }).id
  $ykMoi = @((Api $cb POST "/api/docs/$id1/y-kien" @{ noiDung = 'trước khi đổi tên đăng nhập' }).json)[-1].id
  Check ((Api $ad PUT "/api/users/$uid" @{ username = 'tst_canbo_2' }).code -eq 200) 'đổi tên đăng nhập cán bộ'
  Check ([bool]@((Api $ad GET "/api/docs/$id1").json.xem)[0].at) 'sau khi đổi tên đăng nhập: vẫn tính đã xem'
  Check ((Api $cb DELETE "/api/y-kien/$ykMoi").code -eq 200) 'sau khi đổi tên đăng nhập: vẫn xóa được ý kiến của mình'
  [void](Api $ad PUT "/api/users/$uid" @{ username = 'tst_canbo_1' })
  $cu = (Api $vt GET "/api/docs/$id1").json.capNhat   # văn thư đang mở biểu mẫu sửa
  [void](Api $ad PUT "/api/users/$uid" @{ fullname = 'Cán Bộ Đổi Tên' })
  Check ((Api $vt GET "/api/docs/$id1").json.nguoiXL -like '*Cán Bộ Đổi Tên*') 'đổi họ tên cán bộ: văn bản đã giao đổi theo tên mới'
  Check ((Api $vt PUT "/api/docs/$id1" @{ nguoiXL = 'Cán Bộ Thử'; ghiChu = 'biểu mẫu mở trước khi đổi tên'; _capNhat = $cu }).code -eq 409) 'lưu biểu mẫu mở trước khi đổi họ tên -> 409, không ghi tên cũ đè lên'
  Check ((Api $vt GET "/api/docs/$id1").json.nguoiXL -like '*Cán Bộ Đổi Tên*') 'người xử lý vẫn là tên mới'
  [void](Api $ad PUT "/api/users/$uid" @{ fullname = 'Cán Bộ Thử' })
  $xlCu = (Api $ad GET "/api/docs/$id1").json.nguoiXL
  [void](Api $ad POST '/api/users' @{ username = 'tst_xemthu_1'; fullname = 'Người Xem Thử'; password = $pw; role = 'canbo' })
  [void](Api $ad PUT "/api/docs/$id1" @{ nguoiXL = "$xlCu, Người Xem Thử" })
  $xs = Phien; [void](Api $xs POST '/api/login' @{ username = 'tst_xemthu_1'; password = $pw }); [void](Api $xs GET "/api/docs/$id1")
  $ykXoa = @((Api $xs POST "/api/docs/$id1/y-kien" @{ noiDung = 'ý kiến của người sẽ bị xóa tài khoản' }).json)[-1].id
  $xid = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_xemthu_1' }).id
  [void](Api $ad DELETE "/api/users/$xid")
  Check ((Api $ad GET "/api/docs/$id1").json.nguoiXL -like '*Người Xem Thử (đã xóa tài khoản)*') 'xóa tài khoản: văn bản đã giao ghi "(đã xóa tài khoản)" sau họ tên'
  [void](Api $ad POST '/api/users' @{ username = 'tst_xemthu_1'; fullname = 'Người Xem Thử'; password = $pw; role = 'canbo' })
  $xs3 = Phien; [void](Api $xs3 POST '/api/login' @{ username = 'tst_xemthu_1'; password = $pw })
  Check ((Api $xs3 GET "/api/docs/$id1").code -eq 403) 'tài khoản mới trùng họ tên người đã xóa KHÔNG tự thấy văn bản đã giao cho người cũ'
  Check (@((Api $xs3 GET '/api/docs').json).Count -eq 0) 'danh sách văn bản của tài khoản mới đó rỗng'
  [void](Api $ad PUT "/api/docs/$id1" @{ nguoiXL = "$xlCu, Người Xem Thử" })   # giao lại cho tài khoản mới
  $nx = @((Api $ad GET "/api/docs/$id1").json.xem) | Where-Object { $_.fullname -eq 'Người Xem Thử' }
  Check ($nx -and -not $nx.at) 'xóa tài khoản rồi tạo lại cùng tên đăng nhập: tài khoản mới chưa xem'
  $yk = @((Api $ad GET "/api/docs/$id1/y-kien").json) | Where-Object { $_.id -eq $ykXoa }
  Check ($yk.fullname -eq 'Người Xem Thử (đã xóa tài khoản)') 'ý kiến của tài khoản đã xóa ghi rõ "(đã xóa tài khoản)"'
  $xs2 = Phien; [void](Api $xs2 POST '/api/login' @{ username = 'tst_xemthu_1'; password = $pw })
  Check ((Api $xs2 DELETE "/api/y-kien/$ykXoa").code -eq 403) 'tài khoản mới trùng tên đăng nhập không xóa được ý kiến của người cũ'
  Check ((Api $ad DELETE "/api/y-kien/$ykXoa").code -eq 200) 'quản trị viên vẫn xóa được ý kiến đó'
  [void](Api $ad PUT "/api/docs/$id1" @{ nguoiXL = $xlCu })
  [void](Api $ad DELETE "/api/users/$((@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_xemthu_1' }).id)")

  Nhom 'Tải danh sách nhanh (ETag 304, nén gzip)'
  $r = Api $ad GET '/api/docs'
  $et = $r.headers['ETag']
  Check ($r.code -eq 200 -and $et) 'GET /api/docs có ETag'
  Check ((Api $ad GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 304) 'không đổi gì -> 304'
  [void](Api $cb GET "/api/docs/$id1"); [void](Api (Phien) POST '/api/login' @{ username = 'tst_canbo_1'; password = $pw }); [void](Api $cb POST '/api/thong-bao/da-doc'); [void](Api $cb PUT '/api/theme/me' @{})
  Check ((Api $ad GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 304) 'người khác chỉ mở xem, đăng nhập, đánh dấu đã đọc, đổi giao diện: sổ không đổi -> vẫn 304'
  [void](Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'đổi để ETag đổi' })
  Check ((Api $ad GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 200) 'có thay đổi -> 200 dữ liệu mới'
  Check ((Api $cb GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 200) 'ETag riêng từng tài khoản'
  # Trình duyệt luôn nhận bản nén (dùng chung cho mọi người xem cả sổ): phải đúng bằng bản không nén, kể cả ngay sau khi có người lưu
  function So($w, [switch]$Nen) {
    $q = [Net.HttpWebRequest]::Create("$B/api/docs"); $q.CookieContainer = $w.Cookies; if ($Nen) { $q.AutomaticDecompression = 'GZip' }
    $k = $q.GetResponse(); try { (New-Object IO.StreamReader($k.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() } finally { $k.Close() }
  }
  $s1 = So $ad -Nen
  Check ($s1.StartsWith('[{') -and $s1 -ceq (So $ad) -and (So $vt -Nen) -ceq $s1) 'danh sách nén giống hệt bản không nén, văn thư nhận cùng cả sổ'
  [void](Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'đổi để bản nén đổi' })
  $s2 = So $ad -Nen; Check ($s2.Contains('đổi để bản nén đổi') -and $s2 -ceq (So $ad)) 'lưu xong: danh sách nén là dữ liệu mới'
  # Danh sách dùng chung trong bộ nhớ: xem chuông không được để lại dấu vết trong đó
  $cot = { (@((Api $ad GET '/api/docs').json)[0].PSObject.Properties.Name | Sort-Object) -join ',' }; $truoc = & $cot
  [void](Api $cb GET '/api/thong-bao'); [void](Api $vt GET '/api/thong-bao'); Check ((& $cot) -eq $truoc) 'xem chuông không làm đổi danh sách văn bản'
  $r = Api $ad GET '/' $null @{ 'Accept-Encoding' = 'gzip' }
  Check ($r.headers['Content-Encoding'] -eq 'gzip') 'trang chính được nén gzip'

  Nhom 'Thông tin liên hệ'
  Check ((Api $ad PUT '/api/contact' @{ coQuan = @{ ten = '  ' }; vanThu = @{} }).code -eq 400) 'thiếu tên cơ quan -> 400'
  Check ((Api $ad PUT '/api/contact' @{ coQuan = @{ ten = 'Đơn vị thử' }; vanThu = @{} }).code -eq 200) 'lưu thông tin liên hệ'
  Check ((Api (Phien) GET '/api/contact').json.coQuan.ten -eq 'Đơn vị thử') 'GET /api/contact: ai cũng đọc được, kể cả chưa đăng nhập'
  Check ((Api $vt PUT '/api/contact' @{ coQuan = @{ ten = 'X' }; vanThu = @{} }).code -eq 403) 'văn thư sửa liên hệ -> 403'

  Nhom 'Sao lưu'
  $r = Api $ad POST '/api/backup'
  Check ($r.code -eq 200 -and $r.json.kiemTra.ok -eq $true -and $r.json.kiemTra.soVB -eq 1) 'sao lưu + kiểm tra bản sao đạt'
  Check ((Api $vt POST '/api/backup').code -eq 403) 'văn thư sao lưu -> 403'
  Check ((Api $ad POST '/api/backup/noi-them' @{ path = (Join-Path $tmp 'www') }).code -eq 400) 'nơi sao lưu thêm trong thư mục phần mềm -> 400'
  $r = Api $ad POST '/api/backup/noi-them' @{ path = $usb }
  Check ($r.code -eq 200) 'đặt nơi sao lưu thêm'
  for ($i = 0; $i -lt 50 -and (Api $ad GET '/api/backups').json.them.dangChep; $i++) { Start-Sleep -Milliseconds 200 }
  Check (@(Get-ChildItem (Join-Path $usb 'QLVB_Sao_luu') -Filter '*_Ban_sao_luu_vao_luc_*_ngay_*.db').Count -ge 1) 'bản sao lưu có ở nơi sao lưu thêm (tên kiểu mới)'
  Check ((Api $ad DELETE '/api/backup/noi-them').code -eq 200) 'bỏ nơi sao lưu thêm'
  # Đánh số tiếp: mất tệp đếm thì lấy số lớn nhất trong tên tệp (cả tên kiểu cũ "Sao_luu_..._STT.db" lẫn kiểu mới "STT_Ban_sao_luu_...")
  $bkd = Join-Path $tmp 'data\backup'
  $cu = Join-Path $bkd 'Sao_luu_00-00-00_01-01-2020_500.db'; Set-Content $cu 'x'; (Get-Item $cu).LastWriteTime = (Get-Date).AddDays(-100)
  Remove-Item (Join-Path $bkd 'so_thu_tu.txt')
  $f1 = (Api $ad POST '/api/backup').json.file
  Check ($f1 -match '^501_Ban_sao_luu_vao_luc_\d\d-\d\d-\d\d_ngay_\d\d-\d\d-\d{4}\.db$') "tên kiểu mới, đánh số tiếp từ tên kiểu cũ ($f1)"
  Remove-Item (Join-Path $bkd 'so_thu_tu.txt'), $cu
  $f2 = (Api $ad POST '/api/backup').json.file
  Check ($f2 -like '502_*') "đánh số tiếp từ tên kiểu mới ($f2)"

  Nhom 'Nhật ký, cảnh báo, tên máy chủ'
  $r = Api $ad GET '/api/log'
  Check (@($r.json | Where-Object { $_.action -eq 'Đăng nhập sai' -and $_.username -eq 'quantri' }).Count -ge 1) 'đăng nhập sai được ghi vào nhật ký'
  Check (@((Api $ad GET "/api/log?tu=$nay&den=$nay").json).Count -ge 1) 'lọc nhật ký theo ngày hôm nay'
  Check (@((Api $ad GET '/api/log?tu=2000-01-01&den=2000-01-02').json).Count -eq 0) 'khoảng ngày không có thao tác -> rỗng'
  Check ((Api $ad GET '/api/log?tu=abc').code -eq 400) 'ngày lọc sai -> 400'
  Check ((Api $vt GET '/api/log').code -eq 403) 'văn thư xem nhật ký -> 403'
  $r = Api $ad GET '/api/me'
  Check ($r.json.mayChu -and $r.json.PSObject.Properties.Name -contains 'canhBao') '/api/me: tên máy chủ + cảnh báo sao lưu (quản trị viên)'
  Check (-not ((Api $vt GET '/api/me').json.PSObject.Properties.Name -contains 'canhBao')) 'văn thư không nhận cảnh báo sao lưu'
  Check ((Get-Content (Join-Path $tmp 'data\nhat-ky-may-chu.txt') -Raw -Encoding UTF8) -like '*Khởi động máy chủ*') 'nhật ký máy chủ ghi ra tệp data\nhat-ky-may-chu.txt'

  Nhom 'Thông tin cá nhân, mật khẩu, giao diện, khôi phục'
  Check ((Api $cb GET '/api/profile').json.username -eq 'tst_canbo_1') 'xem thông tin cá nhân'
  Check ((Api $cb GET '/api/profile').json.phienBan -match '^\d+\.\d\.\d$') 'có số phiên bản cho tiêu đề cửa sổ'
  Check ((Api $cb POST '/api/password' @{ old = 'sai'; new = 'abcdef12' }).code -eq 400) 'đổi mật khẩu, sai mật khẩu cũ -> 400'
  Check ((Api $cb POST '/api/password' @{ old = $pw; new = '123' }).code -eq 400) 'mật khẩu mới quá ngắn -> 400'
  $th = @{ pri = '#15803d'; mode = 'light'; fs = '14'; width = 'none'; density = 'normal'; radius = '6'; header = 'color'; sticky = 'off'; footer = 'fixed' }
  Check ((Api $cb PUT '/api/theme/me' @{ s = $th }).code -eq 200 -and $null -eq (Api $cb GET '/api/theme').json.me.s.style) 'giao diện cá nhân không có "Kiểu giao diện" (máy bản cũ) -> 200, không tự ghi Kiểu'
  $th.style = 'modern'
  Check ((Api $cb PUT '/api/theme/me' @{ s = $th }).code -eq 200 -and (Api $cb GET '/api/theme').json.me.s.style -eq 'modern') 'lưu Kiểu giao diện "Hiện đại"'
  $th.style = 'bento'
  Check ((Api $cb PUT '/api/theme/me' @{ s = $th }).code -eq 200 -and (Api $cb GET '/api/theme').json.me.s.style -eq 'bento') 'lưu Kiểu giao diện "Bento kính"'
  $th.style = 'la'
  Check ((Api $cb PUT '/api/theme/me' @{ s = $th }).code -eq 400) 'Kiểu giao diện không hợp lệ -> 400'
  Check ((Api $cb PUT '/api/theme/me' @{}).code -eq 200) 'về giao diện mặc định (cá nhân)'
  Check ((Api $vt PUT '/api/theme' @{}).code -eq 403) 'văn thư sửa giao diện mặc định -> 403'
  Check ((Api $ad POST '/api/restore' @{ name = 'khong-co.db' }).code -eq 404) 'khôi phục từ tệp không có -> 404'
  Check ((Api $ad POST '/api/restore' @{ name = '..\vanban.db' }).code -eq 400) 'khôi phục với tên có đường dẫn -> 400'
  Check ((Api $vt POST '/api/restore' @{ name = 'x.db' }).code -eq 403) 'văn thư khôi phục -> 403'

  Nhom 'Chủ trì / phối hợp, gia hạn, chuông thông báo'
  $tenCb = (Api $cb GET '/api/profile').json.fullname
  Check ((Api $ad POST '/api/users' @{ username = 'tst_phoihop_1'; fullname = 'Người Phối Hợp'; password = $pw; role = 'canbo' }).code -eq 200) 'tạo tài khoản người phối hợp'
  $ph = Phien; [void](Api $ph POST '/api/login' @{ username = 'tst_phoihop_1'; password = $pw })
  $han1 = (Get-Date).AddDays(10).ToString('yyyy-MM-dd'); $han2 = (Get-Date).AddDays(20).ToString('yyyy-MM-dd')
  $r = Api $vt POST '/api/docs' @{ soDen = 900; ngayDen = $nay; soKyHieu = '900/KH-THU'; coQuan = 'Đơn vị Thử'; trichYeu = 'Văn bản thử phối hợp'; nguoiXL = "$tenCb, Người Phối Hợp"; hanXL = $han1 }
  $idp = $r.json.id
  Check ($r.code -eq 200 -and $r.json.phoiHop.Count -eq 1 -and $r.json.phoiHop[0].fullname -eq 'Người Phối Hợp' -and $null -eq $r.json.phoiHop[0].xongLuc) 'người đầu tiên chủ trì, người sau là phối hợp (chưa báo xong)'
  $tb = (Api $ph GET '/api/thong-bao').json
  Check (@($tb.ds | Where-Object { $_.loai -eq 'giao' -and $_.docId -eq $idp }).Count -eq 1) 'chuông: báo văn bản mới giao, chưa mở'
  [void](Api $ph GET "/api/docs/$idp"); [void](Api $cb GET "/api/docs/$idp")
  Check (@((Api $ph GET '/api/thong-bao').json.ds | Where-Object { $_.docId -eq $idp }).Count -eq 0) 'chuông: mở văn bản rồi thì hết báo'
  Start-Sleep -Milliseconds 1100   # mốc thời gian lưu theo giây
  Check ((Api $cb POST "/api/docs/$idp/phoi-hop" @{ xong = $true }).code -eq 403) 'chủ trì báo xong phần phối hợp -> 403'
  Check ((Api $vt POST "/api/docs/$idp/phoi-hop" @{ xong = $true }).code -eq 403) 'người không phối hợp báo xong -> 403'
  $r = Api $ph POST "/api/docs/$idp/phoi-hop" @{ xong = $true }
  Check ($r.code -eq 200 -and $r.json.phoiHop[0].xongLuc) 'người phối hợp báo xong phần mình'
  Check (@((Api $cb GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'phoiHop' -and $_.docId -eq $idp }).Count -eq 1) 'chuông: chủ trì được báo người phối hợp đã xong'
  Check ((Api $vt PUT "/api/docs/$idp" @{ hanXL = $han2; lyDoGiaHan = ('x' * 501) }).code -eq 400) 'lý do gia hạn quá 500 ký tự -> 400'
  $r = Api $vt PUT "/api/docs/$idp" @{ hanXL = $han2; lyDoGiaHan = 'Chờ ý kiến lãnh đạo' }
  Check ($r.code -eq 200 -and $r.json.hanXL -eq $han2 -and $r.json.giaHan.Count -eq 1 -and $r.json.giaHan[0].hanCu -eq $han1 -and $r.json.giaHan[0].hanMoi -eq $han2 -and $r.json.giaHan[0].lyDo -eq 'Chờ ý kiến lãnh đạo') 'gia hạn: lưu hạn cũ, hạn mới, lý do'
  Check (@((Api $vt GET "/api/docs/$idp/lich-su").json | Where-Object { $_.detail -like '*Lý do đổi hạn: Chờ ý kiến lãnh đạo*' }).Count -eq 1) 'gia hạn: lịch sử thay đổi ghi lý do'
  Check (@((Api $ph GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'giaHan' -and $_.docId -eq $idp }).Count -eq 1) 'chuông: người xử lý được báo gia hạn'
  [void](Api $vt POST "/api/docs/$idp/y-kien" @{ noiDung = 'Đề nghị khẩn trương' })
  Check (@((Api $cb GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'yKien' -and $_.docId -eq $idp }).Count -eq 1) 'chuông: báo ý kiến mới của người khác'
  Check (@((Api $vt GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'yKien' -and $_.docId -eq $idp }).Count -eq 0) 'chuông: không báo ý kiến của chính mình'
  Check ((Api $cb POST '/api/thong-bao/da-doc').code -eq 200 -and (Api $cb GET '/api/thong-bao').json.soMoi -eq 0) 'chuông: đánh dấu đã đọc'
  $tbCu = (Api $cb GET '/api/thong-bao').json.cu
  Check ((@($tbCu | Where-Object { $_.loai -eq 'yKien' -and $_.docId -eq $idp }).Count -eq 1) -and (@($tbCu | Where-Object { $_.loai -eq 'phoiHop' -and $_.docId -eq $idp }).Count -eq 1)) 'chuông: thông báo đã đọc vẫn xem lại được (mục cu)'
  Check (@((Api $ph GET '/api/thong-bao').json.cu | Where-Object { $_.loai -eq 'giao' -and $_.docId -eq $idp }).Count -eq 1) 'chuông: văn bản giao đã mở nằm trong thông báo cũ'
  # Ý kiến đến sau khi danh sách đã hiện, trước lúc bấm "Đánh dấu đã đọc": người bấm chưa thấy nên phải còn là mới
  Start-Sleep -Milliseconds 1100; $tbLuc = (Api $cb GET '/api/thong-bao').json.luc   # không chờ: ý kiến đến ngay trong cùng một giây cũng không được mất
  [void](Api $vt POST "/api/docs/$idp/y-kien" @{ noiDung = 'Đến sau khi mở chuông' })
  $r = Api $cb POST '/api/thong-bao/da-doc' @{ luc = $tbLuc }
  Check ($r.code -eq 200 -and @((Api $cb GET '/api/thong-bao').json.ds | Where-Object { $_.noiDung -eq 'Đến sau khi mở chuông' }).Count -eq 1) 'chuông: đánh dấu đã đọc không xóa ý kiến đến sau khi danh sách hiện'
  Check ((Api $cb POST '/api/thong-bao/da-doc' @{ luc = 'abc' }).code -eq 400) 'chuông: mốc đã đọc sai dạng -> 400'
  [void](Api $cb POST '/api/thong-bao/da-doc' @{ luc = '2099-01-01 00:00:00' }); Start-Sleep -Milliseconds 1100
  [void](Api $vt POST "/api/docs/$idp/y-kien" @{ noiDung = 'Sau mốc tương lai' })
  Check ((Api $cb GET '/api/thong-bao').json.soMoi -eq 1) 'chuông: mốc ở tương lai không che thông báo mới'
  $r = Api $ph POST "/api/docs/$idp/phoi-hop" @{ xong = $false }
  Check ($r.code -eq 200 -and $null -eq $r.json.phoiHop[0].xongLuc) 'người phối hợp bỏ báo xong'
  Check ((Api $ph PUT "/api/docs/$idp" @{ hanXL = $han1 }).code -eq 200 -and (Api $ph GET "/api/docs/$idp").json.giaHan.Count -eq 2) 'đổi hạn ở biểu mẫu (không lý do) cũng ghi lịch sử gia hạn'
  [void](Api $ph POST "/api/docs/$idp/phoi-hop" @{ xong = $true })
  [void](Api $vt PUT "/api/docs/$idp" @{ nguoiXL = $tenCb })
  $r = Api $vt PUT "/api/docs/$idp" @{ nguoiXL = "$tenCb, Người Phối Hợp" }
  Check ($r.code -eq 200 -and $null -eq $r.json.phoiHop[0].xongLuc) 'bỏ người phối hợp rồi giao lại: không giữ trạng thái "đã xong" cũ'

  Nhom 'Tìm theo chữ trong tệp PDF đính kèm'
  # PDF tối giản kiểu Word/Edge xuất ra: phông Type0 + bảng ToUnicode (mỗi ký tự một mã 2 byte), nội dung nén Flate
  function TaoPdf([string]$chu) {
    $ma = New-Object 'System.Collections.Generic.Dictionary[char,int]'
    foreach ($c in $chu.ToCharArray()) { if (-not $ma.ContainsKey($c)) { $ma[$c] = $ma.Count + 1 } }
    $hex = -join ($chu.ToCharArray() | ForEach-Object { '{0:X4}' -f $ma[$_] })
    $cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def 1 begincodespacerange <0000> <FFFF> endcodespacerange $($ma.Count) beginbfchar`n" +
      (-join ($ma.Keys | ForEach-Object { "<{0:X4}> <{1:X4}>`n" -f $ma[$_], [int]$_ })) + "endbfchar endcmap end end"
    $ms = New-Object IO.MemoryStream; $ms.WriteByte(0x78); $ms.WriteByte(0x9C)
    $z = New-Object IO.Compression.DeflateStream($ms, [IO.Compression.CompressionMode]::Compress, $true)
    $b = [Text.Encoding]::ASCII.GetBytes("BT /F1 12 Tf 50 700 Td <$hex> Tj ET"); $z.Write($b, 0, $b.Length); $z.Close()
    $nd = $ms.ToArray(); $l1 = [Text.Encoding]::GetEncoding(28591); $o = New-Object IO.MemoryStream
    $ghi = { param($t) $x = $l1.GetBytes($t); $o.Write($x, 0, $x.Length) }
    & $ghi "%PDF-1.4`n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj`n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj`n"
    & $ghi "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj`n"
    & $ghi "4 0 obj << /Type /Font /Subtype /Type0 /BaseFont /Thu /Encoding /Identity-H /ToUnicode 6 0 R >> endobj`n"
    & $ghi "5 0 obj << /Length $($nd.Length) /Filter /FlateDecode >>`nstream`n"; $o.Write($nd, 0, $nd.Length); & $ghi "`nendstream endobj`n"
    & $ghi "6 0 obj << /Length $($cmap.Length) >>`nstream`n$cmap`nendstream endobj`ntrailer << /Root 1 0 R >>`n%%EOF"
    return $o.ToArray()
  }
  function TaiPdf($sess, $docId, $ten, [byte[]]$data) {
    $r = Invoke-WebRequest "$B/api/docs/$docId/files?name=$([uri]::EscapeDataString($ten))" -Method POST -WebSession $sess -Headers @{ 'X-VBD' = '1' } -Body $data -ContentType 'application/octet-stream' -UseBasicParsing
    return [int]$r.StatusCode
  }
  Check ((TaiPdf $vt $idp 'ke-hoach.pdf' (TaoPdf 'Kế hoạch diễn tập phòng cháy chữa cháy tại khu dân cư Đồng Tâm')) -eq 200) 'tải PDF có chữ tiếng Việt lên'
  $kq = $null
  for ($i = 0; $i -lt 40; $i++) { $kq = @((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString('dien tap PHONG chay'))").json); if ($kq.Count) { break }; Start-Sleep -Milliseconds 250 }
  Check ($kq.Count -eq 1 -and $kq[0].docId -eq $idp -and $kq[0].name -eq 'ke-hoach.pdf' -and $kq[0].trich -like '*diễn tập phòng cháy*') 'tìm không dấu, không phân biệt hoa thường: thấy đúng tệp, kèm đoạn trích có dấu'
  Check (@((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString('Đồng Tâm'))").json).Count -eq 1) 'tìm có dấu'
  Check (@((Api $vt GET "/api/docs/tim-tep?q=khongcochunay").json).Count -eq 0) 'chữ không có trong tệp: không thấy'
  Check (@((Api $vt GET "/api/docs/tim-tep?q=k").json).Count -eq 0) 'tìm 1 ký tự: không tìm'
  Check (@((Api $ph GET "/api/docs/tim-tep?q=dong%20tam").json).Count -eq 1) 'cán bộ được giao văn bản: tìm thấy'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_khonggiao_1'; fullname = 'Không Được Giao'; password = $pw; role = 'canbo' }).code -eq 200) 'tạo cán bộ không được giao'
  $kg = Phien; [void](Api $kg POST '/api/login' @{ username = 'tst_khonggiao_1'; password = $pw })
  Check (@((Api $kg GET "/api/docs/tim-tep?q=dong%20tam").json).Count -eq 0) 'cán bộ không được giao: không thấy tệp của văn bản đó'
  Check ((Api $an GET "/api/docs/tim-tep?q=dong%20tam").code -eq 401) 'chưa đăng nhập tìm trong tệp -> 401'

  Nhom 'Sửa tài khoản: báo lỗi thì không ghi gì'
  [void](Api $ad POST '/api/users' @{ username = 'tst_ghimot_1'; fullname = 'Ghi Một Phần'; password = $pw; role = 'canbo' })
  $gm = Phien; [void](Api $gm POST '/api/login' @{ username = 'tst_ghimot_1'; password = $pw })
  $gmId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_ghimot_1' }).id
  $idg = (Api $vt POST '/api/docs' @{ soDen = 910; ngayDen = $nay; soKyHieu = '910/T'; coQuan = 'Đơn vị Thử'; trichYeu = 'Thử sửa tài khoản'; nguoiXL = 'Ghi Một Phần'; hanXL = $han1 }).json.id
  $ykg = @((Api $gm POST "/api/docs/$idg/y-kien" @{ noiDung = 'của tôi' }).json)[-1].id
  Check ((Api $ad PUT "/api/users/$gmId" @{ username = 'tst_ghimot_2'; soDienThoai = 'abc' }).code -eq 400) 'đổi tên đăng nhập kèm số điện thoại sai -> 400'
  Check ((Api $gm DELETE "/api/y-kien/$ykg").code -eq 200) 'lần lưu bị lỗi không chuyển ý kiến sang tên đăng nhập mới (vẫn xóa được ý kiến của mình)'
  Check ((Api $ad PUT "/api/users/$gmId" @{ chucDanh = 'Không được ghi'; password = '12' }).code -eq 400) 'sửa chức danh kèm mật khẩu quá ngắn -> 400'
  Check (-not (Api $ad GET "/api/users/$gmId").json.chucDanh) 'lần lưu bị lỗi không ghi chức danh'

  # Quản trị viên tự đổi cả hai tên trong một lần lưu: "sửa gần nhất" phải theo tên đăng nhập mới
  [void](Api $ad POST '/api/users' @{ username = 'tst_tudoi_1'; fullname = 'Quản Trị Tự Đổi'; password = $pw; role = 'admin' })
  $td = Phien; [void](Api $td POST '/api/login' @{ username = 'tst_tudoi_1'; password = $pw })
  $tdId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_tudoi_1' }).id
  $idt = (Api $vt POST '/api/docs' @{ soDen = 914; ngayDen = $nay; soKyHieu = '914/T'; coQuan = 'Đơn vị Thử'; trichYeu = 'Thử tự đổi tên'; nguoiXL = 'Quản Trị Tự Đổi' }).json.id
  $s3 = So $cb -Nen; Check ((So $ad -Nen).Contains('Thử tự đổi tên') -and -not $s3.Contains('Thử tự đổi tên') -and $s3 -ceq (So $cb)) 'danh sách nén của cán bộ không có văn bản của người khác'
  $r = Api $td PUT "/api/users/$tdId" @{ username = 'tst_tudoi_2'; fullname = 'Quản Trị Tên Mới' }
  $x = (Api $ad GET "/api/docs/$idt").json
  Check ($r.code -eq 200 -and $x.nguoiXL -eq 'Quản Trị Tên Mới' -and $x.capNhatBoiTen -eq 'Quản Trị Tên Mới') "tự đổi cả tên đăng nhập lẫn họ tên: văn bản hiện đúng người sửa gần nhất (được $($x.capNhatBoiTen))"
  [void](Api $ad DELETE "/api/docs/$idt"); [void](Api $ad DELETE "/api/docs/$($idt)?tep=xoa"); [void](Api $ad DELETE "/api/users/$tdId")

  Nhom 'Họ tên có dấu phẩy, tên trong lịch sử gia hạn'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_dauphay_1'; fullname = 'Nguyễn A, Trần B'; password = $pw; role = 'canbo' }).code -eq 400) 'tạo tài khoản có họ tên chứa dấu phẩy -> 400'
  Check ((Api $gm PUT '/api/profile' @{ fullname = 'Ghi Một Phần, Không Được Giao' }).code -eq 400) 'tự đổi họ tên thêm dấu phẩy (kèm tên người khác) -> 400'
  Check ((Api $ad PUT "/api/users/$gmId" @{ fullname = 'Ghi, Một' }).code -eq 400) 'quản trị viên đổi họ tên có dấu phẩy -> 400'
  Check ((Api $ad GET "/api/docs/$idg").json.nguoiXL -eq 'Ghi Một Phần') 'người xử lý không bị chèn thêm tên'
  [void](Api $ad POST '/api/users' @{ username = 'tst_giahan_1'; fullname = 'Người Gia Hạn'; password = $pw; role = 'vanthu' })
  $gh = Phien; [void](Api $gh POST '/api/login' @{ username = 'tst_giahan_1'; password = $pw })
  $ghId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_giahan_1' }).id
  [void](Api $gh PUT "/api/docs/$idg" @{ hanXL = $han2; lyDoGiaHan = 'thử' })
  [void](Api $ad PUT "/api/users/$ghId" @{ username = 'tst_giahan_2' })
  Check (@((Api $ad GET "/api/docs/$idg").json.giaHan)[0].fullname -eq 'Người Gia Hạn') 'đổi tên đăng nhập: lịch sử gia hạn vẫn hiện họ tên'
  [void](Api $ad DELETE "/api/users/$ghId")
  Check (@((Api $ad GET "/api/docs/$idg").json.giaHan)[0].fullname -eq 'Người Gia Hạn (đã xóa tài khoản)') 'xóa tài khoản: lịch sử gia hạn ghi "(đã xóa tài khoản)"'

  Nhom 'Đuôi tệp cấm có dấu chấm / khoảng trắng ở cuối'
  foreach ($t in 'virus.exe.', 'virus.exe .', 'virus.exe. .') { Check ((Tai $vt $t).code -eq 400) "tệp ""$t"" -> 400 (Windows bỏ dấu chấm cuối nên vẫn là .exe)" }
  foreach ($m in 0x00A0, 0x3000, 0x2003) { Check ((Tai $vt ('virus.exe' + [char]$m + '.')).code -eq 400) ('tệp "virus.exe" + khoảng trắng U+{0:X4} + dấu chấm -> 400' -f $m) }
  $r = Tai $vt 'bao cao.pdf.'
  Check ($r.code -eq 200 -and $r.json.name -eq 'bao cao.pdf') 'tệp hợp lệ có dấu chấm thừa ở cuối: nhận, bỏ dấu chấm'
  if ($r.json.id) { [void](Api $vt DELETE "/api/files/$($r.json.id)") }

  Nhom 'Chuông: chỉ báo "văn bản mới giao" khi được giao'
  [void](Api $ad POST '/api/users' @{ username = 'tst_chuong_1'; fullname = 'Người Nghe Chuông'; password = $pw; role = 'canbo' })
  $nc = Phien; [void](Api $nc POST '/api/login' @{ username = 'tst_chuong_1'; password = $pw })
  $idc = (Api $vt POST '/api/docs' @{ soDen = 911; ngayDen = $nay; soKyHieu = '911/T'; coQuan = 'Đơn vị Thử'; trichYeu = 'Thử chuông'; nguoiXL = 'Người Nghe Chuông' }).json.id
  Start-Sleep -Milliseconds 1100
  [void](Api $nc POST '/api/thong-bao/da-doc'); Start-Sleep -Milliseconds 1100
  [void](Api $vt PUT "/api/docs/$idc" @{ ghiChu = 'chỉ sửa ghi chú' })
  Check (@((Api $nc GET '/api/thong-bao').json.ds | Where-Object { $_.docId -eq $idc }).Count -eq 0) 'đã đánh dấu đã đọc, người khác chỉ sửa ghi chú: không báo giao lại'
  [void](Api $vt PUT "/api/docs/$idc" @{ nguoiXL = 'Không Được Giao' }); [void](Api $vt PUT "/api/docs/$idc" @{ nguoiXL = 'Không Được Giao, Người Nghe Chuông' })
  Check (@((Api $nc GET '/api/thong-bao').json.ds | Where-Object { $_.docId -eq $idc -and $_.loai -eq 'giao' }).Count -eq 1) 'bỏ ra rồi giao lại: có báo'

  Nhom 'Chuông: văn thư chuyển thành cán bộ xử lý'
  [void](Api $ad POST '/api/users' @{ username = 'tst_vtcu_1'; fullname = 'Văn Thư Cũ'; password = $pw; role = 'vanthu' })
  $vc = Phien; [void](Api $vc POST '/api/login' @{ username = 'tst_vtcu_1'; password = $pw })
  $idv = (Api $vc POST '/api/docs' @{ soDen = 913; ngayDen = $nay; soKyHieu = '913/T'; coQuan = 'Đơn vị Thử'; trichYeu = 'Thử đổi vai trò'; nguoiXL = 'Người Nghe Chuông' }).json.id
  Start-Sleep -Milliseconds 1100; [void](Api $nc POST "/api/docs/$idv/y-kien" @{ noiDung = 'Ý kiến nội bộ' })
  function CoBao($sess, $docId) { $x = (Api $sess GET '/api/thong-bao').json; @(@($x.ds) + @($x.cu) | Where-Object { $_.docId -eq $docId }).Count }
  Check ((CoBao $vc $idv) -eq 1) 'văn thư: được báo ý kiến mới trên văn bản mình vào sổ'
  $vcId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_vtcu_1' }).id
  [void](Api $ad PUT "/api/users/$vcId" @{ role = 'canbo' })
  Check ((Api $vc GET "/api/docs/$idv").code -eq 403 -and (CoBao $vc $idv) -eq 0) 'đổi thành cán bộ xử lý: không xem được văn bản thì chuông cũng không báo'

  Nhom 'Chuông, Đã xem: tính riêng từng người'
  [void](Api $ad POST '/api/users' @{ username = 'tst_chuong_2'; fullname = 'Người Thứ Hai'; password = $pw; role = 'canbo' })
  $n2 = Phien; [void](Api $n2 POST '/api/login' @{ username = 'tst_chuong_2'; password = $pw })
  function SoGiao($sess, $docId) { @((Api $sess GET '/api/thong-bao').json.ds | Where-Object { $_.docId -eq $docId -and $_.loai -eq 'giao' }).Count }
  $idr = (Api $vt POST '/api/docs' @{ soDen = 912; ngayDen = $nay; soKyHieu = '912/T'; coQuan = 'Đơn vị Thử'; trichYeu = 'Thử từng người'; nguoiXL = 'Người Nghe Chuông, Người Thứ Hai' }).json.id
  Start-Sleep -Milliseconds 1100
  [void](Api $nc GET "/api/docs/$idr")
  $xem = @((Api $ad GET "/api/docs/$idr").json.xem)
  Check (($xem | Where-Object { $_.fullname -eq 'Người Nghe Chuông' }).at -and -not ($xem | Where-Object { $_.fullname -eq 'Người Thứ Hai' }).at) 'một người mở văn bản: chỉ người đó tính đã xem, người kia vẫn chưa xem'
  Check ((SoGiao $nc $idr) -eq 0 -and (SoGiao $n2 $idr) -eq 1) 'chuông: người đã mở hết báo, người chưa mở vẫn báo'
  [void](Api $n2 POST '/api/thong-bao/da-doc'); Start-Sleep -Milliseconds 1100
  [void](Api $vt PUT "/api/docs/$idr" @{ nguoiXL = 'Người Nghe Chuông, Người Thứ Hai, Không Được Giao' })
  Check ((SoGiao $kg $idr) -eq 1) 'giao thêm người: người mới được báo'
  Check ((SoGiao $n2 $idr) -eq 0 -and (SoGiao $nc $idr) -eq 0) 'giao thêm người: người cũ không bị báo lại'
  [void](Api $vt PUT "/api/docs/$idr" @{ nguoiXL = 'Người Thứ Hai, Không Được Giao' })
  [void](Api $nc POST '/api/thong-bao/da-doc'); Start-Sleep -Milliseconds 1100
  [void](Api $vt PUT "/api/docs/$idr" @{ nguoiXL = 'Người Thứ Hai, Không Được Giao, Người Nghe Chuông' })
  Check ((SoGiao $nc $idr) -eq 1 -and (SoGiao $n2 $idr) -eq 0) 'đã xem, bị bỏ ra rồi giao lại: chỉ người đó được báo lại'
  $ncId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_chuong_1' }).id
  [void](Api $ad PUT "/api/users/$ncId" @{ fullname = 'Người Nghe Chuông Mới' })
  Check ((SoGiao $nc $idr) -eq 1) 'đổi họ tên: thông báo giao chưa xem vẫn còn'
  Start-Sleep -Milliseconds 1100; [void](Api $nc GET "/api/docs/$idr")
  Check ((SoGiao $nc $idr) -eq 0 -and (SoGiao $kg $idr) -eq 1) 'mở văn bản: người đó hết báo, người khác chưa mở vẫn báo'

  Nhom 'Tệp tĩnh: trình duyệt giữ lại, chỉ tải khi có thay đổi'
  $st = Phien; $r = Api $st GET '/assets/theme.css'; $et = $r.headers['ETag']
  Check ($et -and $r.headers['Cache-Control'] -like '*no-cache*') 'tệp tĩnh có ETag, Cache-Control no-cache'
  $h304 = @{ 'If-None-Match' = $(if ($et) { $et } else { '"x"' }) }
  Check ((Api $st GET '/assets/theme.css' $null $h304).code -eq 304) 'tệp không đổi -> 304'
  Add-Content (Join-Path $tmp 'www\assets\theme.css') '/* đổi */' -Encoding UTF8
  Check ((Api $st GET '/assets/theme.css' $null $h304).code -eq 200) 'tệp vừa sửa -> 200, tải bản mới'

  Nhom 'Địa chỉ máy chủ nhập trên máy trạm'
  $nu = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('Launcher').GetMethod('NormalizeUrl')   # nạp từ bộ nhớ: không khóa tệp exe
  Check ($nu.Invoke($null, @('192.168.1.10')) -ceq 'http://192.168.1.10:8080') 'thiếu http và cổng: tự thêm'
  Check ($nu.Invoke($null, @('HTTP://192.168.1.10')) -ceq 'http://192.168.1.10:8080') 'HTTP:// viết hoa: vẫn giữ địa chỉ'
  Check ($nu.Invoke($null, @('Http://may-chu:9000/')) -ceq 'http://may-chu:9000') 'Http://tên máy:cổng: giữ nguyên cổng'

  Check ($nu.Invoke($null, @('http://may-chu:8080/khung/?p=/lien-he/')) -ceq 'http://may-chu:8080') 'dán cả địa chỉ trang: chỉ lấy máy chủ và cổng'
  Check ($nu.Invoke($null, @('192.168.1.10 : 8080')) -ceq 'http://192.168.1.10:8080') 'thừa khoảng trắng: vẫn nhận đúng'
  $ts = $nu.DeclaringType.GetMethod('TestServer')
  Check ($ts.Invoke($null, @($B))) 'nhận ra máy chủ Quản lý văn bản'
  $tm = $nu.DeclaringType.GetMethod('TimMayChu')
  $thay = @(); if ($tm) { $thay = $tm.Invoke($null, @([Net.IPAddress[]]@('127.0.0.1', '127.0.0.9', '169.254.1.1'), [int]$port)) }
  Check ($thay.Count -eq 1 -and $thay[0][0] -eq "127.0.0.1:$port" -and $thay[0][1] -eq (Api $an GET '/api/me').json.mayChu) 'tự tìm máy chủ trong mạng: ra địa chỉ kèm tên máy, mỗi máy chủ một lần'
  $hl = New-Object Net.HttpListener; $hl.Prefixes.Add("http://localhost:$($port + 1)/"); $hl.Start()
  $ps = [PowerShell]::Create().AddScript({ param($h) $c = $h.GetContext(); $c.Response.StatusCode = 404; $c.Response.Close() }).AddArgument($hl); [void]$ps.BeginInvoke()
  Check (-not $ts.Invoke($null, @("http://localhost:$($port + 1)"))) 'phần mềm khác trả lời ở cổng đó: không nhận là máy chủ của mình'
  Check ($tm -and $tm.Invoke($null, @([Net.IPAddress[]]@('127.0.0.1'), [int]($port + 2))).Count -eq 0) 'không có máy chủ nào: danh sách rỗng, không báo lỗi'
  $hl.Stop(); $ps.Dispose()

  Nhom 'Thư mục phần mềm có dấu, hai máy chủ chung dữ liệu'
  $lt = Join-Path $tmp 'Lối tắt thử'
  $cd = Join-Path $tmp 'Phần mềm văn bản'; New-Item -ItemType Directory $cd | Out-Null; Copy-Item $Exe $cd; New-Item -ItemType Directory (Join-Path $cd 'www') | Out-Null
  $p2 = Start-Process (Join-Path $cd $tenExe) -ArgumentList ($port + 2), 'local', '--khong-giao-dien', '--khong-mo-app', "`"--thu-muc=$lt`"" -WorkingDirectory $cd -WindowStyle Hidden -PassThru
  $l = Join-Path $lt 'Quản lý văn bản.lnk'; for ($i = 0; $i -lt 50 -and -not (Test-Path -LiteralPath $l); $i++) { Start-Sleep -Milliseconds 200 }
  Check ((Test-Path -LiteralPath $l) -and (New-Object -ComObject Shell.Application).Namespace($lt).ParseName('Quản lý văn bản.lnk').GetLink.Path -eq (Join-Path $cd $tenExe)) 'thư mục có dấu tiếng Việt: tạo được biểu tượng trỏ đúng phần mềm'
  $p3 = Start-Process (Join-Path $cd $tenExe) -ArgumentList ($port + 3), 'local', '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong' -WorkingDirectory $cd -WindowStyle Hidden -PassThru
  Check ($p3.WaitForExit(8000)) 'máy chủ thứ hai (cổng khác) trên cùng thư mục dữ liệu: không chạy'
  # Bấm đúp phần mềm lần nữa (cùng cổng): chỉ mở cửa sổ, không ghi nhật ký "Khởi động máy chủ", không đụng dữ liệu của máy chủ đang chạy
  $nk = Join-Path $cd 'data\nhat-ky-may-chu.txt'; $truoc = Get-Content -LiteralPath $nk -Raw
  $p5 = Start-Process (Join-Path $cd $tenExe) -ArgumentList ($port + 2), 'local', '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong' -WorkingDirectory $cd -WindowStyle Hidden -PassThru
  Check ($p5.WaitForExit(8000) -and (Get-Content -LiteralPath $nk -Raw) -ceq $truoc) 'mở phần mềm lần hai cùng cổng: tự thoát, không ghi gì vào nhật ký'
  $p2, $p3, $p5 | ForEach-Object { try { Stop-Process -Id $_.Id -Force -ErrorAction Stop } catch {} }
  $mt = Join-Path $tmp 'Máy trạm thử'; New-Item -ItemType Directory $mt | Out-Null; Copy-Item $Exe $mt
  Set-Content (Join-Path $lt 'Quản lý văn bản.url') 'x'   # lối tắt Internet của bản cũ
  $p4 = Start-Process (Join-Path $mt $tenExe) -ArgumentList 'may-tram', "localhost:$port", '--khong-giao-dien', '--khong-mo', "`"--thu-muc=$lt`"" -WorkingDirectory $mt -WindowStyle Hidden -PassThru
  $xong = $p4.WaitForExit(20000); if (-not $xong) { Stop-Process -Id $p4.Id -Force }
  $k = (New-Object -ComObject Shell.Application).Namespace($lt).ParseName('Quản lý văn bản.lnk').GetLink
  Check ($xong -and $k.Path -eq (Join-Path $mt $tenExe) -and $k.Arguments -like 'mo-app http://*') 'máy trạm: biểu tượng trỏ đúng phần mềm, kèm địa chỉ máy chủ'
  Check (-not (Test-Path (Join-Path $lt '*.url'))) 'máy trạm: dọn lối tắt Internet của bản cũ'

  Nhom 'PDF có dãy chữ số rất dài'
  $l1 = [Text.Encoding]::GetEncoding(28591)
  $xau = [byte[]]($l1.GetBytes("%PDF-1.4`n" + ('1' * 60000) + "`n") + (TaoPdf 'Chuỗi chữ số bất thường'))
  [void](TaiPdf $vt $idp 'contents-dai.pdf' ([byte[]]$l1.GetBytes("%PDF-1.4`n3 0 obj << /Type /Page /Contents [" + ('1' * 400000) + "] >> endobj")))   # đọc trước, không được chặn tệp sau
  [void](TaiPdf $vt $idp 'chu-so-dai.pdf' $xau)
  $kq = @()
  for ($i = 0; $i -lt 32 -and -not $kq.Count; $i++) { $kq = @((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString('chữ số bất thường'))").json); Start-Sleep -Milliseconds 250 }
  Check ($kq.Count -eq 1) 'đọc xong trong vài giây, không treo phần đọc chữ'

  Nhom 'PDF kiểu LibreOffice, Ghostscript'
  # Độ dài stream ghi ở đối tượng khác ("/Length 12 0 R"); Contents trỏ tới một đối tượng là mảng
  function DoiPdf([byte[]]$b, $tu, $den, $them) { return [byte[]]$l1.GetBytes(([regex]$tu).Replace($l1.GetString($b), $den, 1).Replace('trailer', "$them`ntrailer")) }
  [void](TaiPdf $vt $idp 'do-dai-gian-tiep.pdf' (DoiPdf (TaoPdf 'Độ dài gián tiếp') '/Length \d+ /Filter' '/Length 12 0 R /Filter' '12 0 obj 999 endobj'))
  [void](TaiPdf $vt $idp 'noi-dung-mang.pdf' (DoiPdf (TaoPdf 'Nội dung dạng mảng') '/Contents 5 0 R' '/Contents 17 0 R' '17 0 obj [5 0 R] endobj'))
  foreach ($c in 'Độ dài gián tiếp', 'Nội dung dạng mảng') {
    $kq = @(); for ($i = 0; $i -lt 20 -and -not $kq.Count; $i++) { $kq = @((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString($c))").json); Start-Sleep -Milliseconds 150 }
    Check ($kq.Count -eq 1) "tìm thấy chữ ""$c"""
  }

  # PDF độc: một mã ký tự ứng với chuỗi rất dài (nhân bộ nhớ) -> bỏ mã đó, vẫn đọc phần còn lại
  $doc = DoiPdf (DoiPdf (TaoPdf 'Xin chào') '6 0 obj << /Length \d+' '6 0 obj << /Length 999999' '') '<0001> <0058>' ('<0001> <' + '0041' * 5000 + '>') ''
  $chu = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('PdfText').GetMethod('Extract').Invoke($null, @(, [byte[]]$doc))
  Check ($chu -eq 'in chào') "PDF có mã ký tự ứng với chuỗi rất dài: bỏ mã đó ($($chu.Length) ký tự)"
  # Một mảng TJ chứa rất nhiều chuỗi: phải dừng ở giới hạn chung, không dồn hết vào bộ nhớ
  $tPdf = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('PdfText'); $dem = [Text.StringBuilder]::new()
  $phong = [Activator]::CreateInstance([Collections.Generic.Dictionary`2].MakeGenericType([string], $tPdf.GetNestedType('Font', 'NonPublic')))
  [void]$tPdf.GetMethod('DocNoiDung', [Reflection.BindingFlags]'NonPublic,Static').Invoke($null, [object[]]@(('[' + ('(' + 'a' * 10000 + ')') * 100 + '] TJ'), $phong, $dem))
  Check ($dem.Length -gt 300000 -and $dem.Length -le 310000) "PDF có mảng chữ rất dài: dừng ở giới hạn chung ($($dem.Length) ký tự)"

  # PDF sửa rồi lưu nối tiếp (trang nằm trong object stream): phải đọc trang của bản sau, không phải bản đầu
  $trang = { param($n, $nd) $o = "3 0 << /Type /Page /Contents $nd 0 R >>"; "$n 0 obj << /Type /ObjStm /N 1 /First 4 /Length $($o.Length) >>`nstream`n$o`nendstream endobj`n" }
  $chuT = { param($n, $c) $o = "BT /F1 12 Tf ($c) Tj ET"; "$n 0 obj << /Length $($o.Length) >>`nstream`n$o`nendstream endobj`n" }
  $noi = [byte[]]$l1.GetBytes("%PDF-1.5`n" + (& $chuT 4 'ban dau') + (& $trang 9 4) + (& $chuT 6 'ban sua') + (& $trang 8 6))
  $doc = $tPdf.GetMethod('Extract').Invoke($null, @(, $noi)); Check ("$doc" -like '*ban sua*') "PDF sửa nối tiếp: đọc chữ của bản sau ($doc)"
  # Rất nhiều số và dấu ] không có lệnh vẽ: phải bỏ qua nhanh, không chiếm máy chủ
  $nd = '1 ' * 300000 + ']' * 300000
  $xau = [byte[]]$l1.GetBytes("%PDF-1.4`n3 0 obj << /Type /Page /Contents 4 0 R >> endobj`n4 0 obj << /Length $($nd.Length) >>`nstream`n$nd`nendstream endobj`n")
  $dh = [Diagnostics.Stopwatch]::StartNew(); try { [void]$tPdf.GetMethod('Extract').Invoke($null, @(, $xau)) } catch {}
  Check ($dh.ElapsedMilliseconds -lt 3000) "PDF có hàng trăm nghìn số không kèm lệnh: xong ngay ($($dh.ElapsedMilliseconds) ms)"

  Nhom 'Máy chủ: nhiều kết nối, yêu cầu quá lớn, khóa đăng nhập'
  $treo = 1..60 | ForEach-Object { New-Object Net.Sockets.TcpClient('127.0.0.1', $port) }   # trình duyệt hay mở sẵn kết nối rồi để không
  Start-Sleep -Milliseconds 300
  $dh = [Diagnostics.Stopwatch]::StartNew(); [void](Api $vt GET '/api/me'); $ms = $dh.ElapsedMilliseconds
  $treo | ForEach-Object { $_.Close() }
  Check ($ms -lt 3000) "60 kết nối để không: máy chủ vẫn trả lời ngay ($ms ms)"
  # Tệp quá lớn: máy chủ từ chối khi chưa nhận hết dữ liệu nhưng trình duyệt vẫn đọc được lý do
  $doc = 0
  foreach ($lan in 1..3) {
    $k = New-Object Net.Sockets.TcpClient('127.0.0.1', $port); $k.ReceiveTimeout = 8000; $s = $k.GetStream()
    $h = [Text.Encoding]::ASCII.GetBytes("POST /api/docs/1/files?name=to.pdf HTTP/1.1`r`nX-VBD: 1`r`nContent-Length: 200000000`r`n`r`n")
    $khoi = New-Object byte[] 1048576
    try { $s.Write($h, 0, $h.Length); foreach ($i in 1..8) { $s.Write($khoi, 0, $khoi.Length) }; Start-Sleep -Milliseconds 200
      $rd = New-Object IO.StreamReader($s); if ($rd.ReadLine() -like '*413*') { $doc++ } } catch {}
    $k.Close()
  }
  Check ($doc -eq 3) "tệp quá lớn: đọc được trả lời 413, không bị ngắt kết nối ($doc/3 lần)"
  $kh = Phien; $ma = @(1..6 | ForEach-Object { (Api $kh POST '/api/login' @{ username = 'tst_khoa_1'; password = "sai$_" }).code })
  Check (($ma -join ',') -eq '401,401,401,401,401,429') "sai 5 lần thì khóa đăng nhập ($($ma -join ','))"
  Check ((Api $vt GET '/api/me').json.user.username -eq 'tst_vanthu_1') 'tài khoản khác không bị ảnh hưởng'
  # Gửi nhiều mật khẩu sai CÙNG LÚC: vẫn chỉ được thử 5 lần
  [void](Api $ad POST '/api/users' @{ username = 'tst_khoa_2'; fullname = 'Người Thử Khóa'; password = $pw; role = 'canbo' })
  Add-Type -AssemblyName System.Net.Http; [Net.ServicePointManager]::DefaultConnectionLimit = 50
  $hc = New-Object Net.Http.HttpClient; $hc.DefaultRequestHeaders.Add('X-VBD', '1')
  $viec = @(1..30 | ForEach-Object { $hc.PostAsync("$B/api/login", (New-Object Net.Http.StringContent("{""username"":""tst_khoa_2"",""password"":""sai$_""}", [Text.Encoding]::UTF8, 'application/json'))) })
  [Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]$viec); $thu = @($viec | Where-Object { [int]$_.Result.StatusCode -eq 401 }).Count; $hc.Dispose()
  Check ($thu -eq 5) "30 mật khẩu sai gửi cùng lúc: chỉ 5 lần được thử, còn lại bị khóa ($thu lần)"
  [void](Api $ad POST '/api/users' @{ username = 'tst_khoa_3'; fullname = 'Người Nhớ Muộn'; password = $pw; role = 'canbo' })
  foreach ($i in 1..4) { [void](Api $kh POST '/api/login' @{ username = 'tst_khoa_3'; password = "sai$i" }) }
  Check ((Api $kh POST '/api/login' @{ username = 'tst_khoa_3'; password = $pw }).code -eq 200 -and (Api $kh POST '/api/login' @{ username = 'tst_khoa_3'; password = 'sai' }).code -eq 401) 'sai 4 lần rồi nhập đúng: vào được, đếm lại từ đầu'
  # Dò nhiều tên đăng nhập từ một máy (địa chỉ 127.0.0.2: không ảnh hưởng các phép thử khác)
  function GuiDn($ip, $ten, $mk) {
    $c = New-Object Net.Sockets.TcpClient (New-Object Net.IPEndPoint ([Net.IPAddress]::Parse($ip)), 0); $c.Connect('127.0.0.1', $port); $s = $c.GetStream()
    $nd = "{""username"":""$ten"",""password"":""$mk""}"; $h = [Text.Encoding]::ASCII.GetBytes("POST /api/login HTTP/1.1`r`nX-VBD: 1`r`nContent-Length: $($nd.Length)`r`n`r`n$nd"); $s.Write($h, 0, $h.Length); $c
  }
  function NhanDn($c) { $x = (New-Object IO.StreamReader $c.GetStream()).ReadLine(); $c.Close(); [int]($x -split ' ')[1] }
  function DangNhapTu($ip, $ten, $mk) { NhanDn (GuiDn $ip $ten $mk) }
  $gui = @(1..19 | ForEach-Object { GuiDn '127.0.0.2' $(if ($_ -le 16) { "do_ten_$_" } else { '' }) 'sai' }); $ma = @($gui | ForEach-Object { NhanDn $_ })   # gửi cùng lúc cho nhanh; 3 lần tên trống
  $ma += (DangNhapTu '127.0.0.2' 'tst_khoa_3' $pw), (DangNhapTu '127.0.0.2' 'do_ten_20' 'sai'), (DangNhapTu '127.0.0.2' 'do_ten_21' 'sai')
  Check ("$ma" -eq ((@(401) * 19 + 200, 401, 429) -join ' ')) "một máy dò nhiều tên: sai 20 lần thì khóa máy đó, đăng nhập đúng xen giữa không xóa bộ đếm ($($ma[-3..-1] -join ','))"
  Check ((DangNhapTu '127.0.0.2' 'tst_khoa_3' $pw) -eq 429 -and (DangNhapTu '127.0.0.3' 'tst_khoa_3' $pw) -eq 200) 'máy khác vẫn đăng nhập bình thường'

  $tg = @{}; foreach ($t in 'tst_canbo_1', 'khong_co_1') { $tg[$t] = @(1..3 | ForEach-Object { $dh = [Diagnostics.Stopwatch]::StartNew(); [void](DangNhapTu '127.0.0.4' $t 'sai'); $dh.Elapsed.TotalMilliseconds } | Sort-Object)[1] }
  Check ($tg.khong_co_1 -gt $tg.tst_canbo_1 / 3) "thời gian trả lời không để lộ tên đăng nhập có tồn tại ($([int]$tg.tst_canbo_1) ms / không có: $([int]$tg.khong_co_1) ms)"

  Nhom 'Mã số văn bản, tài khoản đã xóa không dùng lại'
  $idx = (Api $vt POST '/api/docs' @{ soDen = 920; ngayDen = $nay; soKyHieu = '920/MẬT'; coQuan = 'X'; trichYeu = 'Nội dung mật đã xóa' }).json.id
  [void](Api $ad DELETE "/api/docs/$idx"); [void](Api $ad DELETE "/api/docs/$($idx)?tep=xoa")
  foreach ($x in "$idx", "$idx/lich-su", "$idx/y-kien") { Check ((Api $nc GET "/api/docs/$x").code -eq 404) "cán bộ mở văn bản đã xóa vĩnh viễn ($($x -replace '^\d+', 'mã')) -> 404" }
  $r = Api $vt POST '/api/docs' @{ soDen = 921; ngayDen = $nay; soKyHieu = '921/T'; coQuan = 'X'; trichYeu = 'Văn bản mới'; nguoiXL = 'Người Nghe Chuông Mới, người nghe chuông mới ,, Không Được Giao' }
  $idm = $r.json.id
  Check (-not (@((Api $nc GET "/api/docs/$idm/lich-su").json) | Where-Object { $_.detail -like '*920/MẬT*' })) 'văn bản mới không hiện lịch sử của văn bản đã xóa vĩnh viễn'
  Check ($r.json.nguoiXL -ceq 'Người Nghe Chuông Mới, Không Được Giao') "tên người xử lý lặp lại / để trống được bỏ ($($r.json.nguoiXL))"
  [void](Api $ad POST '/api/users' @{ username = 'tst_dunglai_1'; fullname = 'Người Cũ'; password = $pw; role = 'canbo' })
  $dl = Phien; [void](Api $dl POST '/api/login' @{ username = 'tst_dunglai_1'; password = $pw })
  [void](Api $vt PUT "/api/docs/$idm" @{ nguoiXL = 'Người Cũ' })
  $tepCu = (Invoke-WebRequest "$B/api/docs/$idm/files?name=cua-nguoi-cu.txt" -Method POST -WebSession $dl -Headers @{ 'X-VBD' = '1' } -Body 'abc' -UseBasicParsing).Content | ConvertFrom-Json
  [void](Api $ad DELETE "/api/users/$((@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_dunglai_1' }).id)")
  Start-Sleep -Milliseconds 1100
  [void](Api $ad POST '/api/users' @{ username = 'tst_dunglai_1'; fullname = 'Người Mới Vào'; password = $pw; role = 'canbo' })
  [void](Api $vt PUT "/api/docs/$idm" @{ nguoiXL = 'Người Mới Vào' })
  $dl = Phien; [void](Api $dl POST '/api/login' @{ username = 'tst_dunglai_1'; password = $pw })
  Check ((Api $dl DELETE "/api/files/$($tepCu.id)").code -eq 403) 'tài khoản mới trùng tên đăng nhập không xóa được tệp của người cũ'
  $ls = @((Api $vt GET "/api/docs/$idm/lich-su").json) | Where-Object { $_.action -eq 'Đính kèm' }
  Check ($ls.fullname -ne 'Người Mới Vào') "lịch sử không ghi việc của người cũ cho người mới ($($ls.fullname))"

  Nhom 'Tệp đính kèm: tên dài, tệp đang bị khóa'
  $ten = ('Báo cáo kết quả thực hiện ' * 6) + '.pdf'
  $r = (Invoke-WebRequest "$B/api/docs/$idm/files?name=$([uri]::EscapeDataString($ten))" -Method POST -WebSession $vt -Headers @{ 'X-VBD' = '1' } -Body 'abc' -UseBasicParsing).Content | ConvertFrom-Json
  $td = Get-ChildItem (Join-Path $tmp 'data\files') -Recurse -File | Sort-Object LastWriteTime | Select-Object -Last 1
  Check ($td.Name.Length -le 104 -and $td.Name -like '*.pdf') "tên tệp dài: tên lưu trên đĩa ngắn lại, giữ phần mở rộng ($($td.Name.Length) ký tự)"
  $khoa = [IO.File]::Open($td.FullName, 'Open', 'Read', 'None')
  $fid = $r.id; $r = $null; try { $r = Api $vt GET "/api/files/$fid" } catch {} finally { $khoa.Close() }
  Check ($r.code -eq 500 -and $r.json.error -like '*đang bị phần mềm khác giữ*' -and $r.json.error -notlike '*:\*') "tệp đang bị phần mềm khác giữ: báo lỗi tiếng Việt, không lộ đường dẫn ($($r.json.error))"
  # Phần mềm diệt virus xóa tệp trong data\files
  $tep = [IO.File]::ReadAllBytes($td.FullName); Remove-Item -LiteralPath $td.FullName
  $r = Api $vt GET "/api/files/$fid"; Check ($r.code -eq 404 -and $r.json.error -like '*không còn trên máy chủ*') 'tệp bị xóa khỏi máy chủ: nói rõ và báo quản trị viên'
  Check ((Api $ad GET '/api/backups').json.tep.thieu -eq 1) 'bảng Sao lưu: đếm tệp bị thiếu'
  [void](Api $ad POST '/api/backup'); Check ("$((Api $ad GET '/api/me').json.canhBao)" -like '*1 tệp đính kèm không còn*') 'Trang chính: cảnh báo quản trị viên có tệp bị thiếu'
  [void](New-Item -ItemType Directory -Force $td.DirectoryName); [IO.File]::WriteAllBytes($td.FullName, $tep)
  Check ((Api $ad GET '/api/backups').json.tep.thieu -eq 0 -and "$((Api $ad GET '/api/me').json.canhBao)" -notlike '*không còn*') 'chép tệp về: hết cảnh báo'
  # Tệp gốc bị sửa ngay trên đĩa (Mở đường dẫn rồi sửa, mã độc, ổ đĩa lỗi): sao lưu không được làm mất bản trước đó
  $sao = Join-Path $tmp ('data\backup\Tep_dinh_kem' + $td.FullName.Substring((Join-Path $tmp 'data\files').Length))
  function BanGiu { Get-ChildItem (Split-Path $sao) -File | Where-Object { $_.Name -like "$($td.Name).cu-*" } }
  [void](Api $ad POST '/api/backup'); [IO.File]::WriteAllText($td.FullName, 'bị sửa ngoài phần mềm'); [void](Api $ad POST '/api/backup')
  $giu = @(BanGiu)
  Check ([IO.File]::ReadAllText($sao) -eq 'bị sửa ngoài phần mềm' -and $giu.Count -eq 1 -and [IO.File]::ReadAllText($giu[0].FullName) -eq 'abc') 'tệp gốc bị sửa: bản sao lưu trước đó vẫn còn'
  # USB (FAT, exFAT) ghi giờ tệp thô hơn ổ cứng: bản sao cũ hơn chưa tới 2 giây vẫn là một tệp, không chép lại mỗi giờ
  (Get-Item -LiteralPath $sao).LastWriteTimeUtc = (Get-Item -LiteralPath $td.FullName).LastWriteTimeUtc.AddSeconds(-1.5); [void](Api $ad POST '/api/backup')
  Check (@(BanGiu).Count -eq 1) 'giờ tệp lệch dưới 2 giây: không chép lại, không sinh thêm bản giữ'
  # Chỉ đổi giờ (chép dữ liệu sang máy khác bằng công cụ không giữ giờ tệp), nội dung y nguyên: không chép lại, không giữ thêm bản
  (Get-Item -LiteralPath $td.FullName).LastWriteTimeUtc = (Get-Date).ToUniversalTime().AddMinutes(5); [void](Api $ad POST '/api/backup')
  Check (@(BanGiu).Count -eq 1 -and (Get-Item -LiteralPath $sao).LastWriteTimeUtc -eq (Get-Item -LiteralPath $td.FullName).LastWriteTimeUtc) 'tệp chỉ đổi giờ, nội dung y nguyên: không sinh thêm bản giữ'
  # Cùng dung lượng nhưng nội dung khác: vẫn phải chép và giữ bản trước
  Start-Sleep -Milliseconds 1100; [IO.File]::WriteAllText($td.FullName, 'BỊ sửa ngoài phần mềm'); (Get-Item -LiteralPath $td.FullName).LastWriteTimeUtc = (Get-Date).ToUniversalTime().AddMinutes(10); [void](Api $ad POST '/api/backup')
  Check ([IO.File]::ReadAllText($sao) -ceq 'BỊ sửa ngoài phần mềm' -and @(BanGiu).Count -eq 2) 'cùng dung lượng, khác nội dung: vẫn sao lưu và giữ bản trước'
  # Không sao lưu được CSDL (tệp đếm số bị khóa ghi): tệp đính kèm mới vẫn phải được chép vào nơi sao lưu
  $stt = Get-Item (Join-Path $tmp 'data\backup\so_thu_tu.txt'); $stt.IsReadOnly = $true
  [void](Tai $ad 'khi-sao-luu-loi.pdf'); $ma = (Api $ad POST '/api/backup').code; $stt.IsReadOnly = $false
  Check ($ma -eq 500 -and @(Get-ChildItem (Join-Path $tmp 'data\backup\Tep_dinh_kem') -Recurse -Filter '*khi-sao-luu-loi.pdf').Count -eq 1) "sao lưu CSDL lỗi ($ma): tệp đính kèm mới vẫn được sao lưu"
  [IO.File]::WriteAllBytes($td.FullName, $tep)
  # Đính kèm mà không ghi được nhật ký (ổ đầy đúng lúc đó): không được lưu nửa chừng, nếu không người dùng tải lại sẽ thành hai tệp
  $asm = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)); $tDb = $asm.GetType('Db')
  $db = [Activator]::CreateInstance($tDb, [object[]]@([string](Join-Path $tmp 'data\vanban.db')))
  $sql = { param($c) [void]$tDb.GetMethod('Exec').Invoke($db, @($c, [object[]]@())) }
  $soTep = { @(Get-ChildItem (Join-Path $tmp 'data\files') -Recurse -File).Count; @((Api $vt GET "/api/docs/$idm").json.files).Count }
  $truoc = "$(& $soTep)"; & $sql "CREATE TRIGGER thu_loi BEFORE INSERT ON log WHEN new.action='Đính kèm' BEGIN SELECT RAISE(FAIL, 'thu'); END"
  $ma = $(try { [int](Invoke-WebRequest "$B/api/docs/$idm/files?name=do.txt" -Method POST -WebSession $vt -Headers @{ 'X-VBD' = '1' } -Body 'abc' -UseBasicParsing).StatusCode } catch { [int]$_.Exception.Response.StatusCode })
  & $sql 'DROP TRIGGER thu_loi'; $tDb.GetMethod('Close').Invoke($db, @())
  Check ($ma -eq 500 -and "$(& $soTep)" -eq $truoc) "đính kèm lỗi giữa chừng: không để lại tệp ($truoc -> $(& $soTep))"
  # Lỗi hệ thống hay gặp: báo tiếng Việt
  $loiRo = $asm.GetType('App').GetMethod('LoiRo', [Reflection.BindingFlags]'NonPublic,Public,Static')
  $ro = { param($e) if ($loiRo) { $loiRo.Invoke($null, [object[]]@($e.PSObject.BaseObject)) } }
  Check ((& $ro ([Activator]::CreateInstance($asm.GetType('DbError'), [object[]]@(13, 'database or disk is full')))) -like 'Ổ đĩa*đã đầy*' -and
    (& $ro (New-Object IO.IOException 'x', 0x80070070)) -like 'Ổ đĩa*đã đầy*' -and (& $ro (New-Object UnauthorizedAccessException 'C:\x')) -like '*không có quyền*' -and
    $null -eq (& $ro (New-Object Exception 'x'))) 'ổ đĩa đầy, không có quyền ghi: báo lỗi tiếng Việt'

  Nhom 'Dữ liệu lạ: ký tự hỏng, số và ngày vô lý'
  $r = Api $vt POST '/api/docs' @{ soDen = 922; ngayDen = $nay; soKyHieu = '922/T'; coQuan = 'X'; trichYeu = 'T'; nguoiXL = ('Tên hỏng' + [char]0xFFFF) }
  Check ($r.code -eq 200 -and (Api $nc GET '/api/docs').code -eq 200 -and (Api $nc GET '/api/thong-bao').code -eq 200) 'ký tự hỏng trong ô người xử lý: cán bộ vẫn mở được danh sách và chuông'
  foreach ($q in ([char]::ConvertFromUtf32(0x1F600) + 'ab'), ('ab' + [char]0xFFFF)) { Check ((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString($q))").code -eq 200) 'tìm trong tệp với ký tự đặc biệt -> không lỗi' }
  [void](TaiPdf $vt $idp 'bang-ma-hong.pdf' (TaoPdf ('Dòng chữ cạnh ký tự hỏng ' + [char]0xFFFF)))
  $kq = @(); for ($i = 0; $i -lt 20 -and -not $kq.Count; $i++) { $kq = @((Api $vt GET "/api/docs/tim-tep?q=$([uri]::EscapeDataString('cạnh ký tự hỏng'))").json); Start-Sleep -Milliseconds 250 }
  Check ($kq.Count -eq 1) 'PDF có một ký tự hỏng trong bảng mã: vẫn đọc được phần chữ còn lại'
  Check ((Api $vt POST '/api/docs' @{ soDen = '9223372036854775807'; ngayDen = $nay; soKyHieu = 'a'; coQuan = 'X'; trichYeu = 'T' }).code -eq 400) 'số đến quá lớn -> 400'
  Check ((Api $vt GET "/api/docs/next?nam=$($nay.Substring(0,4))").code -eq 200) 'vẫn lấy được số đến tiếp theo'
  Check ((Api $cb GET '/api/docs/next?nam=2026').code -eq 403) 'cán bộ lấy số đến tiếp theo -> 403 (không vào sổ được)'
  foreach ($n in '0202-12-01', '9999-12-31') { Check ((Api $vt POST '/api/docs' @{ soDen = 923; ngayDen = $n; soKyHieu = 'a'; coQuan = 'X'; trichYeu = 'T' }).code -eq 400) "ngày nhận $n -> 400" }
  Check ((Api $vt PUT "/api/docs/$idm" @{ hanXL = '0026-12-31' }).code -eq 400) 'hạn xử lý năm 0026 -> 400'

  Nhom 'Ngày chuyển, số văn bản trả lời'
  $dong = { param($id) @((Api $vt GET '/api/docs').json) | Where-Object { $_.id -eq $id } }
  $idn = (Api $vt POST '/api/docs' @{ soDen = 930; ngayDen = $nay; soKyHieu = '930/T'; coQuan = 'X'; trichYeu = 'Thử ngày chuyển' }).json.id
  Check (-not (& $dong $idn).ngayChuyen) 'chưa giao ai: chưa có ngày chuyển'
  [void](Api $vt PUT "/api/docs/$idn" @{ nguoiXL = 'Cán Bộ Thử' }); $nc1 = (& $dong $idn).ngayChuyen
  Check ("$nc1" -like "$nay *") "giao xong: có ngày chuyển ($nc1)"
  Start-Sleep -Milliseconds 1100; [void](Api $vt PUT "/api/docs/$idn" @{ nguoiXL = 'Cán Bộ Thử, Không Được Giao' })
  Check ((& $dong $idn).ngayChuyen -eq $nc1) 'giao thêm người: ngày chuyển vẫn là lần chuyển đầu'
  [void](Api $vt PUT "/api/docs/$idn" @{ nguoiXL = 'Không Được Giao' })
  Check ("$((& $dong $idn).ngayChuyen)" -gt $nc1) 'đổi hẳn sang người khác: ngày chuyển theo người đang giữ văn bản'
  $r = Api $kg PUT "/api/docs/$idn" @{ soTraLoi = '15/CV-MNT' }
  Check ($r.code -eq 200 -and $r.json.soTraLoi -eq '15/CV-MNT') 'cán bộ được giao ghi số, ký hiệu văn bản trả lời'
  Check (@((Api $vt GET "/api/docs/$idn/lich-su").json | Where-Object { $_.detail -like '*Số, ký hiệu văn bản trả lời: * 15/CV-MNT*' }).Count -eq 1) 'lịch sử thay đổi ghi số văn bản trả lời'

  Nhom 'Tệp của văn bản mật: cảnh báo, người đính kèm xác nhận'
  $r = Api $vt GET '/api/kiem-tra-internet'
  Check ($r.code -eq 200 -and $r.json.mayChu -in 'co', 'khong', 'khongRo' -and $r.json.tren -eq $true) "kiểm tra Internet của máy chủ ($($r.json.mayChu)), biết đang ngồi tại máy chủ"
  Check ((Api $an GET '/api/kiem-tra-internet').code -eq 401) 'chưa đăng nhập -> 401'
  function TaiMat($docId, $them) {
    try { return [int](Invoke-WebRequest "$B/api/docs/$docId/files?name=mat.txt$them" -Method POST -WebSession $vt -Headers @{ 'X-VBD' = '1' } -Body 'abc' -UseBasicParsing).StatusCode }
    catch { $script:loiMat = $_.ErrorDetails.Message; return [int]$_.Exception.Response.StatusCode }
  }
  $idmat = (Api $vt POST '/api/docs' @{ soDen = 931; ngayDen = $nay; soKyHieu = '931/T'; coQuan = 'X'; trichYeu = 'Thử độ mật'; doMat = 'Tối mật' }).json.id
  Check ((TaiMat $idmat '') -eq 409 -and $loiMat -like '*Tối mật*' -and @((Api $vt GET "/api/docs/$idmat").json.files).Count -eq 0) 'đính kèm vào văn bản mật khi chưa xác nhận cảnh báo -> 409, không lưu tệp'
  Check ((TaiMat $idmat '&xacNhan=1') -eq 200) 'người đính kèm đã xác nhận: vẫn đính kèm được'
  Check (@((Api $vt GET "/api/docs/$idmat/lich-su").json | Where-Object { $_.action -eq 'Đính kèm' -and $_.detail -like '*Tối mật*đã xác nhận cảnh báo*' }).Count -eq 1) 'nhật ký ghi độ mật và việc xác nhận'
  $idth = (Api $vt POST '/api/docs' @{ soDen = 932; ngayDen = $nay; soKyHieu = '932/T'; coQuan = 'X'; trichYeu = 'Nâng độ mật'; doMat = 'Thường' }).json.id
  Check ((Api $vt PUT "/api/docs/$idth" @{ doMat = 'Mật' }).code -eq 200) 'chưa có tệp: nâng độ mật không cần xác nhận'
  [void](Api $vt PUT "/api/docs/$idth" @{ doMat = 'Thường' })
  Check ((TaiMat $idth '') -eq 200) 'văn bản thường: đính kèm như cũ, không hỏi'
  Check ((Api $vt PUT "/api/docs/$idth" @{ doMat = 'Mật' }).code -eq 409 -and (Api $vt GET "/api/docs/$idth").json.doMat -eq 'Thường') 'đã có tệp: nâng lên Mật khi chưa xác nhận -> 409'
  Check ((Api $vt PUT "/api/docs/$idth" @{ doMat = 'Mật'; _xacNhanMat = $true }).code -eq 200) 'đã xác nhận: nâng được độ mật'

  Nhom 'Nhắc báo cáo định kỳ'
  $tApp = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('App'); $mHan = $tApp.GetMethod('HanBaoCao', [Reflection.BindingFlags]'NonPublic,Public,Static')
  $hbc = { param($l, $v, $n) if ($mHan) { @($mHan.Invoke($null, [object[]]@([string]$l, [string]$v, [datetime]$n)) | ForEach-Object { $_.ToString('yyyy-MM-dd') }) -join ' ' } }
  foreach ($x in @('bcThang', '31', '2027-02-10', '2027-01-31 2027-02-28'), @('bcThang', '25', '2026-12-25', '2026-11-25 2026-12-25'), @('bcQuy', '15/3', '2026-12-25', '2026-12-15 2027-03-15'),
    @('bc6Thang', '10/1', '2026-12-25', '2026-07-10 2027-01-10'), @('bcNam', '29/2', '2027-01-05', '2026-02-28 2027-02-28')) {
    $kq = & $hbc $x[0] $x[1] $x[2]; Check ($kq -eq $x[3]) "hạn trước và hạn tới của $($x[0]) ngày $($x[1]), tính tại $($x[2]) ($kq)"
  }
  $toi = (Get-Date).AddDays(2); $qua = (Get-Date).AddDays(-1); $xa = (Get-Date).AddDays(12)
  $bcMau = @{ ngayDen = $nay; coQuan = 'X'; trichYeu = 'Báo cáo định kỳ'; loai = 'Báo cáo'; nguoiXL = 'Cán Bộ Thử' }
  $idb = (Api $vt POST '/api/docs' ($bcMau + @{ soDen = 945; soKyHieu = '945/T'; bcThang = 'Trước ngày 15'; nhacThang = "$($toi.Day)" })).json.id
  $r = & $dong $idb
  Check (@($r.baoCao).Count -eq 1 -and $r.baoCao[0].loai -eq 'bcThang' -and $r.baoCao[0].han -eq $toi.ToString('yyyy-MM-dd') -and -not $r.baoCao[0].tre -and $r.bcThang -eq 'Trước ngày 15') 'còn 2 ngày tới hạn báo cáo tháng: có nhắc, ô chữ cũ giữ nguyên'
  Check (@((Api $cb GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'baoCao' -and $_.docId -eq $idb }).Count -eq 1) 'chuông: người được giao được nhắc'
  Check ((Api $kg POST "/api/docs/$idb/bao-cao" @{ loai = 'bcThang'; han = $r.baoCao[0].han }).code -eq 403) 'người không được giao báo đã nộp -> 403'
  Check ((Api $cb POST "/api/docs/$idb/bao-cao" @{ loai = 'bcThang'; han = '2020-01-01' }).code -eq 400) 'báo đã nộp cho kỳ không có -> 400'
  Check ((Api $cb POST "/api/docs/$idb/bao-cao" @{ loai = 'bcThang'; han = $r.baoCao[0].han }).code -eq 200 -and @((& $dong $idb).baoCao).Count -eq 0) 'báo đã nộp: hết nhắc kỳ này'
  Check (@((Api $cb GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq 'baoCao' -and $_.docId -eq $idb }).Count -eq 0) 'báo đã nộp: chuông hết nhắc'
  [void](Api $vt PUT "/api/docs/$idb" @{ nhacThang = "$($xa.Day)" })
  Check (@((& $dong $idb).baoCao).Count -eq 0) 'còn 12 ngày: chưa nhắc'
  $bcMau.ngayDen = (Get-Date).AddDays(-3).ToString('yyyy-MM-dd')
  $idb2 = (Api $vt POST '/api/docs' ($bcMau + @{ soDen = 946; soKyHieu = '946/T'; nhacThang = "$($qua.Day)"; trangThai = 'Đã xử lý' })).json.id
  Check (@((& $dong $idb2).baoCao | Where-Object { $_.tre }).Count -eq 1) 'qua hạn 1 ngày chưa nộp: báo trễ, kể cả khi văn bản đã xử lý'
  foreach ($x in @('nhacThang', '32'), @('nhacQuy', '15/4'), @('nhacQuy', '15'), @('nhacNam', '31/13'), @('nhac6Thang', 'abc')) { Check ((Api $vt PUT "/api/docs/$idb" @{ $x[0] = $x[1] }).code -eq 400) "$($x[0]) = $($x[1]) -> 400" }
  $r = Api $vt PUT "/api/docs/$idb" @{ loai = 'Công văn' }; Check (-not $r.json.nhacThang) 'đổi sang loại khác Báo cáo: bỏ ngày nhắc'

  Nhom 'Danh mục hồ sơ'
  Check ((Api $cb POST '/api/ho-so' @{ so = '01/TH-2026'; tieuDe = 'Hồ sơ tổng hợp' }).code -eq 403) 'cán bộ thêm hồ sơ -> 403'
  Check ((Api $vt POST '/api/ho-so' @{ so = '01/TH-2026' }).code -eq 400) 'thiếu tiêu đề hồ sơ -> 400'
  $r = Api $vt POST '/api/ho-so' @{ so = ' 01/TH-2026 '; tieuDe = 'Hồ sơ tổng hợp'; thoiHan = '10 năm'; nguoiLap = 'Văn Thư Thử' }
  $hs = @($r.json)[0]; Check ($r.code -eq 200 -and $hs.so -eq '01/TH-2026' -and $hs.thoiHan -eq '10 năm') 'văn thư thêm hồ sơ'
  Check ((Api $vt POST '/api/ho-so' @{ so = '01/th-2026'; tieuDe = 'Trùng' }).code -eq 409) 'trùng số hồ sơ (khác hoa thường) -> 409'
  Check (@((Api $cb GET '/api/ho-so').json).Count -eq 1 -and (Api $an GET '/api/ho-so').code -eq 401) 'mọi tài khoản xem được danh mục để chọn; chưa đăng nhập -> 401'
  [void](Api $vt PUT "/api/docs/$idn" @{ hoSo = '01/TH-2026' })
  Check ((Api $vt PUT "/api/ho-so/$($hs.id)" @{ so = '02/TH-2026'; tieuDe = 'Hồ sơ đổi số' }).code -eq 200 -and (Api $vt GET "/api/docs/$idn").json.hoSo -eq '02/TH-2026') 'đổi số hồ sơ: văn bản trong hồ sơ đổi theo'
  Check ((Api $vt PUT '/api/ho-so/99999' @{ so = 'x'; tieuDe = 'y' }).code -eq 404 -and (Api $cb DELETE "/api/ho-so/$($hs.id)").code -eq 403) 'sửa hồ sơ không có -> 404; cán bộ xóa -> 403'
  Check ((Api $vt DELETE "/api/ho-so/$($hs.id)").code -eq 200 -and @((Api $vt GET '/api/ho-so').json).Count -eq 0 -and (Api $vt GET "/api/docs/$idn").json.hoSo -eq '02/TH-2026') 'xóa khỏi danh mục: văn bản giữ nguyên số hồ sơ'

  function SuaCsdl($c) { $x = [Activator]::CreateInstance($tDb, [object[]]@([string](Join-Path $tmp 'data\vanban.db'))); [void]$tDb.GetMethod('Exec').Invoke($x, @($c, [object[]]@())); [void]$tDb.GetMethod('Close').Invoke($x, @()) }
  Nhom 'Lãnh đạo: trình, cho ý kiến, gia hạn'
  $khacCb = (Api $vt POST '/api/docs' @{ soDen = 950; ngayDen = $nay; soKyHieu = '950/T'; coQuan = 'X'; trichYeu = 'Vào sổ trước khi có lãnh đạo'; hanXL = $han1 }).json
  Check (-not $khacCb.trinhLuc) 'chưa có tài khoản lãnh đạo: vào sổ như cũ, không trình'
  Check ((Api $vt POST "/api/docs/$($khacCb.id)/trinh").code -eq 400) 'chưa có lãnh đạo: trình -> 400'
  Check ((Api $ad POST '/api/users' @{ username = 'tst_lanhdao_1'; fullname = 'Lãnh Đạo Thử'; password = $pw; role = 'lanhdao' }).code -eq 200) 'tạo tài khoản lãnh đạo'
  $ldId = (@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_lanhdao_1' }).id
  $ld = Phien; [void](Api $ld POST '/api/login' @{ username = 'tst_lanhdao_1'; password = $pw })
  function Chuong($sess, $loai, $docId) { @((Api $sess GET '/api/thong-bao').json.ds | Where-Object { $_.loai -eq $loai -and $_.docId -eq $docId }).Count }
  Check (@((Api $ld GET '/api/docs').json).Count -eq @((Api $vt GET '/api/docs').json).Count) 'lãnh đạo xem toàn bộ sổ'
  foreach ($x in @('GET', '/api/users'), @('GET', '/api/log'), @('POST', '/api/backup'), @('POST', '/api/docs'), @('DELETE', "/api/docs/$idn"), @('GET', '/api/thung-rac'), @('POST', '/api/ho-so')) { Check ((Api $ld $x[0] $x[1]).code -eq 403) "lãnh đạo $($x[0]) $($x[1] -replace '\d+$', 'mã') -> 403" }
  $dl2 = @{ soDen = 951; ngayDen = $nay; soKyHieu = '951/T'; coQuan = 'X'; trichYeu = 'Văn bản trình' }
  $r = Api $vt POST '/api/docs' ($dl2 + @{ nguoiXL = 'Cán Bộ Thử' }); Check ($r.code -eq 403 -and $r.json.error -like '*trình lãnh đạo*') 'có lãnh đạo: vào sổ kèm người xử lý -> 403, phải trình trước'
  $r = Api $vt POST '/api/docs' ($dl2 + @{ hanXL = $han1; nguoiXL = '' }); $idl = $r.json.id
  Check ($r.code -eq 200 -and $r.json.trinhLuc -and -not $r.json.ykLuc) 'vào sổ xong tự trình lãnh đạo'
  Check ((Chuong $ld 'trinh' $idl) -eq 1) 'chuông: lãnh đạo được báo văn bản trình'
  foreach ($x in @('nguoiXL', 'Cán Bộ Thử'), @('yKien', 'Tự ghi'), @('trangThai', 'Đã xử lý')) { Check ((Api $vt PUT "/api/docs/$idl" @{ $x[0] = $x[1] }).code -eq 403 -and (Api $ad PUT "/api/docs/$idl" @{ $x[0] = $x[1] }).code -eq 403) "đang chờ ý kiến: văn thư, quản trị viên sửa $($x[0]) -> 403" }
  Check ((Api $vt PUT "/api/docs/$idl" @{ ghiChu = 'sửa ghi chú'; nguoiXL = ''; yKien = ''; trangThai = 'Chờ xử lý' }).code -eq 200) 'đang chờ ý kiến: văn thư sửa mục khác vẫn được'
  Check ((Api $ld PUT "/api/docs/$idl" @{ hanXL = $han2 }).code -eq 400) 'lãnh đạo chưa ghi ý kiến, chưa chọn người xử lý -> 400'
  Start-Sleep -Milliseconds 1100
  $r = Api $ld PUT "/api/docs/$idl" @{ yKien = 'Giao Cán Bộ Thử chủ trì'; nguoiXL = 'Cán Bộ Thử'; hanXL = $han1; trichYeu = 'Lãnh đạo không sửa mục này' }
  Check ($r.code -eq 200 -and $r.json.ykLuc -and $r.json.ykBoiTen -eq 'Lãnh Đạo Thử' -and $r.json.trichYeu -eq 'Văn bản trình') 'lãnh đạo cho ý kiến, giao người xử lý; không sửa phần đăng ký của văn thư'
  Check ((Chuong $cb 'giao' $idl) -eq 1 -and (Chuong $vt 'chiDao' $idl) -eq 1 -and (Chuong $ld 'trinh' $idl) -eq 0) 'chuông: người được giao, văn thư được báo; lãnh đạo hết nhắc'
  Check ((Api $vt PUT "/api/docs/$idl" @{ yKien = 'Sửa ý kiến' }).code -eq 403) 'văn thư sửa ý kiến lãnh đạo đã ghi -> 403'
  Check ((Api $cb PUT "/api/docs/$idl" @{ hanXL = $han2 }).code -eq 403 -and (Api $cb PUT "/api/docs/$idl" @{ yKien = 'x' }).code -eq 403) 'cán bộ tự đổi hạn, sửa ý kiến chỉ đạo -> 403'
  Check ((Api $cb PUT "/api/docs/$idl" @{ trangThai = 'Đang xử lý'; hanXL = $han1 }).code -eq 200) 'cán bộ cập nhật trạng thái vẫn được'
  Check ((Api $vt POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han2; lyDo = 'x' }).code -eq 403) 'văn thư xin gia hạn -> 403 (sửa hạn trực tiếp)'
  Check ((Api $cb POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $nay; lyDo = 'x' }).code -eq 400 -and (Api $cb POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han2 }).code -eq 400) 'xin gia hạn: hạn không sau hạn hiện tại, thiếu lý do -> 400'
  $r = Api $cb POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han2; lyDo = 'Chờ số liệu' }; $xin = @($r.json.xinGiaHan)[-1]
  Check ($r.code -eq 200 -and $r.json.hanXL -eq $han1 -and $xin.hanMoi -eq $han2 -and -not $xin.duyetLuc) 'cán bộ xin gia hạn: hạn chưa đổi, chờ duyệt'
  Check ((Api $cb POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han2; lyDo = 'lần nữa' }).code -eq 409) 'đang có đề nghị chờ duyệt -> 409'
  Check ((Chuong $ld 'xinHan' $idl) -eq 1 -and (Chuong $vt 'xinHan' $idl) -eq 1) 'chuông: lãnh đạo, văn thư được báo đề nghị gia hạn'
  Check ((Api $cb POST "/api/docs/$idl/duyet-gia-han" @{ id = $xin.id; dongY = $true }).code -eq 403) 'cán bộ tự duyệt -> 403'
  Start-Sleep -Milliseconds 1100
  $r = Api $ld POST "/api/docs/$idl/duyet-gia-han" @{ id = $xin.id; dongY = $true }
  Check ($r.code -eq 200 -and $r.json.hanXL -eq $han2 -and @($r.json.giaHan)[-1].lyDo -like 'Chờ số liệu*Cán Bộ Thử*' -and (Chuong $cb 'kqHan' $idl) -eq 1 -and (Chuong $cb 'giaHan' $idl) -eq 0) 'lãnh đạo đồng ý: đổi hạn, ghi lịch sử gia hạn, báo người xin'
  Check ((Api $ld POST "/api/docs/$idl/duyet-gia-han" @{ id = $xin.id; dongY = $true }).code -eq 409) 'duyệt lần hai -> 409'
  $han3 = (Get-Date).AddDays(30).ToString('yyyy-MM-dd'); $xin = @((Api $cb POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han3; lyDo = 'Thêm' }).json.xinGiaHan)[-1]
  $r = Api $vt POST "/api/docs/$idl/duyet-gia-han" @{ id = $xin.id; dongY = $false; lyDo = 'Đã gia hạn một lần' }
  Check ($r.code -eq 200 -and $r.json.hanXL -eq $han2 -and @($r.json.xinGiaHan)[-1].lyDoDuyet -eq 'Đã gia hạn một lần') 'văn thư không đồng ý: giữ hạn, ghi lý do'
  # Đề nghị gia hạn không còn hợp lệ thì tự đóng
  function DangCho($docId) { @((Api $vt GET "/api/docs/$docId").json.xinGiaHan | Where-Object { $_ -and -not $_.duyetLuc }).Count }
  function XinHan($sess, $han) { Api $sess POST "/api/docs/$idl/xin-gia-han" @{ hanMoi = $han; lyDo = 'Thử' } }
  $han4 = (Get-Date).AddDays(40).ToString('yyyy-MM-dd'); $xin = @((XinHan $cb $han3).json.xinGiaHan)[-1]
  [void](Api $ld PUT "/api/docs/$idl" @{ hanXL = $han4 })
  Check ((Api $vt POST "/api/docs/$idl/duyet-gia-han" @{ id = $xin.id; dongY = $true }).code -eq 409 -and (Api $vt GET "/api/docs/$idl").json.hanXL -eq $han4) 'lãnh đạo đã đặt hạn dài hơn: đồng ý đề nghị cũ không kéo hạn về'
  Check ((DangCho $idl) -eq 0) 'hạn mới đã đủ dài: đề nghị tự đóng'
  [void](Api $ld PUT "/api/docs/$idl" @{ hanXL = '' }); $hq = (Get-Date).AddDays(-1).ToString('yyyy-MM-dd')
  Check ((XinHan $cb '0001-01-01').code -eq 400 -and (XinHan $cb $hq).code -eq 400 -and (DangCho $idl) -eq 0) 'văn bản chưa có hạn: xin hạn trong quá khứ -> 400'
  Check ((XinHan $cb $nay).code -eq 200 -and (DangCho $idl) -eq 1) 'xin hạn từ hôm nay trở đi: được'
  $cu40 = (Get-Date).AddDays(-40).ToString('yyyy-MM-dd HH:mm:ss'); SuaCsdl "UPDATE xin_gia_han SET at='$cu40' WHERE docId=$idl AND duyetLuc IS NULL"
  $x = (Api $ld GET '/api/thong-bao').json; Check (@(@($x.ds) + @($x.cu) | Where-Object { $_.loai -eq 'xinHan' -and $_.docId -eq $idl }).Count -eq 1) 'đề nghị chờ quá 30 ngày: vẫn còn trong chuông'
  $phTen = (Api $ph GET '/api/me').json.user.fullname; $r = Api $vt PUT "/api/docs/$idl" @{ nguoiXL = $phTen }
  Check ($r.code -eq 200 -and (DangCho $idl) -eq 0 -and @((Api $vt GET "/api/docs/$idl/lich-su").json)[0].detail -like '*gia hạn*Cán Bộ Thử*') 'người xin không còn được giao: đề nghị tự đóng, có ghi lịch sử'
  Check ((XinHan $ph $han2).code -eq 200) 'người mới được giao xin gia hạn được'
  Check ((Api $vt PUT "/api/docs/$idl" @{ trangThai = 'Đã xử lý' }).code -eq 200 -and (DangCho $idl) -eq 0) 'văn bản đã xử lý xong: đề nghị tự đóng'
  [void](Api $vt PUT "/api/docs/$idl" @{ trangThai = 'Đang xử lý'; hanXL = $han2 })
  [void](Api $ad POST '/api/users' @{ username = 'tst_xinhan_1'; fullname = 'Người Xin Rồi Nghỉ'; password = $pw; role = 'canbo' })
  [void](Api $vt PUT "/api/docs/$idl" @{ nguoiXL = 'Cán Bộ Thử, Người Xin Rồi Nghỉ' }); $xh = Phien; [void](Api $xh POST '/api/login' @{ username = 'tst_xinhan_1'; password = $pw }); [void](XinHan $xh $han3)
  $truoc = DangCho $idl; [void](Api $ad DELETE "/api/users/$((@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_xinhan_1' }).id)")
  Check ($truoc -eq 1 -and (DangCho $idl) -eq 0) 'xóa tài khoản người xin: đề nghị tự đóng'
  [void](Api $vt PUT "/api/docs/$idl" @{ nguoiXL = 'Cán Bộ Thử' })
  Check ((Api $cb POST "/api/docs/$idl/trinh").code -eq 403) 'cán bộ trình -> 403'
  $r = Api $vt POST "/api/docs/$idl/trinh"; Check ($r.code -eq 200 -and -not $r.json.ykLuc -and $r.json.nguoiXL -eq 'Cán Bộ Thử') 'văn thư trình lại: chờ ý kiến, người đang xử lý vẫn giữ văn bản'
  Check ((Api $vt POST "/api/docs/$idl/trinh").code -eq 409) 'đang chờ ý kiến mà trình nữa -> 409'
  Check ((Api $vt PUT "/api/docs/$idl" @{ trangThai = 'Đã xử lý' }).json.error -like '*đang chờ lãnh đạo cho ý kiến*') 'đã trình rồi: thông báo khóa ô nói đang chờ ý kiến, không bảo trình lại'
  Check ([bool](Api $ld PUT "/api/docs/$idl" @{ yKien = 'Giao Cán Bộ Thử chủ trì' }).json.ykLuc) 'lãnh đạo giữ nguyên ý kiến cũ: vẫn tính là đã cho ý kiến'
  Check ((Api $vt PUT "/api/docs/$($khacCb.id)" @{ nguoiXL = 'Cán Bộ Thử' }).code -eq 200) 'văn bản vào sổ trước khi có lãnh đạo: văn thư giao như cũ'
  [void](Api $ad PUT "/api/users/$ldId" @{ username = 'tst_lanhdao_2' })
  Check ((Api $vt GET "/api/docs/$idl").json.ykBoiTen -eq 'Lãnh Đạo Thử') 'đổi tên đăng nhập lãnh đạo: vẫn hiện đúng người cho ý kiến'
  $idc2 = (Api $vt POST '/api/docs' @{ soDen = 952; ngayDen = $nay; soKyHieu = '952/T'; coQuan = 'X'; trichYeu = 'Đang trình thì khóa lãnh đạo' }).json.id
  [void](Api $ad PUT "/api/users/$ldId" @{ active = $false })
  Check ((Api $vt PUT "/api/docs/$idc2" @{ nguoiXL = 'Cán Bộ Thử'; yKien = 'Như hiện tại' }).code -eq 200 -and (Api $cb PUT "/api/docs/$idc2" @{ hanXL = $han2 }).code -eq 200) 'không còn lãnh đạo đang hoạt động: mọi thao tác như cũ, văn bản đang trình không bị kẹt'
  $idc3 = (Api $vt POST '/api/docs' @{ soDen = 953; ngayDen = $nay; soKyHieu = '953/T'; coQuan = 'X'; trichYeu = 'Chưa ai giao' }).json.id; SuaCsdl "UPDATE docs SET trinhLuc='$nay 00:00:00' WHERE id=$idc3"
  [void](Api $ad PUT "/api/users/$ldId" @{ active = $true })
  $r = Api $vt PUT "/api/docs/$idc2" @{ trangThai = 'Đang xử lý' }
  Check ($r.code -eq 200 -and -not $r.json.trinhLuc) 'mở lại tài khoản lãnh đạo: văn bản đã giao trong lúc không có lãnh đạo không quay về chờ ý kiến'
  Check ((Api $vt PUT "/api/docs/$idc3" @{ nguoiXL = 'Cán Bộ Thử' }).code -eq 403) 'mở lại tài khoản lãnh đạo: văn bản chưa ai giao vẫn chờ ý kiến'
  [void](Api $ad DELETE "/api/users/$ldId")
  Check ((Api $vt GET "/api/docs/$idl").json.ykBoiTen -eq 'Lãnh Đạo Thử (đã xóa tài khoản)') 'xóa tài khoản lãnh đạo: ý kiến ghi "(đã xóa tài khoản)"'

  Nhom 'Ghi dữ liệu và nhật ký: cùng có hoặc cùng không'
  $gd = (Api $vt POST '/api/docs' @{ soDen = 960; ngayDen = $nay; soKyHieu = '960/T'; coQuan = 'X'; trichYeu = 'Thử nhật ký'; nguoiXL = "Cán Bộ Thử, $phTen" }).json.id
  $xoa = (Api $vt POST '/api/docs' @{ soDen = 961; ngayDen = $nay; soKyHieu = '961/T'; coQuan = 'X'; trichYeu = 'Thử thùng rác' }).json.id; [void](Api $ad DELETE "/api/docs/$xoa")
  $yk = @((Api $vt POST "/api/docs/$gd/y-kien" @{ noiDung = 'giữ lại' }).json)[-1].id
  SuaCsdl "CREATE TRIGGER thu_loi BEFORE INSERT ON log WHEN new.action IN ('Thêm ý kiến','Xóa ý kiến','Báo xong phần phối hợp','Chuyển vào thùng rác','Khôi phục từ thùng rác','Đổi mật khẩu','Tạo tài khoản') BEGIN SELECT RAISE(FAIL, 'thu'); END"
  $ma = @((Api $vt POST "/api/docs/$gd/y-kien" @{ noiDung = 'hỏng' }), (Api $vt DELETE "/api/y-kien/$yk"), (Api $ph POST "/api/docs/$gd/phoi-hop" @{ xong = $true }), (Api $ad DELETE "/api/docs/$gd"), (Api $ad POST "/api/docs/$xoa/khoi-phuc"),
    (Api $cb POST '/api/password' @{ old = $pw; new = 'KhongDoi@1' }), (Api $ad POST '/api/users' @{ username = 'tst_hong_1'; fullname = 'Tạo Hỏng'; password = $pw; role = 'canbo' }) | ForEach-Object { $_.code })
  SuaCsdl 'DROP TRIGGER thu_loi'
  $dg = Api $vt GET "/api/docs/$gd"; $dsYk = @((Api $vt GET "/api/docs/$gd/y-kien").json)
  Check ("$ma" -eq '500 500 500 500 500 500 500') "không ghi được nhật ký -> 500 ($ma)"
  Check ($dsYk.Count -eq 1 -and $dsYk[0].noiDung -eq 'giữ lại') 'ý kiến: không thêm, không xóa nửa chừng'
  Check ($dg.code -eq 200 -and -not $dg.json.xoaLuc -and -not @($dg.json.phoiHop | Where-Object { $_.xongLuc })) 'báo xong phối hợp, chuyển thùng rác: không đổi nửa chừng'
  Check (@((Api $ad GET '/api/thung-rac').json.ds | Where-Object { $_.id -eq $xoa }).Count -eq 1) 'khôi phục từ thùng rác: không đổi nửa chừng'
  Check ((Api (Phien) POST '/api/login' @{ username = 'tst_canbo_1'; password = $pw }).code -eq 200 -and -not @((Api $ad GET '/api/users').json | Where-Object { $_.username -eq 'tst_hong_1' })) 'đổi mật khẩu, tạo tài khoản: không đổi nửa chừng'
  $loiThua = ''; try { SuaCsdl 'SELECT 1' ; [void]$tDb.GetMethod('Exec').Invoke(($x = [Activator]::CreateInstance($tDb, [object[]]@([string](Join-Path $tmp 'data\vanban.db')))), @('SELECT ?', [object[]]@(1, 2))) } catch { $loiThua = "$($_.Exception.GetBaseException().GetType().Name)" } finally { $tDb.GetMethod('Close').Invoke($x, @()) }
  Check ($loiThua -eq 'DbError') 'gán tham số SQL sai: báo lỗi, không chạy tiếp với dữ liệu thiếu'

  Nhom 'Đổi họ tên có dấu; dò mật khẩu cũ'
  [void](Api $ad POST '/api/users' @{ username = 'tst_dau_1'; fullname = 'Đỗ Ứng Ấn'; password = $pw; role = 'canbo' }); $dau = Phien; [void](Api $dau POST '/api/login' @{ username = 'tst_dau_1'; password = $pw })
  [void](Api $vt PUT "/api/docs/$gd" @{ nguoiXL = 'Cán Bộ Thử, ĐỖ ỨNG ẤN' }); [void](Api $dau POST "/api/docs/$gd/phoi-hop" @{ xong = $true })
  [void](Api $ad PUT "/api/users/$((@((Api $ad GET '/api/users').json) | Where-Object { $_.username -eq 'tst_dau_1' }).id)" @{ fullname = 'Đỗ Ứng Ân' })
  $r = @((Api $vt GET "/api/docs/$gd").json.phoiHop); Check ($r.Count -eq 1 -and $r[0].fullname -eq 'Đỗ Ứng Ân' -and $r[0].xongLuc) 'tên ghi khác hoa/thường có dấu: đổi họ tên vẫn giữ dấu đã xong phối hợp'
  $ma = @(1..6 | ForEach-Object { (Api $dau POST '/api/password' @{ old = "sai$_"; new = 'MatKhau@9' }).code })
  Check ("$ma" -eq '400 400 400 400 400 429' -and (Api $dau POST '/api/password' @{ old = $pw; new = 'MatKhau@9' }).code -eq 429) "đổi mật khẩu: sai mật khẩu hiện tại 5 lần thì tạm khóa 5 phút ($ma)"

  Nhom 'Đăng xuất'
  Check ((Api $cb POST '/api/logout').code -eq 200) 'đăng xuất'
  Check ((Api $cb GET '/api/docs').code -eq 401) 'sau đăng xuất -> 401'

  Nhom 'Khôi phục thật (kèm tệp đính kèm)'
  $fk = (Tai $ad 'tep-khoi-phuc.pdf').json.id
  $bk = (Api $ad POST '/api/backup').json.file
  $tt = (Api $ad GET '/api/backups').json.tep
  Check ($tt.soTep -eq $tt.goc -and $tt.goc -gt 0) 'tình trạng tệp đính kèm: đếm đúng từng tệp đã sao lưu'
  [void](Api $ad DELETE "/api/files/$fk")
  $r = Api $ad POST '/api/restore' @{ name = $bk }
  Check ($r.code -eq 200 -and $r.json.tepKhoiPhuc -ge 1 -and $r.json.tepThieu -eq 0) 'khôi phục: lấy lại tệp đính kèm đã xóa sau lần sao lưu'
  Check ((Api $ad GET '/api/docs').code -eq 401) 'sau khôi phục mọi người phải đăng nhập lại'
  [void](Api $ad POST '/api/login' @{ username = 'quantri'; password = $pw })
  Check ((Api $ad GET "/api/files/$fk").code -eq 200) 'tệp đính kèm của văn bản khôi phục tải về được'
  Check ((@((Api $ad GET '/api/log').json | Where-Object { $_.action -eq 'Khôi phục dữ liệu' -and $_.detail -like '*lấy lại 1 tệp*' })).Count -ge 1) 'nhật ký ghi lần khôi phục, kèm số tệp lấy lại'

  Nhom 'Khôi phục bản sao lưu rất cũ (chưa ghi đường dẫn tệp)'
  Add-Type -Namespace Thu -Name Sq -MemberDefinition '[DllImport("winsqlite3.dll")] public static extern int sqlite3_open(byte[] f, out System.IntPtr db); [DllImport("winsqlite3.dll")] public static extern int sqlite3_exec(System.IntPtr db, byte[] sql, System.IntPtr a, System.IntPtr b, System.IntPtr c); [DllImport("winsqlite3.dll")] public static extern int sqlite3_close(System.IntPtr db);'
  $vbc = (Api $ad POST '/api/docs' @{ soDen = 940; ngayDen = $nay; soKyHieu = '940/T'; coQuan = 'X'; trichYeu = 'Thử sao lưu cũ' }).json.id
  $gui = { param($ten, $nd) (Invoke-RestMethod "$B/api/docs/$vbc/files?name=$([uri]::EscapeDataString($ten))" -Method Post -WebSession $ad -Headers @{ 'X-VBD' = '1' } -Body ([Text.Encoding]::UTF8.GetBytes($nd))).id }
  $c1 = & $gui 'bản cũ.txt' 'AAA'; $c2 = & $gui 'bản cũ.txt' 'BBB'; $c3 = & $gui 'đã xóa.txt' 'CCC'; $c4 = & $gui 'lẫn.txt' 'DDD'
  $bk = (Api $ad POST '/api/backup').json.file
  $dbh = [IntPtr]::Zero; $z = [IntPtr]::Zero
  [void][Thu.Sq]::sqlite3_open([Text.Encoding]::UTF8.GetBytes((Join-Path $bkd $bk) + [char]0), [ref]$dbh)
  $kqSql = [Thu.Sq]::sqlite3_exec($dbh, [Text.Encoding]::UTF8.GetBytes('ALTER TABLE files DROP COLUMN path; DROP TABLE file_seq;' + [char]0), $z, $z, $z); [void][Thu.Sq]::sqlite3_close($dbh)
  [void](Api $ad DELETE "/api/files/$c3")          # đã xóa khỏi data\files, chỉ còn trong data\backup
  [void](& $gui 'lẫn.txt' 'EEE')                    # cùng ngày, cùng tên, cùng dung lượng: không biết tệp nào là của bản sao lưu
  $r = Api $ad POST '/api/restore' @{ name = $bk }
  Check ($kqSql -eq 0 -and $r.code -eq 200) 'khôi phục bản sao lưu chưa có cột đường dẫn tệp'
  [void](Api $ad POST '/api/login' @{ username = 'quantri'; password = $pw })
  $doc = { param($id) try { [Text.Encoding]::UTF8.GetString((Invoke-WebRequest "$B/api/files/$id" -WebSession $ad -UseBasicParsing).RawContentStream.ToArray()) } catch { [int]$_.Exception.Response.StatusCode } }
  Check ((& $doc $c1) -eq 'AAA' -and (& $doc $c2) -eq 'BBB') 'tìm lại đúng tệp đính kèm, hai tệp trùng tên không bị lẫn'
  Check ((& $doc $c3) -eq 'CCC') 'tệp đã xóa sau đó: lấy lại từ thư mục sao lưu'
  Check ((& $doc $c4) -eq 404 -and $r.json.tepThieu -ge 1) 'không chắc tệp nào thì báo thiếu, không gắn nhầm'

  Nhom 'Khởi động lại: tự sao lưu, tự dọn Thùng rác'
  $t31, $t29 = 931, 929 | ForEach-Object { (Api $ad POST '/api/docs' @{ soDen = $_; ngayDen = $nay; soKyHieu = "$_/T"; coQuan = 'X'; trichYeu = 'Thử dọn thùng rác' }).json.id }
  $t31, $t29 | ForEach-Object { [void](Api $ad DELETE "/api/docs/$_") }
  # Đồng hồ máy từng chạy nhanh: có bản sao lưu ghi giờ ở tương lai, các bản khác đã cũ 5 ngày
  Get-ChildItem $bkd -Filter '*.db' | ForEach-Object { $_.LastWriteTime = (Get-Date).AddDays(-5) }
  (Get-ChildItem $bkd -Filter '*.db')[0].LastWriteTime = (Get-Date).AddDays(10)
  Check ("$((Api $ad GET '/api/me').json.canhBao)" -like '*5 ngày chưa có bản sao lưu*') 'bản sao lưu ghi giờ ở tương lai: vẫn cảnh báo lâu chưa sao lưu'
  Stop-Process -Id $p.Id -Force; $p.WaitForExit()
  $tDb = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Exe)).GetType('Db'); $db = [Activator]::CreateInstance($tDb, [object[]]@([string](Join-Path $tmp 'data\vanban.db')))
  foreach ($x in @($t31, -31), @($t29, -29)) { [void]$tDb.GetMethod('Exec').Invoke($db, @('UPDATE docs SET xoaLuc=? WHERE id=?', [object[]]@((Get-Date).AddDays($x[1]).ToString('yyyy-MM-dd HH:mm:ss'), $x[0]))) }
  # Như CSDL của bản trước: tệp PDF nhiều trang chỉ đọc được trang đầu
  [void]$tDb.GetMethod('Exec').Invoke($db, @("UPDATE files SET noiDung='trang 1' WHERE name='ke-hoach.pdf'", [object[]]@()))
  [void]$tDb.GetMethod('Exec').Invoke($db, @("DELETE FROM settings WHERE key='docLaiPdf'", [object[]]@()))
  $tDb.GetMethod('Close').Invoke($db, @())
  function ChayLai { $script:p = Start-Process -FilePath (Join-Path $tmp $tenExe) -ArgumentList $port, 'local', '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong' -WorkingDirectory $tmp -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 50; $i++) { try { Invoke-WebRequest "$B/api/me" -UseBasicParsing | Out-Null; break } catch { Start-Sleep -Milliseconds 200 } } }
  Set-Content (Join-Path $bkd '999_Ban_sao_luu_do.db.dang-chep') 'x'   # như khi mất điện giữa lúc sao lưu
  $truoc = @(Get-ChildItem $bkd -Filter '*.db').Count
  ChayLai
  Check ((Api $ad GET '/api/docs').code -eq 200) 'khởi động lại: phiên đăng nhập vẫn còn'
  $kq = @(); for ($i = 0; $i -lt 20 -and -not $kq.Count; $i++) { $kq = @((Api $ad GET '/api/docs/tim-tep?q=dien%20tap').json); Start-Sleep -Milliseconds 150 }
  Check ($kq.Count -ge 1) 'nâng cấp từ bản trước: đọc lại các tệp PDF đọc sót chữ'
  $tr = @(); for ($i = 0; $i -lt 25; $i++) { $tr = @((Api $ad GET '/api/thung-rac').json.ds | ForEach-Object { $_.id }); if ($tr -notcontains $t31) { break }; Start-Sleep -Milliseconds 200 }
  Check ($tr -notcontains $t31 -and $tr -contains $t29) 'Thùng rác: quá 30 ngày thì tự xóa, 29 ngày vẫn giữ'
  Check (@(Get-ChildItem $bkd -Filter '*.db').Count -eq $truoc + 1) 'bản sao lưu ghi giờ ở tương lai: vẫn tự sao lưu mới'
  Check (-not (Test-Path (Join-Path $bkd '*.dang-chep'))) 'bản sao lưu dở của lần mất điện được dọn'

  Nhom 'PDF đang đọc thì máy chủ tắt; tìm trong nhiều tệp'
  $timDt = { @((Api $ad GET '/api/docs/tim-tep?q=dien%20tap').json).Count }
  # char(1): đang đọc dở lần đầu -> đọc lại; char(2): đọc lại cũng dở (tệp làm sập máy chủ) -> thôi
  $kq = foreach ($dau in 1, 2) {
    Stop-Process -Id $p.Id -Force; $p.WaitForExit(); SuaCsdl "UPDATE files SET noiDung=char($dau) WHERE name='ke-hoach.pdf'"; ChayLai
    $n = 0; for ($i = 0; $i -lt 12 -and -not $n; $i++) { $n = & $timDt; Start-Sleep -Milliseconds 200 }; $n
  }
  Check ($kq[0] -ge 1) 'tệp PDF đang đọc dở lúc tắt máy chủ: lần sau đọc lại'
  Check ($kq[1] -eq 0) 'đọc dở hai lần liền: không đọc nữa, tránh sập máy chủ lặp lại'
  SuaCsdl "INSERT INTO files(docId,name,size,uploadedAt,path,noiDung) WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<400) SELECT $idp,'lon'||x||'.pdf',1,'2026-01-01 00:00:00','khong-co',replace(hex(zeroblob(150000)),'00','ab') FROM c"
  $p.Refresh(); $r0 = $p.PeakWorkingSet64; $dh = [Diagnostics.Stopwatch]::StartNew(); $r = Api $ad GET '/api/docs/tim-tep?q=khongcochunay'; $ms = $dh.ElapsedMilliseconds; $p.Refresh(); $mb = [int](($p.PeakWorkingSet64 - $r0) / 1MB)
  Check ($r.code -eq 200 -and $mb -lt 120) "tìm trong 400 tệp PDF dài: không nạp hết vào bộ nhớ (thêm $mb MB, $ms ms)"
}
finally {
  try { Stop-Process -Id $p.Id -Force -ErrorAction Stop } catch {}
  Start-Sleep -Milliseconds 500
  Remove-Item $tmp, $usb -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
if ($sai.Count -eq 0) { Write-Host "TẤT CẢ ĐẠT ($dat mục)" -ForegroundColor Green; exit 0 }
Write-Host "CÓ $($sai.Count) MỤC SAI (đạt $dat):" -ForegroundColor Red
$sai | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
exit 1
