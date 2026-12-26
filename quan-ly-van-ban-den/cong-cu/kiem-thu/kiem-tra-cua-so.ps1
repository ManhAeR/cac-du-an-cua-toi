# =====================================================================================
#  KIỂM THỬ CỬA SỔ VÀ MENU KHAY – Quản lý văn bản (khoảng 30 giây, có cửa sổ nhỏ hiện lên rồi tự đóng)
#  Chạy:  powershell -ExecutionPolicy Bypass -File cong-cu\kiem-thu\kiem-tra-cua-so.ps1   (-Exe <tệp exe> để thử bản khác)
#
#  Chép exe + www sang thư mục tạm, chỉ nghe 127.0.0.1; gửi thao tác bấm thẳng vào cửa sổ của tiến trình thử, không dùng chuột.
#  Chạy riêng, đừng bấm chỗ khác trong lúc thử: menu khay tự đóng khi cửa sổ khác bật lên.
#  Không thử: mục tường lửa (đổi cài đặt máy, cần quyền quản trị), "Mở phần mềm", "Mở thư mục dữ liệu" (mở cửa sổ ngoài),
#  "Tự chạy máy chủ" (ghi vào thư mục Startup thật) – các mục này bấm tay.
# =====================================================================================
param([string]$Exe = (Join-Path (Split-Path (Split-Path $PSScriptRoot)) 'Quản lý văn bản đến.exe'))
$ErrorActionPreference = 'Stop'
$ten = Split-Path $Exe -Leaf
$tmp = Join-Path $env:TEMP ('qlvb-cua-so-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$d = "$tmp\may"; New-Item -ItemType Directory $d | Out-Null
Copy-Item $Exe $d; Copy-Item (Join-Path (Split-Path $Exe) 'www') $d -Recurse
$cong = Get-Random -Minimum 19400 -Maximum 19900;   # 19000–19399: kiem-tra-cap-nhat.ps1, hai bộ chạy cùng lúc khi phát hành
$ts = "$cong", 'local', '--khong-mo-app', '--khong-bieu-tuong'
$script:sai = 0; $script:dat = 0; $chay = New-Object System.Collections.ArrayList
function Check($ok, $t) { if ($ok) { $script:dat++; Write-Host "  ĐẠT  $t" -ForegroundColor Green } else { $script:sai++; Write-Host "  SAI  $t" -ForegroundColor Red } }
function Mo($a) { $p = Start-Process (Join-Path $d $ten) -ArgumentList $a -WorkingDirectory $d -PassThru; [void]$chay.Add($p); $p }
Add-Type -ReferencedAssemblies Accessibility -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, EP f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, StringBuilder s, int f, int ms, out IntPtr r);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out Accessibility.IAccessible o);
  public static List<object[]> Items(IntPtr h) { var g = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); Accessibility.IAccessible a; AccessibleObjectFromWindow(h, 0xFFFFFFFC, ref g, out a); int wx,wy,ww,wh; a.accLocation(out wx,out wy,out ww,out wh,0);
    var l = new List<object[]>(); for (int i = 1; i <= a.accChildCount; i++) { var c = a.get_accChild(i) as Accessibility.IAccessible; if (c == null) continue; int x,y,w,k; c.accLocation(out x,out y,out w,out k,0); l.Add(new object[]{ c.get_accName(0), x-wx+40, y-wy+k/2, Convert.ToInt32(c.get_accState(0)) }); } return l; }
  public static string Text(IntPtr h) { var s = new StringBuilder(400000); IntPtr r; SendMessageTimeout(h, 0x0D, (IntPtr)s.Capacity, s, 2, 1000, out r); return s.ToString(); }
  public static string Cls(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  public static IntPtr[] Top(uint pid) { var a = new List<IntPtr>(); EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h, out p); if (p==pid && IsWindowVisible(h)) a.Add(h); return true; }, IntPtr.Zero); return a.ToArray(); }
  public static IntPtr[] Kids(IntPtr w) { var a = new List<IntPtr>(); EnumChildWindows(w, (h,l)=>{ a.Add(h); return true; }, IntPtr.Zero); return a.ToArray(); }
  // Như Windows hỏi tắt máy rồi người dùng hủy: gửi tới cửa sổ ẩn nhận sự kiện hệ thống của .NET
  public static bool HuyTatMay(uint pid) { bool co = false; EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h, out p); if (p==pid && Cls(h).StartsWith(".NET-BroadcastEventWindow")) { IntPtr r; co = true; SendMessageTimeout(h, 0x11, IntPtr.Zero, null, 2, 15000, out r); SendMessageTimeout(h, 0x16, IntPtr.Zero, null, 2, 5000, out r); } return true; }, IntPtr.Zero); return co; }
  public static void Click(IntPtr h) { PostMessage(h, 0xF5, IntPtr.Zero, IntPtr.Zero); }
}
'@
function Cho($dk, $ms = 6000) { $t = [Diagnostics.Stopwatch]::StartNew(); while ($t.ElapsedMilliseconds -lt $ms) { $r = & $dk; if ($r) { return $r }; Start-Sleep -Milliseconds 100 }; $null }
function Cua($p, $mau) { [W]::Top($p.Id) | ? { [W]::Text($_) -like $mau } | select -First 1 }
function ChoCua($p, $mau, $ms = 6000) { Cho { Cua $p $mau } $ms }
function Nut($h, $chu) { [W]::Kids($h) | ? { [W]::Cls($_) -match 'BUTTON' -and ([W]::Text($_) -replace '&','').Trim() -match $chu } | select -First 1 }
function Bam($h, $chu) { $n = Nut $h $chu; if (!$n) { throw "không thấy nút $chu" }; [W]::Click($n) }
function Chu($h) { ([W]::Kids($h) | % { [W]::Text($_) } | ? { $_ }) -join ' | ' }
# Mở menu khay: gửi đúng thông điệp Windows gửi cho biểu tượng khi bấm chuột phải
function Khay($p, $dir, $msg = 0x205) { $k = ((Get-Content "$dir\data\khay-he-thong.txt")[0]) -split ' '; [void][W]::PostMessage([IntPtr][long]$k[0], 0x800, [IntPtr][int]$k[1], [IntPtr]$msg) }
# Cửa sổ khác bật lên đúng lúc đó (các bộ thử khác chạy cùng khi phát hành) thì menu tự đóng: mở lại, tối đa 3 lần
function Menu($p, $dir) {
  foreach ($lan in 1..3) {
    Khay $p $dir; $m = Cho { [W]::Top($p.Id) | ? { [W]::Cls($_) -like '*20808*' } | select -First 1 } 3000
    if ($m) { return $m }; Write-Host "  (menu khay chưa hiện, mở lại: lần $lan)"
  }
}
function Chon($p, $dir, $mau) {
  $m = Menu $p $dir; if (!$m) { throw 'không mở được menu khay' }
  $i = [W]::Items($m) | ? { $_[0] -like $mau } | select -First 1; if (!$i) { throw "không thấy mục $mau" }
  $l = [IntPtr](($i[2] -shl 16) -bor $i[1])
  foreach ($c in 0x200, 0x201, 0x202) { [void][W]::PostMessage($m, $c, [IntPtr]$(if ($c -eq 0x201) {1} else {0}), $l); Start-Sleep -Milliseconds 80 }
}

