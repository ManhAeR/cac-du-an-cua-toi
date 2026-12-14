# =====================================================================================
#  BỘ KIỂM THỬ API – Quản lý văn bản
#  Chạy:  powershell -ExecutionPolicy Bypass -File cong-cu\kiem-thu\chay-kiem-thu.ps1
#  Tùy chọn: -Exe <đường dẫn VanBanDen.exe>  (mặc định: VanBanDen.exe của thư mục phần mềm)
#
#  An toàn với dữ liệu thật: bộ test chép VanBanDen.exe + www\ sang một thư mục TẠM trong %TEMP%,
#  chạy máy chủ ở đó với dữ liệu TRỐNG trên một cổng riêng, kiểm thử, rồi tắt máy chủ đó và xóa thư mục tạm.
#  Thư mục data\ thật và máy chủ đang chạy (cổng 8080) KHÔNG bị đụng tới.
#  Kết quả: mỗi mục ĐẠT / SAI; cuối cùng "TẤT CẢ ĐẠT" (mã thoát 0) hoặc số mục sai (mã thoát 1).
# =====================================================================================
param([string]$Exe = (Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'VanBanDen.exe'))
$ErrorActionPreference = 'Stop'
$goc = Split-Path $Exe
if (-not (Test-Path $Exe)) { throw "Không thấy $Exe" }

# ---------- Dựng máy chủ tạm ----------
$tmp = Join-Path $env:TEMP ('qlvb-kiem-thu-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $tmp | Out-Null
Copy-Item $Exe $tmp
Copy-Item (Join-Path $goc 'www') $tmp -Recurse
$usb = $tmp + '-o-khac'; New-Item -ItemType Directory $usb | Out-Null   # giả làm ổ USB cho "Sao lưu thêm" (ngoài thư mục phần mềm)
$port = Get-Random -Minimum 18100 -Maximum 18900
$p = Start-Process -FilePath (Join-Path $tmp 'VanBanDen.exe') -ArgumentList $port, '--khong-giao-dien', '--khong-mo-app', '--khong-bieu-tuong' `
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
  $ad = Phien
  $r = Api $ad POST '/api/setup' @{ fullname = 'Quản Trị Thử'; username = 'quantri'; password = $pw }
  Check ($r.code -eq 200) 'POST /api/setup tạo quản trị viên đầu tiên'
  Check ((Api (Phien) POST '/api/setup' @{ fullname = 'X'; username = 'xyz'; password = $pw }).code -eq 403) 'khởi tạo lần 2 -> 403'
  Check ((Api $an GET '/api/docs').code -eq 401) 'chưa đăng nhập -> 401'
  $r = Api (Phien) POST '/api/docs' @{} @{ 'X-Khac' = '1' }   # phiên mới: WebSession giữ lại header X-VBD của các lần gọi trước
  Check ($r.code -eq 403) "thiếu header X-VBD -> 403 (được $($r.code))"
  Check ((Api (Phien) POST '/api/login' @{ username = 'quantri'; password = 'sai-mat-khau' }).code -eq 401) 'sai mật khẩu -> 401'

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
  [void](Api $vt PUT "/api/docs/$id1" @{ ghiChu = 'đổi để ETag đổi' })
  Check ((Api $ad GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 200) 'có thay đổi -> 200 dữ liệu mới'
  Check ((Api $cb GET '/api/docs' $null @{ 'If-None-Match' = $et }).code -eq 200) 'ETag riêng từng tài khoản'
  $r = Api $ad GET '/' $null @{ 'Accept-Encoding' = 'gzip' }
  Check ($r.headers['Content-Encoding'] -eq 'gzip') 'trang chính được nén gzip'

  Nhom 'Thông tin liên hệ'
  Check ((Api $ad PUT '/api/contact' @{ coQuan = @{ ten = '  ' }; vanThu = @{} }).code -eq 400) 'thiếu tên cơ quan -> 400'
  Check ((Api $ad PUT '/api/contact' @{ coQuan = @{ ten = 'Đơn vị thử' }; vanThu = @{} }).code -eq 200) 'lưu thông tin liên hệ'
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
