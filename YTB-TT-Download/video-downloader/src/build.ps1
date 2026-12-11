# Biên dịch Video-Downloader.exe bằng csc.exe có sẵn trong Windows (không cần cài gì thêm).
# Chạy:  powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe" }
if (-not (Test-Path $csc)) { throw "Không tìm thấy csc.exe (.NET Framework 4.x)." }

# Icon: launcher\app.ico (tạo từ launcher\app.png; favicon trong static\index.html cũng lấy từ ảnh này)
$ico = Join-Path $root "launcher\app.ico"

$out = Join-Path (Split-Path $root -Parent) "Video-Downloader.exe"  # ra thư mục video-downloader, cạnh src
& $csc /nologo /codepage:65001 /optimize+ /target:winexe /platform:anycpu "/out:$out" "/win32icon:$ico" `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Management.dll `
    "/resource:$root\app.py,app.py" `
    "/resource:$root\requirements.txt,requirements.txt" `
    "/resource:$root\static\index.html,index.html" `
    "/resource:$ico,app.ico" `
    "$root\launcher\Launcher.cs"
if ($LASTEXITCODE -ne 0) { throw "Biên dịch thất bại." }
Write-Host "Đã tạo: $out" -ForegroundColor Green

# Báo Explorer vẽ lại icon: exe build đè lên đường dẫn cũ nên Windows hay giữ icon cũ trong bộ nhớ đệm
if (-not ('Win32.Shell' -as [type])) {
    Add-Type -Namespace Win32 -Name Shell -MemberDefinition `
        '[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern void SHChangeNotify(int e, uint f, string a, IntPtr b);'
}
[Win32.Shell]::SHChangeNotify(0x2000, 0x5, $out, [IntPtr]::Zero)         # SHCNE_UPDATEITEM cho file exe
[Win32.Shell]::SHChangeNotify(0x08000000, 0x1000, $null, [IntPtr]::Zero)  # SHCNE_ASSOCCHANGED: làm mới icon hệ thống