$vt = '*chọn vai trò*'; $tat = '*tắt máy chủ'
function SoHop($p, $mau) { @([W]::Top($p.Id) | ? { [W]::Text($_) -like $mau }).Count }
function DongHet($p, $mau) { while ($h = Cua $p $mau) { [void][W]::PostMessage($h, 0x10, 0, 0); Start-Sleep -Milliseconds 300 } }
try {
  # Hộp chọn vai trò (không truyền --khong-mo-app: có tham số đó thì coi luôn là máy chủ)
  $hoi = @("$cong", 'local', '--khong-bieu-tuong')
  $p = Mo $hoi; $h = ChoCua $p $vt 15000; Bam $h 'Hủy'; Check ($p.WaitForExit(5000) -and -not (Test-Path "$d\che-do.txt")) 'chọn vai trò > Hủy: thoát, không ghi nhớ'
  $p = Mo $hoi; $h = ChoCua $p $vt 15000; Bam $h 'Máy trạm'; $x = ChoCua $p 'Xác nhận'
  Check ((Nut $x '^Có$') -and (Nut $x '^Không$')) 'Máy trạm khi có đủ www: hỏi lại, nút tiếng Việt'
  Bam $x '^(Không|No)$'; Start-Sleep -Milliseconds 400; Check ((Cua $p $vt) -and -not (Test-Path "$d\che-do.txt")) 'trả lời Không: quay lại hộp chọn'
  Stop-Process -Id $p.Id -Force
  # Hộp hỏi tường lửa: chỉ xem rồi dừng tiến trình, không trả lời
  Set-Content "$d\che-do.txt" 'may-chu'; $p = Mo @("$cong", '--khong-mo-app', '--khong-bieu-tuong'); $h = ChoCua $p '*tường lửa' 20000
  Check ((Nut $h '^Có$') -and (Nut $h '^Không$')) 'hộp hỏi tường lửa: nút Có / Không khớp lời hướng dẫn "Bấm Có"'
  Stop-Process -Id $p.Id -Force; $p.WaitForExit()

  # Máy chủ và menu khay
  $p = Mo $ts; [void](Cho { Test-Path "$d\data\khay-he-thong.txt" } 15000); Start-Sleep 1
  $m = Menu $p $d; Check (@([W]::Items($m) | ? { $_[0] }).Count -eq 7) 'menu khay: đủ 7 mục'; [void][W]::PostMessage($m, 0x100, 0x1B, 0); Start-Sleep -Milliseconds 400
  Chon $p $d 'Thông tin máy chủ*'; $h = ChoCua $p '*thông tin và nhật ký'; Start-Sleep -Milliseconds 500; Check ((Chu $h) -like "*localhost:$cong*") 'Thông tin máy chủ và nhật ký: có địa chỉ'
  Chon $p $d 'Thông tin máy chủ*'; Start-Sleep -Milliseconds 500; Check ((SoHop $p '*thông tin và nhật ký') -eq 1) 'bấm lại: không mở thêm cửa sổ'
  Chon $p $d 'Liên hệ hỗ trợ'; $h = ChoCua $p 'Liên hệ hỗ trợ'; Check ((Chu $h) -like '*Thư điện tử*@*') 'Liên hệ hỗ trợ: có thông tin'; Bam $h 'Đóng'; Check (Cho { -not (Cua $p 'Liên hệ hỗ trợ') }) 'Liên hệ hỗ trợ > Đóng'
  Chon $p $d 'Tắt máy chủ'; [void](ChoCua $p $tat); Chon $p $d 'Tắt máy chủ'; Start-Sleep -Milliseconds 600; Check ((SoHop $p $tat) -eq 1) 'bấm Tắt máy chủ hai lần: chỉ một hộp hỏi'; DongHet $p $tat
  Chon $p $d 'Tắt máy chủ'; $h = ChoCua $p $tat; Bam $h '^Không$'; Start-Sleep -Milliseconds 600; Check (-not $p.HasExited -and -not (Cua $p $tat)) 'Tắt > Không: máy chủ vẫn chạy'
  # Không sao lưu được (thư mục backup bị thay bằng tệp)
  Rename-Item "$d\data\backup" 'cat'; Set-Content "$d\data\backup" 'x'
  Chon $p $d 'Tắt máy chủ'; $h = ChoCua $p $tat; Bam $h '^Có$'; $h = ChoCua $p 'Quản lý văn bản' 9000
  Check ((Chu $h) -like '*Vẫn tắt máy chủ*' -and (Nut $h '^Không$')) 'sao lưu lỗi: hỏi có tắt không, nút tiếng Việt'
  Bam $h '^(Không|No)$'; Start-Sleep -Milliseconds 700; Check (-not $p.HasExited -and -not (Cua $p $tat)) 'sao lưu lỗi > Không: máy chủ vẫn chạy'
  Remove-Item "$d\data\backup"; Rename-Item "$d\data\cat" 'backup'
  $q = Mo (@("$($cong + 1)") + $ts[1..3]); $h = ChoCua $q 'Quản lý văn bản' 15000; Check ((Chu $h) -like '*đang được một máy chủ*khác sử dụng*') 'hai máy chủ cùng dữ liệu: báo lỗi'; Bam $h '^OK$'; [void]$q.WaitForExit(5000)
  $n = @(Get-ChildItem "$d\data\backup" -Filter *.db).Count
  Check ([W]::HuyTatMay($p.Id) -and @(Get-ChildItem "$d\data\backup" -Filter *.db).Count -eq $n + 1) 'Windows sắp tắt: sao lưu trước'; $n++
  Chon $p $d 'Tắt máy chủ'; $h = ChoCua $p $tat; Bam $h '^Có$'; Check ($p.WaitForExit(12000)) 'Tắt > Có: máy chủ thoát (kể cả khi trước đó đã hủy một lần tắt máy tính)'
  Check (@(Get-ChildItem "$d\data\backup" -Filter *.db).Count -eq $n + 1) 'trước khi thoát có sao lưu'
}
finally {
  foreach ($x in $chay) { if (-not $x.HasExited) { Stop-Process -Id $x.Id -Force -ErrorAction SilentlyContinue } }
  Start-Sleep -Milliseconds 500; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
if ($script:sai) { Write-Host "CÓ $($script:sai) MỤC SAI (đạt $($script:dat))" -ForegroundColor Red; exit 1 }
Write-Host "TẤT CẢ ĐẠT ($($script:dat) mục)" -ForegroundColor Green
