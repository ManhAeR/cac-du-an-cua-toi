# Tạo cặp khóa ký bản cập nhật. Khóa bí mật ghi vào $Tep (KHÔNG đưa vào kho mã); in ra khóa công khai để đặt vào src\KhoaCapNhat.cs.
# Đã có khóa thì chỉ in lại khóa công khai. Mất khóa bí mật: máy chủ đang dùng không nhận bản mới nữa, phải chép tay -> cất một bản ra USB.
param([string]$Tep = (Join-Path $env:USERPROFILE '.qlvb-khoa\khoa-ky.xml'))
$ErrorActionPreference = 'Stop'
$rsa = New-Object Security.Cryptography.RSACryptoServiceProvider 3072
$rsa.PersistKeyInCsp = $false
if (Test-Path -LiteralPath $Tep) { $rsa.FromXmlString([IO.File]::ReadAllText($Tep)) }
else {
  $dir = Split-Path $Tep; New-Item -ItemType Directory -Force $dir | Out-Null
  icacls $dir /inheritance:r /grant:r "$([Security.Principal.WindowsIdentity]::GetCurrent().Name):(OI)(CI)F" | Out-Null
  if ($LASTEXITCODE) { throw 'Không đặt được quyền cho thư mục khóa' }
  [IO.File]::WriteAllText($Tep, $rsa.ToXmlString($true))
}
$rsa.ToXmlString($false)
